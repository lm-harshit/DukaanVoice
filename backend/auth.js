const { randomBytes, randomUUID, createHash } = require('node:crypto')
const bcrypt = require('bcryptjs')
const { EJSON } = require('mongodb').BSON
const { pipeline } = require('node:stream/promises')
const { Readable } = require('node:stream')

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }) }
const digest = value => createHash('sha256').update(value).digest('hex')
const roles = ['billing', 'inventory', 'transactions']
const shopCollections = ['inventory', 'transactions', 'invoices', 'customers', 'suppliers', 'khata', 'supplierLedger', 'movements', 'operations', 'counters', 'audit']
const defaultShop = { address: '', contact: '', gstin: '', language: 'en-IN', invoicePrefix: 'DV', invoiceStart: 1, taxRates: [], logo: '' }
const sessionMs = 12 * 60 * 60 * 1000
const secure = process.env.NODE_ENV === 'production' || process.env.SECURE_COOKIES === 'true'
const cookieName = secure ? '__Host-dv_session' : 'dv_session'
const cookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' }
const scoped = (db, shopId) => {
  if (!/^[0-9a-f-]{36}$/.test(shopId)) throw Error('Invalid saved shop identifier')
  const physicalName = name => {
    if (!shopCollections.includes(name)) throw Error('Unknown business collection')
    return 'shop_' + shopId + '_' + name
  }
  return {
    collection: name => db.collection(physicalName(name)),
    createCollection: (name, options) => db.createCollection(physicalName(name), options)
  }
}
const safeText = (value, name, required = false, length = 160) => {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.trim().length > length || (required && !value.trim())) fail('Enter a valid ' + name)
  return value.trim()
}
const emailFor = value => {
  const email = safeText(value, 'email address', true, 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter a valid email address')
  return email
}
const passwordFor = value => {
  if (typeof value !== 'string' || value.length < 12 || Buffer.byteLength(value) > 72) fail('Use a password with at least 12 characters and at most 72 UTF-8 bytes')
  return value
}
const publicUser = ({ _id, email, name, role, permissions, mustChange, disabled }) => ({ id: _id, email, name, role, permissions, mustChange: !!mustChange, disabled: !!disabled })
const publicShop = ({ _id, ...shop }) => ({ id: _id, ...shop })
const tokenFrom = req => {
  const value = req.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
  return value && /^[a-f0-9]{64}$/.test(value) ? digest(value) : ''
}
const permissionsFor = value => {
  if (!Array.isArray(value) || value.some(permission => !roles.includes(permission))) fail('Invalid permissions')
  return [...new Set(value)]
}

async function initialize(db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('users').createIndex({ shopId: 1, role: 1 }),
    db.collection('sessions').createIndex({ endsAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('sessions').createIndex({ userId: 1 }),
    db.collection('requestLimits').createIndex({ endsAt: 1 }, { expireAfterSeconds: 0 })
  ])
}

function audit(db, user, action, reference, session) {
  return db.collection('audit').insertOne({
    actor: user._id, action, reference: reference || null, time: new Date().toISOString()
  }, { session })
}

const publicPaths = new Set(['/auth/register', '/auth/login'])
function allowed(user, req) {
  if (user.role === 'owner') return true
  const path = req.path
  const method = req.method === 'HEAD' ? 'GET' : req.method
  const read = method === 'GET'
  const has = (...required) => required.some(permission => user.permissions.includes(permission))
  if (path === '/data') return read && has(...roles)
  if (path === '/inventory') return read ? has(...roles) : has('inventory')
  if (path.startsWith('/inventory/') || path === '/movements') return has('inventory')
  if (path === '/transactions') return has('transactions')
  if (path === '/customers') return read && has('billing', 'transactions')
  if (/^\/customers\/[^/]+$/.test(path)) return read && has('transactions')
  if (path === '/suppliers') return read && has('transactions')
  if (/^\/suppliers\/[^/]+$/.test(path)) return read && has('transactions')
  if (path === '/invoices') return has('billing')
  if (/^\/invoices\/[^/]+\/pdf$/.test(path)) return read && has('billing')
  return false
}

function register(app, context, initializeBusiness) {
  const global = () => context().db
  const users = () => global().collection('users')
  const shops = () => global().collection('shops')
  const sessions = () => global().collection('sessions')
  let dummyHash
  async function rate(key, max, windowMs) {
    const block = Math.floor(Date.now() / windowMs)
    const _id = digest(key + ':' + block)
    const collection = global().collection('requestLimits')
    const operation = () => collection.findOneAndUpdate({ _id }, {
      $inc: { count: 1 }, $setOnInsert: { endsAt: new Date((block + 2) * windowMs) }
    }, { upsert: true, returnDocument: 'after' })
    let current
    try { current = await operation() } catch (error) {
      if (error.code !== 11000) throw error
      current = await operation()
    }
    if (current.count > max) fail('Too many requests. Try again later.', 429)
  }

  async function createSession(user, res, session) {
    const token = randomBytes(32).toString('hex')
    await sessions().insertOne({ _id: digest(token), userId: user._id, version: user.authVersion ?? 0, endsAt: new Date(Date.now() + sessionMs) }, { session })
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionMs })
  }

  async function transaction(action) {
    const session = context().client.startSession()
    try { return await session.withTransaction(() => action(session)) }
    finally { await session.endSession() }
  }

  app.use('/api', async (req, res, next) => {
    if (req.method === 'OPTIONS') return next()
    const publicRequest = req.method === 'POST' && publicPaths.has(req.path)
    if (publicRequest) return next()
    const identifier = tokenFrom(req)
    if (!identifier) fail('Sign in to continue', 401)
    const active = await sessions().findOne({ _id: identifier, endsAt: { $gt: new Date() } })
    const user = active && await users().findOne({ _id: active.userId, disabled: { $ne: true } })
    if (!user || active.version !== (user.authVersion ?? 0)) fail('Your session has expired. Sign in again.', 401)
    const shop = await shops().findOne({ _id: user.shopId })
    if (!shop) fail('Shop is unavailable', 403)
    const expected = req.get('X-DukaanVoice-Shop')
    if (expected && expected !== shop._id && req.path !== '/auth/session') fail('Shop session changed. Reopen the workspace.', 409)
    const authRoute = ['/auth/session', '/auth/logout', '/auth/password'].includes(req.path)
    if (!authRoute && (user.mustChange || !allowed(user, req))) fail(user.mustChange ? 'Change your temporary password to continue' : 'You do not have permission for this action', 403)
    req.account = { user, shop, db: scoped(global(), user.shopId), sessionId: identifier }
    next()
  })

  app.post('/api/auth/register', async (req, res) => {
    await rate('register:' + req.ip, 6, 3600000)
    const body = req.body ?? {}
    const email = emailFor(body.email)
    const name = safeText(body.ownerName, 'owner name', true)
    const shopName = safeText(body.shopName, 'shop name', true)
    const password = passwordFor(body.password)
    if (await users().findOne({ email }, { projection: { _id: 1 } })) fail('This email cannot be registered', 409)
    const shop = { ...defaultShop, _id: randomUUID(), name: shopName, ownerName: name, createdAt: new Date().toISOString() }
    const user = { _id: randomUUID(), shopId: shop._id, name, email, passwordHash: await bcrypt.hash(password, 12), role: 'owner', permissions: roles }
    const db = scoped(global(), shop._id)
    await initializeBusiness(db)
    try {
      await transaction(async session => {
        await shops().insertOne(shop, { session })
        await users().insertOne(user, { session })
        await audit(db, user, 'shop.created', null, session)
      })
    } catch (error) {
      if (error.code === 11000) fail('This email cannot be registered', 409)
      throw error
    }
    await createSession(user, res)
    res.status(201).json({ user: publicUser(user), shop: publicShop(shop) })
  })

  app.post('/api/auth/login', async (req, res) => {
    await rate('login-ip:' + req.ip, 30, 900000)
    const email = emailFor(req.body?.email)
    await rate('login-user:' + email, 8, 900000)
    const password = req.body?.password
    if (typeof password !== 'string' || Buffer.byteLength(password) > 72) fail('Invalid email or password', 401)
    const user = await users().findOne({ email })
    if (!user && !dummyHash) dummyHash = bcrypt.hash(randomBytes(24).toString('hex'), 12)
    const valid = await bcrypt.compare(password, user?.passwordHash ?? await dummyHash)
    if (!valid || !user || user.disabled) fail('Invalid email or password', 401)
    const shop = await shops().findOne({ _id: user.shopId })
    if (!shop) fail('Shop is unavailable', 403)
    const old = tokenFrom(req)
    if (old) await sessions().deleteOne({ _id: old })
    await createSession(user, res)
    await audit(scoped(global(), user.shopId), user, 'session.started')
    res.json({ user: publicUser(user), shop: publicShop(shop) })
  })

  app.get('/api/auth/session', (req, res) => res.json({ user: publicUser(req.account.user), shop: publicShop(req.account.shop) }))
  app.post('/api/auth/logout', async (req, res) => {
    await sessions().deleteOne({ _id: req.account.sessionId })
    res.clearCookie(cookieName, cookieOptions).json({ ok: true })
  })
  app.post('/api/auth/password', async (req, res) => {
    const { user, db } = req.account
    await rate('password:' + user._id, 8, 900000)
    const current = req.body?.currentPassword
    if (typeof current !== 'string' || Buffer.byteLength(current) > 72 || !await bcrypt.compare(current, user.passwordHash)) fail('Current password is incorrect', 401)
    const next = passwordFor(req.body?.password)
    if (next === current) fail('Choose a different password')
    const passwordHash = await bcrypt.hash(next, 12)
    await transaction(async session => {
      const changed = await users().updateOne({ _id: user._id, passwordHash: user.passwordHash, disabled: { $ne: true } }, { $set: { passwordHash, mustChange: false }, $inc: { authVersion: 1 } }, { session })
      if (!changed.modifiedCount) fail('Sign in again to update the password', 409)
      await sessions().deleteMany({ userId: user._id }, { session })
      await audit(db, user, 'account.password_changed', null, session)
    })
    await createSession({ ...user, authVersion: (user.authVersion ?? 0) + 1 }, res)
    res.json({ user: publicUser({ ...user, mustChange: false }), shop: publicShop(req.account.shop) })
  })

  app.put('/api/shop', async (req, res) => {
    const { user, shop, db } = req.account
    const body = req.body ?? {}
    const fields = {
      name: safeText(body.name, 'shop name', true), ownerName: safeText(body.ownerName, 'owner name', true),
      address: safeText(body.address, 'address', false, 400), contact: safeText(body.contact, 'contact details'),
      gstin: safeText(body.gstin, 'GSTIN').toUpperCase(),
      language: body.language, invoicePrefix: safeText(body.invoicePrefix, 'invoice prefix', true, 12).toUpperCase(),
      invoiceStart: body.invoiceStart, taxRates: body.taxRates, logo: safeText(body.logo, 'shop logo', false, 180000)
    }
    if (fields.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(fields.gstin)) fail('Enter a GSTIN in the expected format')
    if (!['hi-IN', 'en-IN'].includes(fields.language)) fail('Choose a supported language')
    if (!/^[A-Z0-9]{1,12}$/.test(fields.invoicePrefix) || !Number.isSafeInteger(fields.invoiceStart) || fields.invoiceStart < 1 || fields.invoiceStart > 99999999) fail('Enter a valid invoice prefix and starting number')
    if (!Array.isArray(fields.taxRates) || fields.taxRates.length > 12 || fields.taxRates.some(rate => !Number.isInteger(rate) || rate < 0 || rate > 10000)) fail('Enter tax rates in basis points between 0 and 10000')
    fields.taxRates = [...new Set(fields.taxRates)].sort((a, b) => a - b)
    if (fields.logo) {
      const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(fields.logo)
      if (!match) fail('Upload a PNG or JPEG logo')
      const bytes = Buffer.from(match[2], 'base64')
      if (match[1] === 'png' ? bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' : bytes.subarray(0, 3).toString('hex') !== 'ffd8ff') fail('Upload a valid image')
      let image
      const { default: PDFDocument } = await import('pdfkit')
      try { image = new PDFDocument({ autoFirstPage: false }).openImage(bytes) }
      catch { fail('Upload a valid image') }
      if (!image.width || !image.height || image.width > 1600 || image.height > 1600) fail('Use a logo up to 1600 pixels per side')
    }
    await transaction(async session => {
      await shops().updateOne({ _id: shop._id }, { $set: fields }, { session })
      if (fields.invoiceStart !== shop.invoiceStart) {
        await db.collection('counters').updateOne({ _id: 'invoice' }, { $max: { sequence: fields.invoiceStart - 1 } }, { session })
      }
      await audit(db, user, 'shop.updated', null, session)
    })
    res.json(publicShop({ ...shop, ...fields }))
  })

  app.get('/api/employees', async (req, res) => {
    const records = await users().find({ shopId: req.account.shop._id, role: 'employee' }).sort({ name: 1 }).limit(200).toArray()
    res.json(records.map(publicUser))
  })
  app.post('/api/employees', async (req, res) => {
    const { shop, user, db } = req.account
    await rate('employee:' + user._id, 30, 3600000)
    const body = req.body ?? {}
    const employee = {
      _id: randomUUID(), shopId: shop._id, email: emailFor(body.email), name: safeText(body.name, 'name', true),
      role: 'employee', permissions: permissionsFor(body.permissions), mustChange: true,
      passwordHash: await bcrypt.hash(passwordFor(body.password), 12)
    }
    try {
      await transaction(async session => {
        await users().insertOne(employee, { session })
        await audit(db, user, 'employee.created', employee._id, session)
      })
    } catch (error) {
      if (error.code === 11000) fail('This email cannot be assigned', 409)
      throw error
    }
    res.status(201).json(publicUser(employee))
  })
  app.put('/api/employees/:id', async (req, res) => {
    const { user, shop, db } = req.account
    if (typeof req.body?.disabled !== 'boolean') fail('Choose an account status')
    const fields = { permissions: permissionsFor(req.body.permissions), disabled: req.body.disabled }
    const updated = await transaction(async session => {
      const employee = await users().findOneAndUpdate({ _id: req.params.id, shopId: shop._id, role: 'employee' }, { $set: fields, ...(fields.disabled ? { $inc: { authVersion: 1 } } : {}) }, { returnDocument: 'after', session })
      if (!employee) fail('Employee not found', 404)
      if (fields.disabled) await sessions().deleteMany({ userId: employee._id }, { session })
      await audit(db, user, 'employee.updated', employee._id, session)
      return employee
    })
    res.json(publicUser(updated))
  })

  app.get('/api/audit', async (req, res) => {
    const offset = Math.min(10000, Math.max(0, Number.parseInt(req.query.offset, 10) || 0))
    res.json(await req.account.db.collection('audit').find().sort({ time: -1, _id: -1 }).skip(offset).limit(100).toArray())
  })
  app.get('/api/backup', async (req, res) => {
    const { user, shop, db } = req.account
    await rate('backup:' + user._id, 5, 3600000)
    await audit(db, user, 'backup.exported')
    const session = context().client.startSession({ snapshot: true })
    async function* exportRows() {
      const checksum = createHash('sha256')
      let records = 0
      const line = value => {
        const encoded = EJSON.stringify(value, { relaxed: false }) + '\n'
        checksum.update(encoded)
        return encoded
      }
      try {
        yield line({ format: 'dukaanvoice-business-v1', shop: publicShop(shop), exportedAt: new Date().toISOString() })
        for (const collection of shopCollections) {
          for await (const document of db.collection(collection).find({}, { session })) {
            records++
            yield line({ collection, document })
          }
        }
        yield JSON.stringify({ complete: true, records, sha256: checksum.digest('hex') }) + '\n'
      } finally { await session.endSession() }
    }
    res.type('application/x-ndjson').attachment('dukaanvoice-business.ndjson')
    await pipeline(Readable.from(exportRows()), res)
  })
}

module.exports = { initialize, register, scoped, audit, shopCollections }
