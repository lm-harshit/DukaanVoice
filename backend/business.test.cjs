const assert = require('node:assert/strict')
const { fork, spawn } = require('node:child_process')
const fs = require('node:fs/promises')
const { createServer } = require('node:net')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const { scoped } = require('./auth')
const { migrate } = require('./migrate.cjs')
const { MongoClient } = require('mongodb')

const host = '127.0.0.1'
const children = new Set()
const pause = () => new Promise(resolve => setTimeout(resolve, 150))
function port() {
  return new Promise((resolve, reject) => {
    const server = createServer().once('error', reject)
    server.listen(0, host, () => {
      const value = server.address().port
      server.close(() => resolve(value))
    })
  })
}
async function until(operation, description) {
  let cause
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const value = await operation()
      if (value) return value
    } catch (error) { cause = error }
    await pause()
  }
  throw new Error(description, { cause })
}
function terminate(child) {
  if (child.exitCode !== null || child.signalCode) return Promise.resolve()
  return new Promise(resolve => {
    child.once('exit', resolve)
    child.kill()
  })
}
async function main() {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'dukaanvoice-phase2-'))
  const mongoPort = await port()
  const uri = 'mongodb://' + host + ':' + mongoPort + '/?directConnection=true'
  const startMongo = () => spawn(process.env.DUKAANVOICE_TEST_MONGOD || 'mongod', [
    '--dbpath', directory, '--logpath', path.join(directory, 'mongo.log'),
    '--port', String(mongoPort), '--bind_ip', host, '--replSet', 'dukaanvoiceTest'
  ], { windowsHide: true, stdio: 'ignore' })
  const mongo = startMongo()
  children.add(mongo)
  let mongoError
  mongo.on('error', error => { mongoError = error })
  const admin = new MongoClient(uri, { serverSelectionTimeoutMS: 400 })
  try {
    await until(async () => {
      if (mongoError) throw mongoError
      const client = new MongoClient(uri, { serverSelectionTimeoutMS: 400 })
      try {
        await client.db('admin').command({ replSetInitiate: { _id: 'dukaanvoiceTest', members: [{ _id: 0, host: host + ':' + mongoPort }] } })
        return true
      } finally { await client.close() }
    }, 'Could not initialize isolated MongoDB')
    await until(async () => (await admin.db('admin').command({ hello: 1 })).isWritablePrimary, 'No isolated primary')
    const master = admin.db('dukaanvoice_phase4_test')
    async function startApi(secure = false) {
      const server = fork(path.join(__dirname, 'business-test-server.cjs'), [], {
        execArgv: [],
        env: {
          ...process.env, DOTENV_CONFIG_PATH: path.join(directory, 'unused.env'),
          MONGODB_URI: uri, MONGODB_DB_NAME: master.databaseName, NODE_ENV: secure ? 'production' : 'test', SECURE_COOKIES: 'false', FRONTEND_URL: secure ? 'https://shop.example.test' : 'http://localhost:5173'
        },
        stdio: ['ignore', 'ignore', 'inherit', 'ipc']
      })
      children.add(server)
      const apiPort = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('API startup timed out')), 12000)
        server.once('message', value => { clearTimeout(timer); resolve(value.port) })
        server.once('exit', code => { clearTimeout(timer); reject(Error('API exited: ' + code)) })
        server.once('error', error => { clearTimeout(timer); reject(error) })
      })
      return { server, base: 'http://' + host + ':' + apiPort + '/api' }
    }
    let current = await startApi()
    let cookie = ''
    async function request(resource, body, { method = body ? 'POST' : 'GET', status = body && method === 'POST' ? 201 : 200, key = randomUUID(), session = cookie, csrf = '1', origin, expectedShop } = {}) {
      const response = await fetch(current.base + resource, {
        method, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, Cookie: session, 'X-DukaanVoice-Request': csrf, ...(origin ? { Origin: origin } : {}), ...(expectedShop ? { 'X-DukaanVoice-Shop': expectedShop } : {}) }, body: body ? JSON.stringify(body) : undefined
      })
      assert.equal(response.status, status, await response.clone().text())
      return response
    }
    const password = randomUUID()
    const owner = { email: 'owner-a@example.test', password, ownerName: 'Owner A', shopName: 'Shop A' }
    const ownerB = { email: 'owner-b@example.test', password: randomUUID(), ownerName: 'Owner B', shopName: 'Shop B' }
    const authToken = response => {
      const token = response.headers.get('set-cookie')
      assert.match(token, /HttpOnly/i)
      assert.match(token, /SameSite=Lax/i)
      return token.split(';')[0]
    }
    const register = async details => {
      const response = await request('/auth/register', details, { session: '' })
      return { ...(await response.json()), cookie: authToken(response) }
    }
    const signIn = async (email, password) => request('/auth/login', { email, password }, { session: '', status: 200 })
    const aSession = await register(owner)
    const bSession = await register(ownerB)
    cookie = aSession.cookie
    const db = scoped(master, aSession.shop.id)
    const otherDb = scoped(master, bSession.shop.id)
    await request('/data', undefined, { session: '', status: 401 })
    await request('/auth/login', { email: owner.email, password: 'wrong' }, { session: '', status: 401 })
    await request('/auth/login', { email: { unexpected: true }, password }, { session: '', status: 400 })
    const loggedIn = await signIn(owner.email, owner.password)
    assert.equal((await loggedIn.json()).shop.id, aSession.shop.id)
    await request('/inventory', { name: 'Blocked', unit: 'piece' }, { csrf: '', status: 403 })
    await request('/inventory', { name: 'Blocked', unit: 'piece' }, { origin: 'https://outside.example.test', status: 403 })
    console.log('Authentication: registration, login, invalid credentials, unauthenticated API and browser-origin checks')
    const json = async (...args) => (await request(...args)).json()
    const report = async () => (await json('/reports')).total
    const stock = async name => (await json('/inventory')).find(item => item.name === name)?.stock
    const product = (name, sku, costPrice, sellingPrice) => json('/inventory', { name, sku, category: 'Grocery', unit: 'piece', stock: 10, costPrice, sellingPrice, threshold: 2 })
    await product('Rice', 'R-1', 50, 80)
    const sale = await json('/transactions', { name: 'Rice sale', type: 'Sale', product: 'Rice', quantity: 3, amount: 240 })
    const a = await report()
    assert.deepEqual([await stock('Rice'), a.sales, a.cogs, a.grossProfit], [7, 24000, 15000, 9000])
    assert.equal(sale.transaction.cogsPaise, 15000)
    console.log('A: stock 7, revenue ₹240, COGS ₹150, gross profit ₹90')

    await product('दाल', 'D-1', 40, 100)
    const customer = await json('/customers', { name: 'परीक्षण ग्राहक', phone: '0000000000' })
    const credit = { lines: [{ product: 'दाल', quantity: 5, price: 100 }], customerId: customer._id, payment: 'Credit' }
    const creditId = randomUUID()
    const creditInvoice = await json('/invoices', credit, { key: creditId })
    assert.equal((await json('/invoices', credit, { key: creditId })).invoice._id, creditInvoice.invoice._id)
    const repaymentId = randomUUID()
    const repay = { amount: 200, method: 'UPI' }
    const repaymentPath = '/customers/' + customer._id + '/payments'
    const payments = await Promise.all([json(repaymentPath, repay, { key: repaymentId }), json(repaymentPath, repay, { key: repaymentId })])
    assert.equal(payments[0]._id, payments[1]._id)
    await request(repaymentPath, { amount: 301, method: 'Cash' }, { status: 409 })
    const b = await report()
    assert.deepEqual([b.outstanding, b.sales - a.sales, b.cashFlow - a.cashFlow], [30000, 50000, 20000])
    assert.equal((await json('/customers/' + customer._id)).ledger.length, 2)
    console.log('B: ₹500 credit sale, ₹200 repayment, ₹300 outstanding, only ₹500 added to revenue')

    const invoice = (await json('/invoices', {
      lines: [{ product: 'Rice', quantity: 2, price: 80 }, { product: 'दाल', quantity: 1, price: 100 }],
      payment: 'UPI', customerId: customer._id, discount: 10
    })).invoice
    assert.deepEqual([invoice.subtotalPaise, invoice.discountPaise, invoice.totalPaise, await stock('Rice'), await stock('दाल')], [26000, 1000, 25000, 5, 4])
    assert.equal((await db.collection('invoices').findOne({ _id: invoice._id })).totalPaise, 25000)
    const pdf = await request('/invoices/' + invoice._id + '/pdf')
    assert.equal(pdf.headers.get('content-type'), 'application/pdf')
    const pdfBuffer = Buffer.from(await pdf.arrayBuffer())
    assert.ok(pdfBuffer.subarray(0, 5).equals(Buffer.from('%PDF-')) && pdfBuffer.length > 3000)
    console.log('C: ₹260 subtotal, ₹10 discount, ₹250 total, stock 5 and 4, MongoDB invoice and ' + pdfBuffer.length + '-byte PDF')

    const before = { inventory: await json('/inventory'), report: await report(), invoices: await json('/invoices'), movements: await json('/movements'), ledger: (await json('/customers/' + customer._id)).ledger }
    await request('/invoices', { lines: [{ product: 'Rice', quantity: 1, price: 80 }, { product: 'दाल', quantity: 99, price: 100 }], payment: 'Credit', customerId: customer._id }, { status: 409 })
    const after = { inventory: await json('/inventory'), report: await report(), invoices: await json('/invoices'), movements: await json('/movements'), ledger: (await json('/customers/' + customer._id)).ledger }
    assert.deepEqual(after, before)
    console.log('D: oversell rejected with 409; no invoice, movement, ledger, stock or financial changes')

    await terminate(current.server)
    current = await startApi()
    assert.equal((await json('/invoices')).length, 2)
    assert.deepEqual(await report(), before.report)
    assert.equal(await stock('दाल'), 4)
    assert.equal((await json('/customers/' + customer._id)).customer.balancePaise, 30000)
    console.log('E: 2 invoices, दाल stock 4, and ₹300 credit survived backend restart and fresh reads')

    const kinds = ['sales', 'purchases', 'expenses', 'profit-loss', 'inventory', 'credit', 'best-selling']
    const exports = {}
    for (const kind of kinds) {
      const csv = await request('/reports/' + kind + '.csv')
      assert.match(csv.headers.get('content-type'), /text\/csv/)
      exports[kind] = await csv.text()
    }
    const sourceSales = (await db.collection('transactions').find({ type: 'Sale' }).toArray()).reduce((total, row) => total + row.amountPaise, 0)
    const csvSales = exports.sales.trim().split(/\r?\n/).slice(1).reduce((total, row) => total + Math.round(Number(row.match(/"([^"]+)"$/)[1]) * 100), 0)
    assert.equal(csvSales, sourceSales)
    assert.match(exports['profit-loss'], /"grossProfit","500.00"/)
    assert.match(exports.credit, /"300.00"/)
    assert.match(exports['best-selling'], /"दाल","6","piece"/)
    assert.match(exports.inventory, /"Rice","R-1","Grocery","5"/)
    console.log('F: all 7 CSVs returned; sales ₹990, gross profit ₹500, credit ₹300, rice stock 5 and दाल sales 6 matched records')

    const supplier = await json('/suppliers', { name: 'Test supplier' })
    await json('/transactions', { type: 'Purchase', name: 'Rice restock', product: 'Rice', quantity: 5, amount: 350, supplierId: supplier._id })
    assert.equal((await json('/suppliers/' + supplier._id)).purchases.length, 1)
    await json('/transactions', { type: 'Expense', name: 'Packaging', amount: 25 })
    assert.match(await (await request('/reports/purchases.csv')).text(), /\"Rice restock\",\"350\"/)
    assert.match(await (await request('/reports/expenses.csv')).text(), /\"Packaging\",\"25\"/)
    await assert.rejects(db.collection('customers').insertOne({ name: 'Invalid balance', balancePaise: -1 }), { code: 121 })
    assert.equal((await json('/inventory')).find(item => item.name === 'Rice').averageCostPaise, 6000)
    await request('/inventory/Rice', undefined, { method: 'DELETE', status: 409 })
    await json('/inventory/Rice', { stock: 0 }, { method: 'PUT' })
    await request('/inventory/Rice', undefined, { method: 'DELETE' })
    assert.equal(await stock('Rice'), undefined)
    assert.ok((await json('/movements')).some(row => row.product === 'Rice'))
    await json('/inventory', { name: 'Legacy stock', unit: 'piece', stock: 2, threshold: 0 })
    await json('/transactions', { name: 'Unknown cost', type: 'Sale', product: 'Legacy stock', quantity: 1, amount: 10 })
    const missing = await report()
    assert.equal(missing.unknownSales, 1)
    assert.equal(missing.grossProfit, null)
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
    assert.equal((await json('/reports?from=' + today + '&to=' + today)).total.sales, missing.sales)
    assert.equal((await json('/reports?from=2000-01-01&to=2000-01-01')).total.sales, 0)
    await json('/inventory', { name: 'Flour', unit: 'kg', stock: 2, threshold: 0, costPrice: 40 })
    await request('/invoices', { lines: [{ product: 'Flour', quantity: 1, unit: 'litre', price: 60 }], payment: 'Cash' }, { status: 400 })
    const byWeight = (await json('/invoices', { lines: [{ product: 'Flour', quantity: 500, unit: 'g', price: 0.12 }], payment: 'Cash' })).invoice
    assert.deepEqual([await stock('Flour'), byWeight.totalPaise, byWeight.cogsPaise], [1.5, 6000, 2000])
    console.log('Units: 500 g sold from 2 kg → 1.5 kg stock, ₹60 sales and ₹20 COGS; incompatible unit rejected')
    console.log('Additional: weighted cost ₹60, supplier history, archive rules, missing costs, and Indian date filters')
    const { turn, needs } = await import('../frontend/src/assistant/engine.js')
    const { review, confirmation, readBusiness } = await import('../frontend/src/assistant/business.js')
    const catalogFor = async () => ({
      inventory: await json('/inventory'), customers: await json('/customers'), suppliers: await json('/suppliers')
    })
    const api = {
      get: async resource => ({ data: await json(resource) }),
      post: async (resource, payload, options) => ({ data: await json(resource, payload, { key: options.headers['Idempotency-Key'] }) })
    }
    const collections = ['inventory', 'transactions', 'invoices', 'customers', 'suppliers', 'khata', 'supplierLedger', 'movements', 'operations', 'counters', 'audit']
    const snapshot = async () => Promise.all(collections.map(collection => db.collection(collection).find().sort({ _id: 1 }).toArray()))
    let catalog = await catalogFor()
    const preReads = await snapshot()
    for (const input of ['Show low stock', 'Show today’s sales', 'Show business insights', 'Show cash flow', 'Show weekly profit',
      'Show invoice history for परीक्षण ग्राहक', 'Show outstanding customer credit', 'Show supplier purchases for Test supplier']) {
      const command = turn(input, null, catalog)
      assert.equal(command.status, 'query', input)
      const answer = await readBusiness(api, command.query, false)
      assert.ok(answer.title && Array.isArray(answer.rows))
    }
    assert.deepEqual(await snapshot(), preReads)
    let draft = turn('Sell 1 kg Flour at sixty rupees', null, catalog).draft
    assert.equal(needs(draft, catalog).field, 'payment')
    draft = turn('Credit', draft, catalog).draft
    assert.equal(needs(draft, catalog).field, 'customer')
    draft = turn('परीक्षण ग्राहक', draft, catalog).draft
    assert.equal(turn('confirm', draft, catalog).status, 'use-confirm')
    assert.deepEqual(await snapshot(), preReads)
    const writer = confirmation(api, randomUUID)
    const salePlan = review(draft, catalog)
    const commit = writer.submit(salePlan)
    assert.equal(writer.submit(salePlan), commit)
    const voiceSale = await commit
    assert.equal(voiceSale.invoice.totalPaise, 6000)
    assert.equal((await writer.submit(salePlan)).invoice._id, voiceSale.invoice._id)
    assert.equal(await stock('Flour'), .5)
    assert.equal((await json('/customers/' + customer._id)).customer.balancePaise, 36000)
    assert.equal(await db.collection('invoices').countDocuments({ _id: voiceSale.invoice._id }), 1)
    const stale = review(turn('Sell 1 kg Flour for sixty rupees cash', null, catalog).draft, catalog)
    assert.ok(stale)
    const beforeStale = await snapshot()
    await request(stale.path, stale.body, { status: 409 })
    assert.deepEqual(await snapshot(), beforeStale)
    catalog = await catalogFor()
    assert.equal(needs(turn('Sell 1 kg Flour cash', null, catalog).draft, catalog).field, 'quantity')
    writer.reset()
    const repayment = turn('Repayment 30 rupees cash from परीक्षण ग्राहक', null, catalog).draft
    const saleBalance = (await report()).sales
    await writer.submit(review(repayment, catalog))
    assert.equal((await json('/customers/' + customer._id)).customer.balancePaise, 33000)
    assert.equal((await report()).sales, saleBalance)
    console.log('Assistant: 8 read-only queries left MongoDB unchanged; confirmed ₹60 credit sale deducted 1 kg once; stale oversell rolled back; ₹30 repayment left ₹330 without adding revenue')

    const employeeA = { name: 'Billing A', email: 'employee-a@example.test', password: randomUUID(), permissions: ['billing'] }
    const employeeB = { name: 'Stock B', email: 'employee-b@example.test', password: randomUUID(), permissions: ['inventory'] }
    const aEmployee = await json('/employees', employeeA)
    const bEmployee = await json('/employees', employeeB, { session: bSession.cookie })
    const aTemp = authToken(await signIn(employeeA.email, employeeA.password))
    const bTemp = authToken(await signIn(employeeB.email, employeeB.password))
    await request('/inventory', undefined, { session: aTemp, status: 403 })
    const aNewPassword = randomUUID()
    const bNewPassword = randomUUID()
    const aWork = authToken(await request('/auth/password', { currentPassword: employeeA.password, password: aNewPassword }, { session: aTemp, status: 200 }))
    const bWork = authToken(await request('/auth/password', { currentPassword: employeeB.password, password: bNewPassword }, { session: bTemp, status: 200 }))
    await request('/auth/session', undefined, { session: aTemp, status: 401 })
    await request('/auth/login', { email: employeeA.email, password: employeeA.password }, { session: '', status: 401 })

    await json('/inventory', { name: 'Rice', sku: 'R-1', unit: 'piece', stock: 8, sellingPrice: 40, costPrice: 25 }, { session: bWork })
    await request('/inventory', { name: 'Stale browser tab', unit: 'piece', stock: 1 }, {
      session: bSession.cookie, expectedShop: aSession.shop.id, status: 409
    })
    assert.equal(await otherDb.collection('inventory').countDocuments({ name: 'Stale browser tab' }), 0)
    const privateB = await json('/customers', { name: 'Only Shop B' }, { session: bSession.cookie })
    const bBill = await json('/invoices', { lines: [{ product: 'Rice', quantity: 1, price: 40 }], payment: 'Cash' }, { session: bSession.cookie })
    assert.equal((await otherDb.collection('inventory').findOne({ name: 'Rice' })).stock, 7)
    assert.equal((await db.collection('inventory').findOne({ name: 'Rice' })).stock, 0)
    assert.ok(!(await json('/customers')).some(record => record._id === privateB._id))
    await request('/customers/' + privateB._id, undefined, { status: 404 })
    await request('/customers/' + privateB._id, { name: 'Forbidden update' }, { method: 'PUT', status: 404 })
    await request('/invoices/' + bBill.invoice._id + '/pdf', undefined, { status: 404 })
    await request('/invoices/' + invoice._id + '/pdf', undefined, { session: bSession.cookie, status: 404 })
    await request('/employees/' + bEmployee.id, { permissions: [], disabled: true }, { method: 'PUT', status: 404 })
    await request('/reports', undefined, { session: aWork, status: 403 })
    await request('/backup', undefined, { session: bWork, status: 403 })
    await request('/shop', { name: 'Forbidden' }, { method: 'PUT', session: aWork, status: 403 })
    await request('/inventory', { name: 'Forbidden', unit: 'piece' }, { session: aWork, status: 403 })
    await request('/invoices', { lines: [{ product: 'Rice', quantity: 1, price: 40 }], payment: 'Cash' }, { session: bWork, status: 403 })
    await request('/transactions', { type: 'Expense', name: 'Forbidden', amount: 10 }, { session: aWork, status: 403 })
    const otherApi = { get: async resource => ({ data: await json(resource, undefined, { session: bSession.cookie }) }) }
    const voiceB = await readBusiness(otherApi, { kind: 'stock', products: [] }, false)
    assert.deepEqual(voiceB.rows, [['Rice', '7 piece']])
    assert.equal((await json('/reports', undefined, { session: bSession.cookie })).total.sales, 4000)
    const dashboardB = await json('/data', undefined, { session: bSession.cookie })
    assert.deepEqual([dashboardB.totals.sales, dashboardB.totals.count], [40, 1])
    assert.deepEqual(dashboardB.analytics.map(row => [row.type, row.amount]), [['Sale', 40]])
    await json('/employees/' + aEmployee.id, { permissions: ['billing'], disabled: true }, { method: 'PUT' })
    await request('/auth/session', undefined, { session: aWork, status: 401 })
    await request('/auth/login', { email: employeeA.email, password: aNewPassword }, { session: '', status: 401 })
    const employeeLogin = authToken(await signIn(employeeB.email, bNewPassword))
    await request('/auth/logout', {}, { session: employeeLogin, status: 200 })
    await request('/auth/session', undefined, { session: employeeLogin, status: 401 })
    console.log('Authorization: 2 shops, 2 employees, cross-shop reads and writes denied, role enforcement, voice isolation, password rotation, disable and logout')

    const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7L0AAAAASUVORK5CYII='
    const updatedShop = await json('/shop', { ...aSession.shop, name: 'Shop A Retail', logo, invoicePrefix: 'SA', invoiceStart: 100, taxRates: [500, 1800] }, { method: 'PUT' })
    assert.equal(updatedShop.invoicePrefix, 'SA')
    const beforeTax = await report()
    const taxed = { payment: 'Cash', taxRate: 1800, discount: 10, lines: [{ product: 'दाल', quantity: 1, price: 100 }] }
    await request('/invoices', { ...taxed, taxRate: 1234 }, { status: 400 })
    const taxKey = randomUUID()
    const charged = (await json('/invoices', taxed, { key: taxKey })).invoice
    assert.deepEqual([charged.number, charged.taxablePaise, charged.taxPaise, charged.totalPaise, charged.seller.name], ['SA-000100', 9000, 1620, 10620, 'Shop A Retail'])
    assert.equal((await json('/invoices', taxed, { key: taxKey })).invoice._id, charged._id)
    assert.equal(charged.seller.logo, logo)
    const brandedPdf = await request('/invoices/' + charged._id + '/pdf')
    assert.equal(brandedPdf.headers.get('content-type'), 'application/pdf')
    assert.ok((await brandedPdf.arrayBuffer()).byteLength > 3000)
    const afterTax = await report()
    assert.deepEqual([afterTax.sales - beforeTax.sales, afterTax.cashFlow - beforeTax.cashFlow, afterTax.taxBilled - beforeTax.taxBilled], [9000, 10620, 1620])
    const stockBefore = await stock('दाल')
    await json('/transactions', { type: 'Purchase', payment: 'Credit', name: 'Supplier credit', product: 'दाल', quantity: 5, amount: 250, supplierId: supplier._id })
    const onCredit = await report()
    assert.deepEqual([await stock('दाल'), onCredit.purchases - afterTax.purchases, onCredit.cashFlow, onCredit.supplierOutstanding], [stockBefore + 5, 25000, afterTax.cashFlow, 25000])
    const replayedTax = await json('/invoices', taxed, { key: taxKey })
    assert.equal(replayedTax.invoice._id, charged._id)
    assert.equal(replayedTax.inventory.find(item => item.name === 'दाल').stock, stockBefore + 5)
    const stored = await db.collection('operations').findOne({ _id: aSession.user.id + ':' + taxKey })
    assert.equal(stored.result.inventory, true)
    const supplierKey = randomUUID()
    const paid = await json('/suppliers/' + supplier._id + '/payments', { amount: 70, method: 'UPI' }, { key: supplierKey })
    assert.equal((await json('/suppliers/' + supplier._id + '/payments', { amount: 70, method: 'UPI' }, { key: supplierKey }))._id, paid._id)
    await request('/suppliers/' + supplier._id + '/payments', { amount: 181, method: 'Cash' }, { status: 409 })
    const supplierReport = await report()
    assert.deepEqual([supplierReport.supplierOutstanding, supplierReport.cashFlow - onCredit.cashFlow], [18000, -7000])
    assert.equal((await json('/suppliers/' + supplier._id)).ledger.length, 2)
    console.log('GST and supplier credit: ₹90 taxable + ₹16.20 GST, ₹106.20 cash, supplier ₹250 credit less ₹70 payment = ₹180 payable')

    const backup = await request('/backup')
    assert.match(backup.headers.get('content-disposition'), /attachment/)
    const exported = await backup.text()
    assert.ok(!exported.includes('passwordHash') && !exported.includes(ownerB.email) && !exported.includes(privateB.name))
    const recoveryOwner = { email: 'recovery@example.test', password: randomUUID(), ownerName: 'Recovery owner', shopName: 'Recovery test' }
    const recovery = await register(recoveryOwner)
    const backupFile = path.join(directory, 'backup.ndjson')
    await fs.writeFile(backupFile, exported)
    const options = { file: backupFile, database: master.databaseName, shop: recovery.shop.id, owner: recoveryOwner.email }
    const partial = path.join(directory, 'incomplete-backup.ndjson')
    await fs.writeFile(partial, exported.trimEnd().split('\n').slice(0, -1).join('\n') + '\n')
    await assert.rejects(migrate(admin, { ...options, file: partial, apply: true }), /incomplete/)
    const preview = await migrate(admin, options)
    assert.equal(preview.mode, 'dry-run')
    assert.ok((await json('/inventory', undefined, { session: recovery.cookie })).length === 0)
    await migrate(admin, { ...options, apply: true })
    assert.deepEqual(await json('/inventory', undefined, { session: recovery.cookie }), await json('/inventory'))
    assert.equal((await json('/reports', undefined, { session: recovery.cookie })).total.supplierOutstanding, 18000)
    await assert.rejects(migrate(admin, { ...options, apply: true }), /empty|already/)
    await assert.rejects(migrate(admin, { ...options, owner: ownerB.email, apply: true }), /does not match/)
    const legacyOwner = { email: 'legacy@example.test', password: randomUUID(), ownerName: 'Legacy owner', shopName: 'Legacy target' }
    const legacyShop = await register(legacyOwner)
    const legacy = admin.db('legacy_fixture')
    await legacy.collection('inventory').insertOne({ name: 'Legacy flour', stock: 5, unit: 'kg', threshold: 1 })
    await migrate(admin, { legacy: legacy.databaseName, database: master.databaseName, shop: legacyShop.shop.id, owner: legacyOwner.email, apply: true })
    assert.equal((await json('/inventory', undefined, { session: legacyShop.cookie }))[0].stock, 5)
    assert.equal(await legacy.collection('inventory').countDocuments(), 1)
    assert.ok((await json('/audit')).some(row => row.action === 'backup.exported'))

    const expired = authToken(await signIn(ownerB.email, ownerB.password))
    const tokenHash = createHash('sha256').update(expired.split('=')[1]).digest('hex')
    await master.collection('sessions').updateOne({ _id: tokenHash }, { $set: { endsAt: new Date(0) } })
    await request('/auth/session', undefined, { session: expired, status: 401 })
    await request('/transactions?limit=1')
    const limited = await request('/transactions?limit=1')
    assert.equal(limited.headers.get('x-next-offset'), '1')
    assert.equal((await limited.json()).length, 1)
    for (let attempt = 0; attempt < 8; attempt++) {
      await request('/auth/login', { email: 'limit@example.test', password: 'wrong' }, { session: '', status: 401 })
    }
    await request('/auth/login', { email: 'limit@example.test', password: 'wrong' }, { session: '', status: 429 })
    await request('/inventory', { name: 'Oversized', unit: 'piece', padding: 'x'.repeat(250000) }, { status: 413 })
    const deniedOrigin = await request('/inventory', undefined, { origin: 'https://outside.example.test' })
    assert.equal(deniedOrigin.headers.get('access-control-allow-origin'), null)
    await terminate(mongo)
    await request('/health', undefined, { status: 503 })
    const resumedMongo = startMongo()
    children.add(resumedMongo)
    await until(async () => (await admin.db('admin').command({ hello: 1 })).isWritablePrimary, 'Replica set restart failed')
    assert.equal((await json('/reports')).total.supplierOutstanding, 18000)
    current = await startApi(true)
    const productionLogin = await signIn(ownerB.email, ownerB.password)
    assert.match(productionLogin.headers.get('set-cookie'), /^__Host-dv_session=/)
    assert.match(productionLogin.headers.get('set-cookie'), /; Secure/)
    console.log('Reliability: scoped backup/restore, source-preserving legacy import, audit, expiry, pagination, rate limit, request size, database recovery and production cookie flags')
  } finally {
    await admin.close()
    await Promise.all([...children].filter(child => child.pid).map(terminate))
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
