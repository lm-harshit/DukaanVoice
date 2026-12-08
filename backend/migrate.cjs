const { MongoClient, BSON } = require('mongodb')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const { parseArgs } = require('node:util')
const { shopCollections, scoped, audit } = require('./auth')
const business = require('./business')

const maximum = 25000
const maxFileBytes = 16 * 1024 * 1024
const namePattern = /^[a-zA-Z0-9_-]{1,48}$/
async function readSource(client, options) {
  const entries = new Map()
  if (options.file) {
    const file = await fs.stat(options.file)
    if (!file.isFile() || file.size > maxFileBytes) throw Error('Choose a valid export under 16 MiB')
    const [header, ...rows] = (await fs.readFile(options.file, 'utf8')).trimEnd().split(/\r?\n/)
    const footer = rows.pop()
    if (!footer) throw Error('Export is incomplete')
    const final = JSON.parse(footer)
    const checksum = createHash('sha256').update([header, ...rows].join('\n') + '\n').digest('hex')
    if (final.complete !== true || final.records !== rows.length || final.sha256 !== checksum) throw Error('Export is incomplete or the integrity check failed')
    const meta = BSON.EJSON.parse(header)
    if (meta.format !== 'dukaanvoice-business-v1') throw Error('Unsupported export format')
    if (rows.length > maximum) throw Error('Export exceeds the automatic import limit')
    for (const line of rows) {
      const { collection, document } = BSON.EJSON.parse(line)
      if (!shopCollections.includes(collection) || !document || typeof document !== 'object' || Array.isArray(document) || document._id == null) {
        throw Error('Unsupported business record in export')
      }
      if (!entries.has(collection)) entries.set(collection, [])
      entries.get(collection).push(document)
    }
  } else {
    const db = client.db(options.legacy)
    let count = 0
    for (const collection of shopCollections) {
      const rows = await db.collection(collection).find().limit(maximum + 1).toArray()
      count += rows.length
      if (count > maximum) throw Error('Source exceeds the automatic import limit')
      if (rows.length) entries.set(collection, rows)
    }
  }
  return entries
}

async function migrate(client, options) {
  if (!namePattern.test(options.database ?? '') || (options.legacy && !namePattern.test(options.legacy))) throw Error('Specify valid database names')
  if (Boolean(options.legacy) === Boolean(options.file)) throw Error('Specify exactly one of --legacy or --file')
  if (!options.shop || !options.owner) throw Error('Specify the target shop identifier and owner email')
  const db = client.db(options.database)
  const owner = await db.collection('users').findOne({ email: options.owner.trim().toLowerCase(), role: 'owner', shopId: options.shop, disabled: { $ne: true } })
  if (!owner) throw Error('The owner does not match the target shop')
  const shop = await db.collection('shops').findOne({ _id: options.shop })
  if (!shop) throw Error('Target shop was not found')
  const target = scoped(db, shop._id)
  const records = await readSource(client, options)
  const counts = Object.fromEntries([...records].map(([collection, rows]) => [collection, rows.length]))
  if (!options.apply) return { mode: 'dry-run', shop: options.shop, counts }

  await business.initialize(target)
  const session = client.startSession()
  try {
    return await session.withTransaction(async () => {
      for (const collection of shopCollections) {
        if (['counters', 'audit'].includes(collection)) continue
        if (await target.collection(collection).findOne({}, { session, projection: { _id: 1 } })) throw Error('Target shop must have empty business collections')
      }
      const current = await target.collection('counters').findOne({ _id: 'invoice' }, { session })
      if (current?.sequence > 0) throw Error('Target shop already has an invoice sequence')
      const marked = await db.collection('shops').updateOne({ _id: shop._id, businessImportedAt: { $exists: false } }, { $set: { businessImportedAt: new Date().toISOString() } }, { session })
      if (!marked.modifiedCount) throw Error('Target shop already has an import marker')
      for (const [collection, source] of records) {
        if (collection === 'counters') continue
        for (let offset = 0; offset < source.length; offset += 500) {
          await target.collection(collection).insertMany(source.slice(offset, offset + 500), { session })
        }
      }
      const numbers = (records.get('invoices') ?? []).reduce((maximum, invoice) => {
        const value = Number(String(invoice.number ?? '').match(/-(\d+)$/)?.[1])
        return Number.isSafeInteger(value) ? Math.max(maximum, value) : maximum
      }, 0)
      const saved = records.get('counters')?.find(row => row._id === 'invoice')?.sequence ?? 0
      await target.collection('counters').updateOne({ _id: 'invoice' }, { $max: { sequence: Math.max(numbers, saved, shop.invoiceStart - 1) } }, { session })
      await audit(target, owner, options.legacy ? 'business.legacy_imported' : 'business.backup_imported', null, session)
      return { mode: 'applied', shop: options.shop, counts }
    })
  } finally { await session.endSession() }
}

async function main() {
  const { values } = parseArgs({ options: {
    database: { type: 'string' }, shop: { type: 'string' }, owner: { type: 'string' },
    legacy: { type: 'string' }, file: { type: 'string' }, apply: { type: 'boolean' }, 'allow-remote': { type: 'boolean' }
  } })
  const uri = process.env.DUKAANVOICE_MIGRATION_URI
  if (!uri || (!values['allow-remote'] && !/^mongodb:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+(?:\/|$)/.test(uri))) {
    throw Error('Provide a loopback DUKAANVOICE_MIGRATION_URI, or explicitly allow a separately approved remote operation')
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 6500 })
  try {
    await client.connect()
    console.log(JSON.stringify(await migrate(client, values), null, 2))
  } finally { await client.close() }
}
if (require.main === module) main().catch(error => {
  console.error(error.code ? 'Migration failed with database error ' + error.code : error.message)
  process.exitCode = 1
})
module.exports = { migrate }
