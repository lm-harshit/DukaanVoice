require('dotenv').config({ quiet: true })
const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const { AsyncLocalStorage } = require('node:async_hooks')
const { MongoClient } = require('mongodb')
const auth = require('./auth')
const business = require('./business')

const app = express()
const PORT = Number(process.env.PORT || 5000)
const scope = new AsyncLocalStorage()
const production = process.env.NODE_ENV === 'production'
const publicOrigins = new Set((process.env.FRONTEND_URL || (production ? '' : 'http://localhost:5173,http://localhost:3000'))
  .split(',').map(value => value.trim()).filter(Boolean))
if (production && !process.env.MONGODB_DB_NAME) throw Error('Set MONGODB_DB_NAME explicitly in production')
if (production && !publicOrigins.size) throw Error('Set FRONTEND_URL to the public application origin')
for (const origin of publicOrigins) {
  const parsed = new URL(origin)
  if (parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol) || production && parsed.protocol !== 'https:') {
    throw Error('FRONTEND_URL must contain exact browser origins')
  }
}
if (process.env.TRUST_PROXY) {
  // Configure only the actual reverse proxy hop count. Do not accept arbitrary forwarding.
  const hops = Number(process.env.TRUST_PROXY)
  if (!Number.isInteger(hops) || hops < 1 || hops > 5) throw Error('Invalid TRUST_PROXY')
  app.set('trust proxy', hops)
}
app.enable('case sensitive routing')
app.enable('strict routing')
app.disable('x-powered-by')
app.use(helmet({ strictTransportSecurity: production, contentSecurityPolicy: production }))
app.use(cors({
  origin(origin, callback) { callback(null, origin && publicOrigins.has(origin) ? origin : false) },
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'X-DukaanVoice-Request', 'X-DukaanVoice-Shop', 'Idempotency-Key'],
  exposedHeaders: ['X-Next-Offset', 'X-Total-Outstanding-Paise']
}))
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  res.set('Vercel-CDN-Cache-Control', 'no-store')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (req.get('X-DukaanVoice-Request') !== '1' || req.get('Origin') && !publicOrigins.has(req.get('Origin')) ||
      req.get('Sec-Fetch-Site') === 'cross-site')) {
    return res.status(403).json({ message: 'Request origin could not be verified' })
  }
  next()
})
app.use(express.json({ limit: '240kb' }))

let client
let db
let connectionPromise
function connect() {
  if (!connectionPromise) {
    connectionPromise = (async () => {
      client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 15, serverSelectionTimeoutMS: 6500 })
      await client.connect()
      db = client.db(process.env.MONGODB_DB_NAME || 'dukaanvoice')
      await auth.initialize(db)
    })().catch(async () => {
      await client?.close().catch(() => {})
      connectionPromise = null
      throw Object.assign(new Error('Database is temporarily unavailable'), { status: 503 })
    })
  }
  return connectionPromise
}

app.get('/', (req, res) => res.json({ service: 'DukaanVoice API' }))
app.get('/api/health', async (req, res) => {
  await connect()
  try { await db.command({ ping: 1 }) } catch { return res.status(503).json({ status: 'unavailable' }) }
  res.json({ status: 'ready' })
})
app.use('/api', async (req, res, next) => { await connect(); next() })
auth.register(app, () => ({ db, client }), business.initialize)
app.use('/api', (req, res, next) => scope.run(req.account, next))

const clean = ({ _id, ...record }) => record
const transactionFor = (record, user) => {
  const row = clean(record)
  if (user.role !== 'owner') delete row.cogsPaise
  return row
}
const collection = name => scope.getStore().db.collection(name)

function page(req, res, cursor) {
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100))
  const offset = Math.min(100000, Math.max(0, Number.parseInt(req.query.offset, 10) || 0))
  return cursor.skip(offset).limit(limit + 1).toArray().then(rows => {
    if (rows.length > limit) res.set('X-Next-Offset', String(offset + limit))
    return rows.slice(0, limit)
  })
}
const inventory = async () => {
  const user = scope.getStore().user
  const projection = user.role === 'owner' || user.permissions.includes('inventory') ? {} : { averageCostPaise: 0 }
  return (await collection('inventory').find({ archived: { $ne: true } }, { projection }).toArray()).map(clean)
}
const transactions = () => collection('transactions').find().sort({ time: -1, _id: -1 })

app.get('/api/data', async (req, res) => {
  const hasTransactions = req.account.user.role === 'owner' || req.account.user.permissions.includes('transactions')
  const items = await inventory()
  if (!hasTransactions) return res.json({ inventory: items, transactions: [], analytics: [], totals: { sales: 0, purchases: 0, expenses: 0, orders: 0, count: 0 } })
  const since = new Date(Date.now() - 31 * 86400000).toISOString()
  const amount = { $convert: { input: '$amount', to: 'double', onError: 0, onNull: 0 } }
  const [recent, totals, analytics] = await Promise.all([
    transactions().limit(250).toArray(),
    collection('transactions').aggregate([
      { $group: { _id: '$type', total: { $sum: amount }, count: { $sum: 1 } } }
    ]).toArray(),
    collection('transactions').aggregate([
      { $match: { $or: [{ time: { $gte: since } }, { time: { $gte: new Date(since) } }] } },
      { $set: { parsed: { $convert: { input: '$time', to: 'date', onError: null, onNull: null } } } },
      { $match: { parsed: { $ne: null } } },
      { $group: { _id: { type: '$type', day: { $dateTrunc: { date: '$parsed', unit: 'day', timezone: 'Asia/Kolkata' } } }, amount: { $sum: amount } } },
      { $project: { _id: 0, type: '$_id.type', time: '$_id.day', amount: 1 } }
    ]).toArray()
  ])
  const sales = totals.find(item => item._id === 'Sale')
  res.json({ inventory: items, transactions: recent.map(row => transactionFor(row, req.account.user)), analytics, totals: {
    sales: sales?.total ?? 0, orders: sales?.count ?? 0, purchases: totals.find(item => item._id === 'Purchase')?.total ?? 0,
    expenses: totals.find(item => item._id === 'Expense')?.total ?? 0, count: totals.reduce((sum, item) => sum + item.count, 0)
  } })
})
app.get('/api/inventory', async (req, res) => res.json(await inventory()))
app.get('/api/transactions', async (req, res) => {
  const filter = {}
  if (req.query.search != null) {
    if (typeof req.query.search !== 'string' || req.query.search.length > 160) return res.status(400).json({ message: 'Invalid search' })
    filter.name = { $regex: req.query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
  }
  if (['Sale', 'Purchase', 'Expense'].includes(req.query.type)) filter.type = req.query.type
  res.json((await page(req, res, collection('transactions').find(filter).sort({ time: -1, _id: -1 }))).map(row => transactionFor(row, req.account.user)))
})

business.register(app, () => ({
  ...scope.getStore(), master: db, client, page, audit: auth.audit,
  invoiceFonts: {
    latin: require.resolve('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-latin-400-normal.woff'),
    devanagari: require.resolve('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff')
  }
}))

app.use('/api', (req, res) => res.status(404).json({ message: 'Endpoint not found' }))
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const unavailable = /Mongo(?:Network|ServerSelection)/.test(err.name)
  const status = unavailable ? 503 : Number.isInteger(err.status) && err.status >= 400 && err.status <= 599 ? err.status : 500
  if (status >= 500) console.error('API request failed', status, err.name)
  if (status === 429) res.set('Retry-After', '900')
  return res.status(status).json({ message: status === 503 ? 'Database is temporarily unavailable' :
    status === 413 ? 'Request body is too large' : status >= 500 ? 'Internal server error' :
      err.type === 'entity.parse.failed' ? 'Invalid JSON request' : err.message })
})

if (require.main === module && !process.env.VERCEL) app.listen(PORT, '0.0.0.0', () => console.log('DukaanVoice API listening on port ' + PORT))
module.exports = app
