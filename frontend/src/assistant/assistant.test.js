import assert from 'node:assert/strict'
import test from 'node:test'
import { turn, needs } from './engine.js'
import { dateRange, inStockUnit, readNumber, tokenize } from './language.js'
import { confirmation, readBusiness, review } from './business.js'
import { createRecognition, speak } from './speech.js'

const now = new Date('2026-12-08T12:00:00Z')
const catalog = {
  inventory: [
    { name: 'चावल', sku: 'RICE-01', stock: 10, unit: 'kg', sellingPricePaise: 7000 },
    { name: 'चीनी', sku: 'SUGAR-01', stock: 7, unit: 'kg', sellingPricePaise: 5000 },
    { name: 'दूध', stock: 5, unit: 'litre', sellingPricePaise: 6000 },
    { name: 'Masala tea', stock: 2, unit: 'packet', sellingPricePaise: 7000 },
    { name: 'Green tea', stock: 2, unit: 'packet', sellingPricePaise: 8000 },
    { name: 'Bath soap', stock: 10, unit: 'piece', sellingPricePaise: 4000 },
    { name: 'Fresh flour', stock: 10, unit: 'kg', sellingPricePaise: null }
  ],
  customers: [
    { _id: 'r1', name: 'Rahul Verma', balancePaise: 50000 },
    { _id: 'r2', name: 'Rahul Sharma', balancePaise: 0 },
    { _id: 'a1', name: 'Anjali Mehta', balancePaise: 35000 }
  ],
  suppliers: [{ _id: 's1', name: 'Meera Wholesale' }, { _id: 's2', name: 'Metro Wholesale' }]
}
const parse = (command, current = null) => turn(command, current, catalog, now)
const cases = [
  ['Sell two kilos of rice', ['draft', 'sale', 'payment']],
  ['Sell two kilos of rice for ₹140 in cash', ['draft', 'sale']],
  ['Sold 3 kg chawal for 210 rupees via UPI', ['draft', 'sale']],
  ['दो किलो चावल १४० रुपये नकद बेचा', ['draft', 'sale']],
  ['चावल दो किलो 140 रुपए कैश बेचा', ['draft', 'sale']],
  ['Dedh kilo chawal becha cash', ['draft', 'sale']],
  ['Sell half a kilo of sugar in cash', ['draft', 'sale']],
  ['Sell one and a half kilos of rice UPI', ['draft', 'sale']],
  ['साढ़े दो किलो चीनी नकद बेची बिक्री', ['draft', 'sale']],
  ['Sell two point five kilos of rice cash', ['draft', 'sale']],
  ['Sell 500 grams rice at 0.10 rupees cash', ['draft', 'sale']],
  ['Sell 750 ml milk for 45 rupees via UPI', ['draft', 'sale']],
  ['Sell 2 pieces Bath soap cash', ['draft', 'sale']],
  ['Sell one box bath soap cash', ['draft', 'sale', 'quantity']],
  ['Sell 12 kg chawal cash', ['draft', 'sale', 'quantity']],
  ['Sell two packets of tea cash', ['draft', 'sale', 'product']],
  ['Sell 2 kg mystery grain cash', ['draft', 'sale', 'product']],
  ['Sell 2 kg Fresh flour in cash', ['draft', 'sale', 'linePrice']],
  ['Sell rice in cash', ['draft', 'sale', 'quantity']],
  ['Create invoice for 2 kg rice and one kg sugar cash', ['draft', 'sale']],
  ['Make invoice 1 kg chawal aur 2 litre doodh UPI', ['draft', 'sale']],
  ['बिल बनाओ दो किलो चावल और एक किलो चीनी नकद', ['draft', 'sale']],
  ['Invoice 2 kilos rice for ₹140 and 1 kg sugar for ₹50 cash', ['draft', 'sale']],
  ['Sell 1 kg rice on credit', ['draft', 'sale', 'customer']],
  ['Credit sale 2 kg chawal Rahul Verma', ['draft', 'sale']],
  ['दो किलो चावल राहुल वर्मा को उधार बेचा', ['draft', 'sale']],
  ['Sell 2 kg rice on credit to Rahul', ['draft', 'sale', 'customer']],
  ['खरीदा २ किलो चीनी १०० रुपये', ['draft', 'purchase']],
  ['Buy sugar 2 kilos for one hundred rupees', ['draft', 'purchase']],
  ['Buy 2 kg rice at fifty rupees each from Meera Wholesale', ['draft', 'purchase']],
  ['Bought five kg rice from supplier for ₹250', ['draft', 'purchase', 'supplier']],
  ['5 kilo chawal kharida Meera Wholesale se do sau rupaye', ['draft', 'purchase']],
  ['Buy 2 kg rice', ['draft', 'purchase', 'lineTotal']],
  ['Buy 2 kg rice and 3 kg sugar', ['single-purchase']],
  ['Buy 2 kg rice for ₹100 on credit', ['draft', 'purchase', 'supplier']],
  ['Paid one thousand two hundred rupees rent', ['draft', 'expense']],
  ['Expense electricity twelve hundred rupees', ['draft', 'expense']],
  ['बिजली बिल डेढ़ सौ रुपये भरा', ['draft', 'expense']],
  ['पचास रुपये बिजली बिल भरा', ['draft', 'expense']],
  ['Aaj kiraya kharcha do sau pachaas rupaye', ['draft', 'expense']],
  ['Record expense 200 rupees', ['draft', 'expense', 'description']],
  ['Expense for water filters', ['draft', 'expense', 'amount']],
  ['Record repayment ₹200 from Rahul Verma by UPI', ['draft', 'repayment']],
  ['Anjali Mehta chukaya do sau rupaye cash', ['draft', 'repayment']],
  ['राहुल वर्मा ने दो सौ रुपये नकद चुकाए', ['draft', 'repayment']],
  ['Received from Anjali Mehta ₹100', ['draft', 'repayment', 'payment']],
  ['Repayment ₹200 cash from Rahul', ['draft', 'repayment', 'customer']],
  ['Repayment ₹600 cash from Rahul Verma', ['draft', 'repayment', 'amount']],
  ['Show today’s sales', ['query', 'sales', '2026-12-08']],
  ['Aaj ki sales dikhao', ['query', 'sales', '2026-12-08']],
  ['आज की बिक्री बताओ', ['query', 'sales', '2026-12-08']],
  ['How much revenue last week?', ['query', 'sales', '2026-11-30']],
  ['Show what I sold yesterday', ['query', 'sales', '2026-12-07']],
  ['इस हफ्ते का मुनाफा बताओ', ['query', 'profit', '2026-12-07']],
  ['Pichle mahine ka munafa', ['query', 'profit', '2026-11-01']],
  ['Show monthly profit', ['query', 'profit', '2026-12-01']],
  ['Show sales 2026-11-01 to 2026-11-30', ['query', 'sales', '2026-11-01']],
  ['Show profit 2026-02-31', ['query-question', 'range']],
  ['Show sales last 5 days', ['query-question', 'range']],
  ['Show cash flow this month', ['query', 'cash', '2026-12-01']],
  ['इस महीने के खर्चे बताओ', ['query', 'expenses', '2026-12-01']],
  ['Expense kitna is hafte', ['query', 'expenses', '2026-12-07']],
  ['Show low stock', ['query', 'low']],
  ['कम स्टॉक दिखाओ', ['query', 'low']],
  ['Stock kam batao', ['query', 'low']],
  ['How much rice remains in stock?', ['query', 'stock']],
  ['चावल कितना बचा है', ['query', 'stock']],
  ['Doodh kitna hai', ['query', 'stock']],
  ['Show stock of mystery', ['query-question', 'stockProduct']],
  ['Show stock of tea', ['query-question', 'stockProduct']],
  ['Show yesterday’s stock', ['snapshot-only', 'stock']],
  ['Show all outstanding credit', ['query', 'credit']],
  ['राहुल वर्मा का बकाया बताओ', ['query', 'credit']],
  ['Rahul ka khata batao', ['query-question', 'customer']],
  ['Show invoice history for Anjali', ['query', 'invoices']],
  ['पुराने बिल दिखाओ', ['query', 'invoices']],
  ['Recent transactions today', ['query', 'transactions', '2026-12-08']],
  ['Show purchase history', ['query', 'purchases']],
  ['Purchase history for supplier Meera this week', ['query', 'supplier', '2026-12-07']],
  ['सप्लायर की खरीद दिखाओ', ['query-question', 'supplier']],
  ['Show best-selling products', ['query', 'best']],
  ['सबसे ज्यादा बिका सामान', ['query', 'best']],
  ['Show business insights', ['query', 'insights']],
  ['दुकान के सुझाव बताओ', ['query', 'insights']],
  ['Send a WhatsApp message', ['unsupported']],
  ['Change the weather', ['unsupported']],
  ['Cancel', ['cancel']],
  ['sell -3 kg rice cash', ['negative']],
  ['expense minus twenty rupees', ['negative']],
  ['Sell 1 kg rice and apples cash', ['draft', 'sale', 'product']],
  ['Sell 1 kg rice or sugar cash', ['alternatives']],
  ['Sell 1 kg rice for ₹100 or ₹120 cash', ['alternatives']],
  ['Sell 2 kg rice cash or UPI', ['draft', 'sale', 'payment']],
  ['Expense water bill -₹250', ['negative']],
  ['Expense water bill ₹10.001', ['draft', 'expense', 'amount']],
  ['Sell 1 kg rice cash to an unknown shopper', ['draft', 'sale', 'customer']]
]
for (const [command, expected] of cases) {
  test('command: ' + command, () => {
    const result = parse(command)
    const actual = [result.status]
    if (result.status === 'draft') actual.push(result.draft.kind, needs(result.draft, catalog)?.field)
    if (result.status === 'query' || result.status === 'snapshot-only') actual.push(result.query.kind, result.query.range?.from)
    if (result.status === 'query-question') actual.push(result.question.field)
    assert.deepEqual(actual.filter(Boolean), expected)
  })
}

test('number forms and currency preserve values and units', () => {
  for (const [input, expected] of [
    ['one thousand two hundred and fifty', 1250], ['दो हजार तीन सौ पचास', 2350],
    ['बारह सौ', 1200], ['डेढ़ सौ', 150], ['सवा सौ', 125], ['साढ़े दो', 2.5], ['two point five', 2.5],
    ['१२,५००.५०', 12500.5], ['one and a half', 1.5], ['डेढ़', 1.5]
  ]) assert.equal(readNumber(tokenize(input), 0).value, expected)
  assert.equal(inStockUnit(500, 'g', 'kg'), 0.5)
  assert.equal(inStockUnit(500, 'ml', 'litre'), 0.5)
  assert.equal(inStockUnit(500, 'g', 'litre'), null)
  assert.deepEqual(dateRange('monthly', new Date('2026-11-30T19:00:00Z')), { from: '2026-12-01', to: '2026-12-01' })
})

test('conversation asks for payment, disambiguates customer and allows edits', () => {
  let draft = parse('Sell two kilos of rice').draft
  assert.equal(draft.lines[0].quantity, 2)
  draft = parse('Credit', draft).draft
  assert.equal(needs(draft, catalog).field, 'customer')
  draft = parse('Rahul', draft).draft
  assert.deepEqual(draft.customerChoices, ['r1', 'r2'])
  draft = parse('राहुल वर्मा', draft).draft
  assert.equal(draft.customerId, 'r1')
  draft = parse('Make it three kilos', draft).draft
  assert.equal(draft.lines[0].quantity, 3)
  draft = parse('Actually UPI', draft).draft
  assert.equal(draft.payment, 'UPI')
  assert.deepEqual(review(draft, catalog).body, { customerId: 'r1', discount: 0, lines: [{ product: 'चावल', price: 70, quantity: 3, unit: 'kg' }], payment: 'UPI' })
  assert.equal(parse('Confirm', draft).status, 'use-confirm')
  assert.equal(parse('रद्द करो', draft).status, 'cancel')
})

test('quantity, amounts and currency do not silently change invoice totals', () => {
  const purchase = parse('Buy two kg rice at fifty rupees each from Meera Wholesale').draft
  assert.equal(review(purchase, catalog).body.amount, 100)
  const invoice = parse('Invoice 2 kilos rice for ₹140 and 1 kg sugar for ₹50 cash').draft
  assert.equal(invoice.lines.length, 2)
  assert.equal(review(invoice, catalog).value, 19000)
  const mismatch = parse('Invoice 1 kg rice and 1 kg sugar total ₹500 cash').draft
  assert.equal(review(mismatch, catalog).expected, 500)
  const exact = parse('Sell three kilos of rice for ₹100 cash').draft
  assert.equal(review(exact, catalog).value, 10000)
  assert.equal(review(exact, catalog).rounding, 2)
  const weighted = parse('Sell 750 grams rice for ₹45 cash').draft
  assert.equal(review(weighted, catalog).value, 4500)
  const discount = parse('Invoice 1 kg rice and 1 kg sugar cash discount ₹20').draft
  assert.equal(review(discount, catalog).value, 10000)
  const unassigned = parse('Invoice 1 kg rice and 2 kg unavailable product cash').draft
  assert.equal(needs(unassigned, catalog).field, 'product')
})

test('phased-in supplier credit and GST reuse the invoice and purchase APIs', () => {
  const supplier = parse('Buy 2 kg rice for ₹100 from Meera Wholesale on credit').draft
  assert.equal(review(supplier, catalog).body.payment, 'Credit')
  const taxable = parse('Sell 1 kg rice cash with GST').draft
  assert.equal(needs(taxable, catalog).field, 'tax')
  const plan = review({ ...taxable, taxRate: 1800 }, catalog)
  assert.deepEqual([plan.body.taxRate, plan.tax, plan.value], [1800, 1260, 8260])
})

test('query clarification keeps intent and resolves range or product', () => {
  const query = parse('Show stock of tea')
  assert.equal(parse('Green tea', query.pending).query.products[0], 'Green tea')
  const period = parse('Show profit last 5 days')
  assert.equal(parse('this month', period.pending).query.range.from, '2026-12-01')
  const customer = parse('Show Rahul balance')
  assert.equal(parse('Rahul Sharma', customer.pending).query.customerId, 'r2')
})

test('confirmation duplicates share a promise and retries preserve the idempotency key', async () => {
  let calls = 0
  const keys = []
  const writer = confirmation({ post: async (path, body, config) => {
    keys.push(config.headers['Idempotency-Key'])
    if (++calls === 1) throw new Error('lost response')
    return { data: { invoice: { number: 'DV-01' } } }
  } }, () => 'stable-key')
  const plan = review(parse('Sell 1 kg rice cash').draft, catalog)
  const first = writer.submit(plan)
  assert.equal(writer.submit(plan), first)
  await assert.rejects(first)
  writer.reset()
  await assert.rejects(writer.submit({ ...plan, body: { ...plan.body, discount: 10 } }), /original transaction/)
  const saved = await writer.submit(plan)
  assert.equal(saved.invoice.number, 'DV-01')
  assert.deepEqual(await writer.submit(plan), saved)
  assert.deepEqual(keys, ['stable-key', 'stable-key'])
})

test('queries use GET and preserve unavailable costs in both response languages', async () => {
  const calls = []
  const api = { get: async url => {
    calls.push(url)
    return { data: { total: { cogs: 1000, grossProfit: null, netProfit: null, unknownSales: 1 } } }
  } }
  const answer = await readBusiness(api, parse('Show monthly profit').query, true)
  assert.equal(answer.rows[1][1], 'उपलब्ध नहीं')
  assert.deepEqual(calls, ['/reports?from=2026-12-01&to=2026-12-08'])
})

test('speech is opt-in, permission errors are explicit, and typed commands still parse', () => {
  let starts = 0
  const replies = []
  class Stub {
    start() { starts++; this.onerror({ error: 'not-allowed' }) }
  }
  const session = createRecognition({ SpeechRecognition: Stub }, 'en-IN', { error: code => replies.push(code) })
  assert.equal(starts, 0)
  assert.equal(session.lang, 'en-IN')
  assert.equal(session.continuous, false)
  session.start()
  assert.deepEqual(replies, ['not-allowed'])
  assert.equal(createRecognition({}, 'hi-IN', { error: code => replies.push(code) }), null)
  assert.deepEqual(replies, ['not-allowed', 'unsupported'])
  assert.equal(parse('आज की बिक्री बताओ').query.kind, 'sales')
  assert.equal(speak({}, 'text', 'hi-IN'), false)
})
