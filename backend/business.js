const { createHash, randomUUID } = require('node:crypto')
const { pipeline } = require('node:stream/promises')

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }) }
const text = (value, label, required = false) => {
  if (value == null && !required) return ''
  if (typeof value !== 'string' || value.trim().length > 160 || (required && !value.trim())) fail('Invalid ' + label)
  return value.trim()
}
const quantity = (value, zero = false) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < (zero ? 0 : 0.001) || value > 1e8 || Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-5) fail('Enter a valid quantity with up to three decimal places')
  return value
}
const paise = (value, zero = true) => {
  const result = typeof value === 'number' ? Math.round(value * 100) : NaN
  if (!Number.isSafeInteger(result) || result < (zero ? 0 : 1) || result > 1e12 || Math.abs(result - value * 100) > 1e-4) fail('Enter a valid amount with up to two decimal places')
  return result
}
const stockUnitGroups = [
  { kg: 1000, g: 1 },
  { litre: 1000, liter: 1000, l: 1000, ml: 1 }
]
const stockQuantity = (value, unit, item) => {
  const entered = quantity(value)
  const inputUnit = unit == null ? item.unit : text(unit, 'unit', true)
  if (inputUnit.toLowerCase() === item.unit.toLowerCase()) return entered
  const group = stockUnitGroups.find(group => Object.hasOwn(group, item.unit.toLowerCase()) && Object.hasOwn(group, inputUnit.toLowerCase()))
  if (!group) fail('Use a unit compatible with ' + item.unit)
  return quantity(entered * group[inputUnit.toLowerCase()] / group[item.unit.toLowerCase()])
}
const rounded = value => Math.round(value * 1000) / 1000
const clean = ({ _id, ...row }) => row
const list = (collection, filter = {}, sort = { time: -1 }, session) => collection.find(filter, { session }).sort(sort).toArray()
const now = () => new Date().toISOString()
const key = value => value.toLowerCase()
const escapeRegex = value => value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
const shortDate = value => {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dateKey.format(date)
}

async function initialize(db) {
  const schemas = {
    customers: { name: 'string', balancePaise: 'number' },
    suppliers: { name: 'string' },
    invoices: { number: 'string', lines: 'array', totalPaise: 'number', payment: 'string', time: 'string' },
    khata: { customerId: 'string', amountPaise: 'number', balancePaise: 'number', time: 'string' },
    supplierLedger: { supplierId: 'string', amountPaise: 'number', balancePaise: 'number', time: 'string' },
    movements: { productId: 'objectId', product: 'string', delta: 'number', stock: 'number', time: 'string' },
    operations: { fingerprint: 'string' }
  }
  await Promise.all(Object.entries(schemas).map(async ([collection, fields]) => {
    const properties = Object.fromEntries(Object.entries(fields).map(([field, bsonType]) => [field, { bsonType }]))
    for (const field of ['stock', 'totalPaise', 'balancePaise']) {
      if (properties[field]) properties[field].minimum = 0
    }
    try {
      await db.createCollection(collection, { validator: { $jsonSchema: { bsonType: 'object', required: Object.keys(fields), properties } } })
    } catch (error) {
      if (error.code !== 48) throw error
    }
  }))
  await Promise.all([
    db.collection('inventory').createIndex({ nameKey: 1 }, { unique: true, sparse: true }),
    db.collection('inventory').createIndex({ skuKey: 1 }, { unique: true, sparse: true }),
    db.collection('transactions').createIndex({ time: -1 }),
    db.collection('invoices').createIndex({ customerId: 1, time: -1 }),
    db.collection('invoices').createIndex({ number: 1 }, { unique: true }),
    db.collection('transactions').createIndex({ supplierId: 1, time: -1 }),
    db.collection('khata').createIndex({ customerId: 1, time: 1, sequence: 1 }),
    db.collection('movements').createIndex({ productId: 1, time: -1 }),
    db.collection('movements').createIndex({ time: -1, _id: -1 }),
    db.collection('supplierLedger').createIndex({ supplierId: 1, time: 1, sequence: 1 }),
    db.collection('audit').createIndex({ time: -1, _id: -1 }),
    db.collection('customers').createIndex({ name: 1, _id: 1 }),
    db.collection('suppliers').createIndex({ name: 1, _id: 1 })
  ])
  try {
    await db.collection('counters').updateOne({ _id: 'invoice' }, { $setOnInsert: { sequence: 0 } }, { upsert: true })
  } catch (error) {
    if (error.code !== 11000) throw error
  }
}

function register(app, context) {
  const col = name => context().db.collection(name)
  function employeeResponse(result, user) {
    if (user.role === 'owner' || !result || typeof result !== 'object') return result
    const { cogsPaise, averageCostPaise, seller, ...clean } = result
    if (Array.isArray(result)) return result.map(value => employeeResponse(value, user))
    for (const name of ['inventory', 'lines', 'invoices', 'transaction', 'invoice']) {
      if (clean[name]) clean[name] = employeeResponse(clean[name], user)
    }
    if (user.permissions.includes('inventory') && averageCostPaise != null) clean.averageCostPaise = averageCostPaise
    if (seller) clean.seller = seller
    return clean
  }
  const route = (method, path, action) => app[method]('/api' + path, async (req, res) => {
    if (['post', 'put'].includes(method) && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) fail('Provide a JSON object')
    const result = await action(req, res)
    if (!res.headersSent) res.status(method === 'post' ? 201 : 200).json(employeeResponse(result, req.account.user))
  })
  const inventory = async session => (await col('inventory').find({ archived: { $ne: true } }, { session }).toArray()).map(clean)
  const hydrate = async result => result.inventory ? { ...result, inventory: await inventory() } : result
  async function atomic(req, action) {
    const key = text(req.get('Idempotency-Key'), 'request identifier')
    const { db, master, audit, user } = context()
    const id = key ? user._id + ':' + key : ''
    const session = context().client.startSession()
    const fingerprint = createHash('sha256').update(JSON.stringify([req.method, req.path, req.body])).digest('hex')
    try {
      const result = await session.withTransaction(async () => {
        if (id) {
          const prior = await col('operations').findOne({ _id: id }, { session })
          if (prior) {
            if (prior.fingerprint !== fingerprint) fail('Request identifier already used', 409)
            return prior.result
          }
          await col('operations').insertOne({ _id: id, fingerprint }, { session })
        }
        await master.collection('shops').updateOne({ _id: user.shopId }, { $inc: { businessRevision: 1 } }, { session })
        const result = await action(session)
        await audit(db, user, req.method + ' ' + req.route.path, String(result.invoice?._id || result.transaction?._id || result._id || '') || null, session)
        if (id) await col('operations').updateOne({ _id: id }, { $set: { result } }, { session })
        return result
      })
      return await hydrate(result)
    } catch (error) {
      if (error.code !== 11000) throw error
      if (id) {
        const prior = await col('operations').findOne({ _id: id })
        if (prior?.fingerprint === fingerprint) return hydrate(prior.result)
      }
      fail('A record with these details already exists', 409)
    } finally {
      await session.endSession()
    }
  }

  async function product(name, session) {
    const item = await col('inventory').findOne({ name, archived: { $ne: true } }, { session })
    if (!item) fail('Product not found', 404)
    return item
  }

  async function move(item, delta, reason, newAverage, reference, session, time = now()) {
    const stock = rounded(Number(item.stock) + delta)
    if (Number(item.stock) + delta < -1e-9) fail('Insufficient stock for ' + item.name + '. Available: ' + item.stock + ' ' + item.unit, 409)
    const set = { stock }
    if (newAverage !== undefined) set.averageCostPaise = newAverage
    await col('inventory').updateOne({ _id: item._id }, { $set: set }, { session })
    if (delta) await col('movements').insertOne({
      productId: item._id, product: item.name, unit: item.unit, delta, stock, reason, reference, time
    }, { session })
  }

  function stockFields(body, previous) {
    const result = {}
    for (const field of ['name', 'unit', 'sku', 'category']) {
      if (body[field] !== undefined || (!previous && ['name', 'unit'].includes(field))) {
        result[field] = text(body[field], field, ['name', 'unit'].includes(field))
      }
    }
    if (result.name) result.nameKey = key(result.name)
    if (result.sku) result.skuKey = key(result.sku)
    if (body.threshold !== undefined || !previous) result.threshold = quantity(body.threshold ?? 0, true)
    if (body.sellingPrice !== undefined) result.sellingPricePaise = body.sellingPrice === null ? null : paise(body.sellingPrice)
    if (body.costPrice !== undefined) result.averageCostPaise = body.costPrice === null ? null : paise(body.costPrice)
    if (previous && result.unit && result.unit !== previous.unit && previous.stock > 0) fail('Set stock to zero before changing its unit')
    return result
  }

  async function ensureName(fields, session, previous) {
    if (!fields.name) return
    const match = await col('inventory').findOne({ name: { $regex: '^' + escapeRegex(fields.name) + '$', $options: 'i' } }, { session })
    if (match && String(match._id) !== String(previous?._id)) fail('Product name already exists', 409)
  }

  // Attach the current catalogue after committing or replaying a stock-changing operation.
  route('post', '/inventory', req => atomic(req, async session => {
    const fields = stockFields(req.body)
    await ensureName(fields, session)
    const item = { ...fields, stock: 0 }
    await col('inventory').insertOne(item, { session })
    await move(item, quantity(req.body.stock ?? 0, true), 'Opening stock', undefined, null, session)
    return { inventory: true }
  }))
  route('put', '/inventory/:name', req => atomic(req, async session => {
    const item = await product(req.params.name, session)
    const fields = stockFields(req.body, item)
    await ensureName(fields, session, item)
    const update = { $set: fields }
    if (fields.sku === '') update.$unset = { skuKey: '' }
    await col('inventory').updateOne({ _id: item._id }, update, { session })
    const stock = req.body.stock === undefined ? item.stock : quantity(req.body.stock, true)
    await move({ ...item, ...fields }, rounded(stock - item.stock), 'Stock adjustment', undefined, null, session)
    return { inventory: true }
  }))
  route('delete', '/inventory/:name', req => atomic(req, async session => {
    const item = await product(req.params.name, session)
    if (item.stock !== 0) fail('Set stock to zero before archiving this product', 409)
    await col('inventory').updateOne({ _id: item._id }, { $set: { archived: true, archivedAt: now() } }, { session })
    return { inventory: true }
  }))
  route('get', '/movements', (req, res) => {
    const name = text(req.query.product, 'product')
    return context().page(req, res, col('movements').find(name ? { product: name } : {}).sort({ time: -1, _id: -1 }))
  })

  function people(collection, endpoint) {
    route('get', '/' + endpoint, async (req, res) => {
      const search = text(req.query.search, 'search')
      const pattern = { $regex: escapeRegex(search), $options: 'i' }
      const filter = search ? { $or: [{ name: pattern }, { phone: pattern }, { email: pattern }] } : {}
      if (endpoint === 'customers' && req.query.balance === 'pending') filter.balancePaise = { $gt: 0 }
      if (endpoint === 'customers' && req.query.balance === 'settled') filter.balancePaise = 0
      if (req.query.summary === '1' && req.account.user.role === 'owner') {
        const [row] = await col(collection).aggregate([{ $group: { _id: null, total: { $sum: '$balancePaise' } } }]).toArray()
        res.set('X-Total-Outstanding-Paise', String(row?.total ?? 0))
      }
      return context().page(req, res, col(collection).find(filter).sort({ name: 1, _id: 1 }))
    })
    async function save(req, session) {
      const fields = {
        name: text(req.body.name, 'name', true), phone: text(req.body.phone, 'phone'),
        email: text(req.body.email, 'email'), address: text(req.body.address, 'address')
      }
      if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) fail('Enter a valid email address')
      if (!req.params.id) {
        const record = { _id: randomUUID(), ...fields, createdAt: now() }
        record.balancePaise = 0
        await col(collection).insertOne(record, { session })
        return record
      }
      const record = await col(collection).findOneAndUpdate({ _id: req.params.id }, { $set: fields }, { returnDocument: 'after', session })
      if (!record) fail('Profile not found', 404)
      return record
    }
    route('post', '/' + endpoint, req => atomic(req, session => save(req, session)))
    route('put', '/' + endpoint + '/:id', req => atomic(req, session => save(req, session)))
  }
  people('customers', 'customers')
  people('suppliers', 'suppliers')

  async function profile(collection, id, session) {
    const record = await col(collection).findOne({ _id: text(id, 'profile', true) }, { session })
    if (!record) fail('Profile not found', 404)
    return record
  }

  async function ledger(customer, amount, kind, reference, method, session, time = now()) {
    const balancePaise = customer.balancePaise + amount
    if (!Number.isSafeInteger(balancePaise)) fail('Customer balance is out of range')
    if (balancePaise < 0) fail('Repayment exceeds outstanding balance', 409)
    const updated = await col('customers').findOneAndUpdate({ _id: customer._id }, { $inc: { balancePaise: amount, ledgerVersion: 1 } }, { session, returnDocument: 'after' })
    const row = { _id: randomUUID(), customerId: customer._id, sequence: updated.ledgerVersion, amountPaise: amount, balancePaise, kind, reference, method, time }
    await col('khata').insertOne(row, { session })
    return row
  }
  route('get', '/customers/:id', async req => {
    const customer = await profile('customers', req.params.id)
    return { customer, invoices: await list(col('invoices'), { customerId: customer._id }), ledger: await list(col('khata'), { customerId: customer._id }, { time: 1, sequence: 1, _id: 1 }) }
  })
  route('post', '/customers/:id/payments', req => atomic(req, async session => {
    if (!req.get('Idempotency-Key')) fail('A request identifier is required')
    const customer = await profile('customers', req.params.id, session)
    const method = paymentMethod(req.body.method, ['Cash', 'UPI'])
    return ledger(customer, -paise(req.body.amount, false), 'Repayment', null, method, session)
  }))
  route('get', '/suppliers/:id', async req => {
    const supplier = await profile('suppliers', req.params.id)
    return { supplier, purchases: await list(col('transactions'), { supplierId: supplier._id }), ledger: await list(col('supplierLedger'), { supplierId: supplier._id }, { time: 1, sequence: 1, _id: 1 }) }
  })

  async function supplierLedger(supplier, amount, kind, reference, method, session, time = now()) {
    const balancePaise = (supplier.balancePaise ?? 0) + amount
    if (!Number.isSafeInteger(balancePaise)) fail('Supplier balance is out of range')
    if (balancePaise < 0) fail('Repayment exceeds the supplier balance', 409)
    const updated = await col('suppliers').findOneAndUpdate({ _id: supplier._id }, { $inc: { balancePaise: amount, ledgerVersion: 1 } }, { session, returnDocument: 'after' })
    const row = { _id: randomUUID(), supplierId: supplier._id, sequence: updated.ledgerVersion, amountPaise: amount, balancePaise, kind, reference, method, time }
    await col('supplierLedger').insertOne(row, { session })
    return row
  }
  route('post', '/suppliers/:id/payments', req => atomic(req, async session => {
    if (!req.get('Idempotency-Key')) fail('A request identifier is required')
    const supplier = await profile('suppliers', req.params.id, session)
    return supplierLedger(supplier, -paise(req.body.amount, false), 'Repayment', null, paymentMethod(req.body.method, ['Cash', 'UPI']), session)
  }))

  function paymentMethod(value, options) {
    if (!options.includes(value)) fail('Select a valid payment method')
    return value
  }
  function saleCost(item, units) {
    return Number.isFinite(item.averageCostPaise) ? Math.round(item.averageCostPaise * units) : null
  }

  route('post', '/transactions', req => atomic(req, async session => {
    const body = req.body
    const type = body.type
    if (!['Sale', 'Purchase', 'Expense'].includes(type)) fail('Invalid transaction type')
    if (type === 'Sale' && req.account.user.role !== 'owner' && !req.account.user.permissions.includes('billing')) fail('Billing permission is required', 403)
    if (!req.get('Idempotency-Key')) fail('A request identifier is required')
    const amountPaise = paise(body.amount, false)
    const time = now()
    const transaction = { name: text(body.name, 'description', true), amount: amountPaise / 100, amountPaise, type, time }
    if (type !== 'Expense') {
      const item = await product(text(body.product, 'product', true), session)
      const units = stockQuantity(body.quantity, body.unit, item)
      transaction.product = item.name
      transaction.productId = item._id
      transaction.quantity = units
      transaction.unit = item.unit
      if (type === 'Sale') transaction.cogsPaise = saleCost(item, units)
      if (type === 'Purchase') {
        transaction.payment = paymentMethod(body.payment ?? 'Cash', ['Cash', 'UPI', 'Credit'])
        if (body.supplierId || transaction.payment === 'Credit') {
          const supplier = await profile('suppliers', body.supplierId, session)
          transaction.supplierId = supplier._id
          if (transaction.payment === 'Credit') await supplierLedger(supplier, amountPaise, 'Credit purchase', null, 'Credit', session, time)
        }
      }
      const runningCost = type === 'Purchase'
        ? item.stock === 0 ? amountPaise / units
          : Number.isFinite(item.averageCostPaise) ? (item.averageCostPaise * item.stock + amountPaise) / (item.stock + units) : null
        : undefined
      await move(item, type === 'Sale' ? -units : units, type, runningCost, null, session, time)
    }
    await col('transactions').insertOne(transaction, { session })
    return { transaction, inventory: true }
  }))

  route('get', '/invoices', (req, res) => context().page(req, res, col('invoices').find({}, { projection: { 'seller.logo': 0 } }).sort({ time: -1, _id: -1 })))
  route('post', '/invoices', req => atomic(req, async session => {
    if (!req.get('Idempotency-Key')) fail('A request identifier is required')
    const body = req.body
    const payment = paymentMethod(body.payment, ['Cash', 'UPI', 'Credit'])
    const customer = payment === 'Credit' || body.customerId ? await profile('customers', body.customerId, session) : null
    if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) fail('Add between 1 and 100 products')
    const time = now()
    const _id = randomUUID()
    const lines = []
    const products = new Set()
    for (const line of body.lines) {
      if (!line || typeof line !== 'object' || Array.isArray(line)) fail('Invalid invoice line')
      const item = await product(text(line.product, 'product', true), session)
      if (products.has(item.name)) fail('Use one invoice line per product')
      products.add(item.name)
      const entered = quantity(line.quantity)
      const units = stockQuantity(entered, line.unit, item)
      const pricePaise = paise(line.price, false)
      const subtotalPaise = Math.round(entered * pricePaise)
      if (!Number.isSafeInteger(subtotalPaise) || subtotalPaise < 1 || subtotalPaise > 1e12) fail('Invoice line total is out of range')
      await move(item, -units, 'Invoice sale', undefined, _id, session, time)
      lines.push({ productId: item._id, product: item.name, unit: item.unit, quantity: units, enteredUnit: line.unit ?? item.unit, enteredQuantity: entered, pricePaise, subtotalPaise, cogsPaise: saleCost(item, units) })
    }
    const subtotalPaise = lines.reduce((sum, line) => sum + line.subtotalPaise, 0)
    const discountPaise = paise(body.discount ?? 0)
    if (discountPaise >= subtotalPaise) fail('Discount must be less than subtotal')
    const taxablePaise = subtotalPaise - discountPaise
    const taxRate = body.taxRate ?? 0
    const shop = await context().master.collection('shops').findOne({ _id: req.account.user.shopId }, { session })
    if (!Number.isInteger(taxRate) || (taxRate !== 0 && !(shop.taxRates ?? []).includes(taxRate))) fail('Choose a configured tax rate')
    const taxPaise = Number((BigInt(taxablePaise) * BigInt(taxRate) + 5000n) / 10000n)
    const totalPaise = taxablePaise + taxPaise
    const seller = { name: shop.name, ownerName: shop.ownerName, address: shop.address, contact: shop.contact, gstin: shop.gstin, logo: shop.logo }
    const cogsPaise = lines.some(line => line.cogsPaise === null) ? null : lines.reduce((sum, line) => sum + line.cogsPaise, 0)
    const sequence = await col('counters').findOneAndUpdate({ _id: 'invoice' }, { $inc: { sequence: 1 } }, { upsert: true, returnDocument: 'after', session })
    const number = shop.invoicePrefix + '-' + String(sequence.sequence).padStart(6, '0')
    const invoice = { _id, number, time, lines, subtotalPaise, discountPaise, taxablePaise, taxPaise, taxRate, totalPaise, cogsPaise, payment, seller, customerId: customer?._id ?? null, customerName: customer?.name ?? '' }
    await col('invoices').insertOne(invoice, { session })
    await col('transactions').insertOne({
      name: number, time, type: 'Sale', amount: taxablePaise / 100, amountPaise: taxablePaise, taxPaise, cashAmountPaise: totalPaise, cogsPaise, payment, invoiceId: _id, customerId: invoice.customerId
    }, { session })
    if (payment === 'Credit') await ledger(customer, totalPaise, 'Credit sale', number, payment, session, time)
    return { invoice, inventory: true }
  }))

  route('get', '/invoices/:id/pdf', async (req, res) => {
    const invoice = await col('invoices').findOne({ _id: req.params.id })
    if (!invoice) fail('Invoice not found', 404)
    const { default: PDFDocument } = await import('pdfkit')
    const doc = new PDFDocument({ margin: 44, size: 'A4' })
    res.type('application/pdf')
    res.setHeader('Content-Disposition', 'inline; filename="' + invoice.number + '.pdf"')
    const amount = value => 'INR ' + (value / 100).toFixed(2)
    const fonts = context().invoiceFonts
    doc.font(fonts.latin)
    const localized = value => {
      const parts = String(value).split(/([\u0900-\u097f\u200c\u200d]+(?:\s+[\u0900-\u097f\u200c\u200d]+)*)/u).filter(Boolean)
      parts.forEach((part, index) => doc.font(/[\u0900-\u097f]/u.test(part) ? fonts.devanagari : fonts.latin).text(part, { continued: index < parts.length - 1 }))
      doc.font(fonts.latin)
    }
    const seller = invoice.seller ?? context().shop
    if (seller.logo) {
      try { doc.image(Buffer.from(seller.logo.split(',')[1], 'base64'), { fit: [76, 42] }); doc.moveDown() }
      catch { /* A damaged logo must not prevent invoice printing. */ }
    }
    doc.fontSize(22)
    localized(seller.name)
    doc.fontSize(10)
    for (const value of [seller.ownerName, seller.address, seller.contact, seller.gstin && 'GSTIN: ' + seller.gstin].filter(Boolean)) localized(value)
    doc.moveDown().fontSize(16).text(invoice.number)
    doc.moveDown().fontSize(11).text(shortDate(invoice.time) + '   •   ' + invoice.payment)
    if (invoice.customerName) { doc.moveDown(); localized('Customer: ' + invoice.customerName) }
    doc.moveDown().fontSize(13).text('Items')
    for (const line of invoice.lines) {
      doc.moveDown(0.45).fontSize(11)
      localized(line.product)
      doc.text((line.enteredQuantity ?? line.quantity) + ' ' + (line.enteredUnit ?? line.unit) + ' × ' + amount(line.pricePaise) + ' = ' + amount(line.subtotalPaise))
    }
    doc.moveDown().text('Subtotal: ' + amount(invoice.subtotalPaise))
    doc.text('Discount: ' + amount(invoice.discountPaise))
    if (invoice.taxPaise) doc.text('GST (' + invoice.taxRate / 100 + '%): ' + amount(invoice.taxPaise))
    doc.fontSize(15).text('Total: ' + amount(invoice.totalPaise))
    doc.end()
    await pipeline(doc, res)
  })

  async function report(req) {
    const date = value => {
      if (!value) return ''
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || shortDate(value) !== value) fail('Invalid date')
      return value
    }
    const from = date(req.query.from)
    const to = date(req.query.to)
    if (from && to && from > to) fail('Start date must precede end date')
    const inRange = row => {
      if (!from && !to) return true
      const day = shortDate(row.time)
      return day && (!from || day >= from) && (!to || day <= to)
    }
    const bounds = {}
    if (from) bounds.$gte = new Date(from + 'T00:00:00+05:30')
    if (to) bounds.$lt = new Date(Date.parse(to + 'T00:00:00+05:30') + 86400000)
    const timeFilter = from || to ? { $or: [
      { time: bounds },
      { time: Object.fromEntries(Object.entries(bounds).map(([op, value]) => [op, value.toISOString()])) },
      { time: { $type: 'string', $not: /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/u } }
    ] } : {}
    const session = context().client.startSession()
    let snapshot
    try {
      snapshot = await session.withTransaction(async () => ({
        all: await list(col('transactions'), timeFilter, undefined, session),
        paid: await list(col('khata'), { ...timeFilter, kind: 'Repayment' }, undefined, session),
        supplierPaid: await list(col('supplierLedger'), { ...timeFilter, kind: 'Repayment' }, undefined, session),
        invoices: await col('invoices').find(timeFilter, { session, projection: { lines: 1, time: 1 } }).toArray(),
        suppliers: await list(col('suppliers'), {}, undefined, session),
        stock: await inventory(session),
        customers: await list(col('customers'), {}, undefined, session)
      }), { readConcern: { level: 'snapshot' } })
    } finally {
      await session.endSession()
    }
    const { all, paid, supplierPaid, invoices, stock, customers, suppliers } = snapshot
    const rows = all.filter(inRange)
    const total = { sales: 0, purchases: 0, expenses: 0, cogs: 0, unknownSales: 0, received: 0, outstanding: 0, supplierOutstanding: 0, supplierPayments: 0, paidPurchases: 0, taxBilled: 0 }
    const best = new Map()
    const count = line => {
      const id = String(line.productId ?? line.product) + ':' + (line.unit ?? '')
      const entry = best.get(id) ?? { id, product: line.product, unit: line.unit, quantity: 0 }
      entry.quantity = rounded(entry.quantity + line.quantity)
      best.set(id, entry)
    }
    for (const row of rows) {
      const amount = row.amountPaise ?? Math.round(Number(row.amount) * 100)
      if (row.type === 'Sale') {
        total.sales += amount
        total.taxBilled += row.taxPaise ?? 0
        if (row.payment !== 'Credit') total.received += row.cashAmountPaise ?? amount
        if (Number.isFinite(row.cogsPaise)) total.cogs += row.cogsPaise
        else total.unknownSales++
        if (row.product && Number.isFinite(row.quantity)) count(row)
      }
      if (row.type === 'Purchase') {
        total.purchases += amount
        if (row.payment !== 'Credit') total.paidPurchases += amount
      }
      if (row.type === 'Expense') total.expenses += amount
    }
    for (const invoice of invoices.filter(inRange)) for (const line of invoice.lines) count(line)
    for (const payment of paid.filter(inRange)) total.received -= payment.amountPaise
    total.outstanding = customers.reduce((sum, customer) => sum + customer.balancePaise, 0)
    total.supplierOutstanding = suppliers.reduce((sum, supplier) => sum + (supplier.balancePaise ?? 0), 0)
    for (const payment of supplierPaid.filter(inRange)) total.supplierPayments -= payment.amountPaise
    total.cashFlow = total.received - total.paidPurchases - total.supplierPayments - total.expenses
    total.grossProfit = total.unknownSales ? null : total.sales - total.cogs
    total.netProfit = total.grossProfit === null ? null : total.grossProfit - total.expenses
    return { shop: context().shop.name, total, rows, inventory: stock, customers, suppliers, best: [...best.values()].sort((a, b) => b.quantity - a.quantity) }
  }
  route('get', '/reports', async req => {
    const data = await report(req)
    const filtered = ['Sale', 'Purchase', 'Expense'].includes(req.query.type) ? data.rows.filter(row => row.type === req.query.type) : data.rows
    const offset = Math.min(100000, Math.max(0, Number.parseInt(req.query.offset, 10) || 0))
    const rows = filtered.slice(offset, offset + 100)
    return { ...data, rows, nextOffset: offset + rows.length < filtered.length ? offset + rows.length : null }
  })
  route('get', '/reports/:kind.csv', async (req, res) => {
    const data = await report(req)
    const amount = value => value === null ? 'Unavailable' : (value / 100).toFixed(2)
    const kind = req.params.kind
    let rows
    const type = new Map([['sales', 'Sale'], ['purchases', 'Purchase'], ['expenses', 'Expense']]).get(kind)
    if (type) rows = [['Date', 'Description', 'Amount (INR)'], ...data.rows.filter(row => row.type === type).map(row => [row.time, row.name, row.amount])]
    if (kind === 'profit-loss') rows = [['Metric', 'INR'], ...Object.entries(data.total).filter(([name]) => name !== 'unknownSales').map(([name, value]) => [name === 'cogs' && data.total.unknownSales ? 'Known COGS only' : name, amount(value)]), ['Sales with unknown cost', data.total.unknownSales]]
    if (kind === 'inventory') rows = [['Product', 'SKU', 'Category', 'Stock', 'Unit', 'Threshold'], ...data.inventory.map(item => [item.name, item.sku, item.category, item.stock, item.unit, item.threshold])]
    if (kind === 'credit') rows = [['Customer', 'Outstanding (INR)'], ...data.customers.map(customer => [customer.name, amount(customer.balancePaise)])]
    if (kind === 'supplier-credit') rows = [['Supplier', 'Outstanding (INR)'], ...data.suppliers.map(supplier => [supplier.name, amount(supplier.balancePaise ?? 0)])]
    if (kind === 'best-selling') rows = [['Product', 'Quantity', 'Stock unit'], ...data.best.map(item => [item.product, item.quantity, item.unit])]
    if (!rows) fail('Report not found', 404)
    const cell = value => {
      const str = String(value ?? '')
      const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(str) && !/^-?\d+(?:\.\d+)?$/.test(str) ? "'" + str : str
      return '"' + safe.replaceAll('"', '""') + '"'
    }
    res.type('text/csv').attachment(kind + '.csv').send('\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n'))
  })
}

module.exports = { initialize, register }
