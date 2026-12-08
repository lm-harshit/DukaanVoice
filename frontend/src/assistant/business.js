import { inStockUnit, indianDay, shiftDay } from './language.js'
import { needs } from './engine.js'
import { money } from '../shop.js'

const toPaise = value => Math.round(value * 100)
const display = value => money(value / 100)
const isoDay = value => value && !Number.isNaN(Date.parse(value)) ? indianDay(new Date(value)) : ''
const dated = (row, range) => {
  if (!range.from) return true
  const key = isoDay(row.time)
  return key && key >= range.from && key <= range.to
}
const rangePath = range => range.from ? '?' + new URLSearchParams({ from: range.from, to: range.to }) : ''

export function review(draft, catalog) {
  if (!draft || needs(draft, catalog)) return null
  if (draft.kind === 'sale') {
    let rounding = 0
    const lines = draft.lines.map(line => {
      const item = catalog.inventory.find(product => product.name === line.product)
      const quantity = inStockUnit(line.quantity, line.spokenUnit, item.unit)
      // Bill in the spoken unit if it is directly supported by the API. Otherwise use the stock unit.
      const apiUnit = ['kg', 'g', 'litre', 'ml'].includes(line.spokenUnit) &&
        ['kg', 'g', 'litre', 'liter', 'l', 'ml'].includes(item.unit.toLowerCase()) ? line.spokenUnit : item.unit
      const units = apiUnit === item.unit ? quantity : line.quantity
      const requested = toPaise(line.total)
      let rate = line.price != null ? toPaise(line.price * line.quantity / units) : Math.round(item.sellingPricePaise * quantity / units)
      if (line.total != null) {
        rate = Math.max(1, Math.ceil((requested - .4999999) / units))
        rounding += Math.round(rate * units) - requested
      } else if (line.price == null && rate < 1 && item.sellingPricePaise > 0 && apiUnit !== item.unit) {
        return { product: item.name, unit: item.unit, quantity, price: item.sellingPricePaise / 100 }
      }
      return { product: item.name, unit: apiUnit, quantity: units, price: rate / 100 }
    })
    const discount = toPaise(draft.discount || 0) + rounding
    const subtotal = lines.reduce((sum, line) => sum + Math.round(line.quantity * toPaise(line.price)), 0)
    if (!lines.length || lines.some(line => !(line.price > 0) || Math.round(line.quantity * toPaise(line.price)) < 1) || !Number.isSafeInteger(subtotal) || !Number.isSafeInteger(discount) || discount < 0 || subtotal <= discount) return { invalid: true }
    const tax = Number((BigInt(subtotal - discount) * BigInt(draft.taxRate ?? 0) + 5000n) / 10000n)
    if (draft.expectedTotal != null && toPaise(draft.expectedTotal) !== subtotal - discount + tax) return { invalid: true, expected: draft.expectedTotal }
    return {
      path: '/invoices', value: subtotal - discount + tax, tax, rounding, subtotal,
      body: { lines, discount: discount / 100, payment: draft.payment, customerId: draft.customerId || null, ...(draft.taxRate ? { taxRate: draft.taxRate } : {}) }
    }
  }
  if (draft.kind === 'purchase') {
    const line = draft.lines[0]
    const item = catalog.inventory.find(product => product.name === line.product)
    return {
      path: '/transactions', value: toPaise(line.total),
      body: { name: item.name + ' · ' + line.quantity + ' ' + (line.spokenUnit || item.unit), type: 'Purchase', product: item.name,
        quantity: inStockUnit(line.quantity, line.spokenUnit, item.unit), amount: line.total, payment: draft.payment || 'Cash', supplierId: draft.supplierId || undefined }
    }
  }
  if (draft.kind === 'repayment') return {
    path: '/customers/' + encodeURIComponent(draft.customerId) + '/payments', value: toPaise(draft.amount),
    body: { amount: draft.amount, method: draft.payment }
  }
  return { path: '/transactions', value: toPaise(draft.amount), body: { name: draft.description, amount: draft.amount, type: 'Expense' } }
}

const titles = {
  stock: ['Current inventory', 'मौजूदा स्टॉक'], low: ['Low stock', 'कम स्टॉक'],
  credit: ['Outstanding credit', 'उधार बकाया'], invoices: ['Invoice history', 'बिलों का इतिहास'],
  supplier: ['Supplier purchases', 'सप्लायर की खरीद'], sales: ['Sales revenue', 'बिक्री'],
  profit: ['Profit', 'मुनाफा'], cash: ['Cash flow', 'नकदी प्रवाह'], best: ['Best-selling products', 'सबसे ज्यादा बिकने वाला सामान'],
  expenses: ['Operating expenses', 'दुकान का खर्च'], purchases: ['Purchases', 'खरीद'], transactions: ['Transactions', 'लेनदेन'],
  insights: ['Business insights', 'दुकान के सुझाव']
}

export async function readBusiness(api, query, hi, signal, now = new Date()) {
  const get = async path => (await api.get(path, { signal })).data
  const label = (en, hindi) => hi ? hindi : en
  const format = (kind, rows, note = '') => ({
    title: titles[kind][hi ? 1 : 0], rows, note,
    period: query.range?.from && query.range.from + ' – ' + query.range.to
  })
  const range = query.range ?? {}
  if (['stock', 'low'].includes(query.kind)) {
    const inventory = await get('/inventory')
    const rows = inventory.filter(item => query.kind !== 'low' || item.stock <= item.threshold)
      .filter(item => !query.products?.length || query.products.includes(item.name))
      .map(item => [item.name, item.stock + ' ' + item.unit + (item.stock === 0 ? label(' · Out of stock', ' · स्टॉक खत्म') : '')])
    return format(query.kind, rows)
  }
  if (query.kind === 'credit') {
    const customers = query.customerId ? [(await get('/customers/' + encodeURIComponent(query.customerId))).customer] : await get('/customers')
    const total = customers.reduce((sum, item) => sum + item.balancePaise, 0)
    return format('credit', [[label('Total outstanding', 'कुल बकाया'), display(total)],
      ...customers.filter(item => item.balancePaise > 0 || query.customerId).map(item => [item.name, display(item.balancePaise)])])
  }
  if (query.kind === 'invoices') {
    const invoices = await get(query.customerId ? '/customers/' + encodeURIComponent(query.customerId) : '/invoices')
    return format('invoices', (query.customerId ? invoices.invoices : invoices).filter(row => dated(row, range)).slice(0, 12)
      .map(row => [row.number + ' · ' + (row.customerName || label('Walk-in', 'बिना नाम')), display(row.totalPaise) + ' · ' + (isoDay(row.time) || '—')]))
  }
  if (query.kind === 'supplier') {
    const result = await get('/suppliers/' + encodeURIComponent(query.supplierId))
    const purchases = result.purchases.filter(row => dated(row, range))
    return format('supplier', [[result.supplier.name, money(purchases.reduce((sum, row) => sum + row.amount, 0))],
      ...purchases.slice(0, 10).map(row => [row.product || row.name, money(row.amount) + ' · ' + (isoDay(row.time) || '—')])])
  }
  if (query.kind === 'insights') {
    const today = indianDay(now)
    const end = shiftDay(today, -1)
    const currentRange = { from: shiftDay(end, -6), to: end }
    const priorRange = { from: shiftDay(end, -13), to: shiftDay(end, -7) }
    const [current, prior] = await Promise.all([get('/reports' + rangePath(currentRange)), get('/reports' + rangePath(priorRange))])
    const low = current.inventory.filter(item => item.stock <= item.threshold)
    const best = current.best[0]
    const rows = [
      [label('Sales · last seven completed days', 'पिछले सात पूरे दिनों की बिक्री'), display(current.total.sales)],
      [label('Change vs. previous seven days', 'उससे पहले के सात दिनों से बदलाव'), display(current.total.sales - prior.total.sales)],
      [label('Expense change over the same periods', 'इन्हीं अवधियों में खर्च का बदलाव'), display(current.total.expenses - prior.total.expenses)],
      [label('Current credit outstanding', 'मौजूदा उधार बकाया'), display(current.total.outstanding)],
      [label('At or below stock threshold', 'कम स्टॉक सीमा पर या नीचे'), low.length ? low.map(item => item.name + ' (' + item.stock + ' ' + item.unit + ')').join(', ') : '0']
    ]
    if (best) rows.push([label('Highest recorded quantity in the period', 'अवधि में सबसे अधिक बिकी मात्रा'), best.product + ' · ' + best.quantity + ' ' + (best.unit ?? '')])
    if (low.length) rows.push([label('Restocking suggestion', 'माल मंगाने का सुझाव'), label('Check availability and reorder the listed products if needed.', 'दिए गए सामान की उपलब्धता जांचें और जरूरत हो तो मंगाएं।')])
    return { ...format('insights', rows, label('Changes compare recorded totals in two completed seven-day periods. Restocking uses your configured thresholds.', 'बदलाव सात-सात पूरे दिनों के रिकॉर्ड पर हैं। सामान मंगाने का सुझाव आपकी स्टॉक सीमा पर आधारित है।')), period: currentRange.from + ' – ' + currentRange.to }
  }
  const report = await get('/reports' + rangePath(range))
  const total = report.total
  const scalar = { sales: total.sales, purchases: total.purchases, expenses: total.expenses, cash: total.cashFlow }
  if (Object.hasOwn(scalar, query.kind)) return format(query.kind, [[titles[query.kind][hi ? 1 : 0], display(scalar[query.kind])]])
  if (query.kind === 'profit') {
    return format('profit', [
      [label('Known cost of goods sold', 'माल की ज्ञात लागत'), display(total.cogs)],
      [label('Gross profit', 'सकल मुनाफा'), total.grossProfit == null ? label('Unavailable', 'उपलब्ध नहीं') : display(total.grossProfit)],
      [label('Net profit', 'शुद्ध मुनाफा'), total.netProfit == null ? label('Unavailable', 'उपलब्ध नहीं') : display(total.netProfit)]
    ], total.unknownSales ? label(total.unknownSales + ' sales are missing historical cost.', total.unknownSales + ' बिक्री की पुरानी लागत उपलब्ध नहीं है।') : '')
  }
  if (query.kind === 'best') return format('best', report.best.slice(0, 10).map(item => [item.product, item.quantity + ' ' + (item.unit ?? '')]))
  return format('transactions', report.rows.slice(0, 10).map(row => [row.name, money(row.amount) + ' · ' + (isoDay(row.time) || '—')]))
}

export function confirmation(api, id = () => crypto.randomUUID()) {
  let pending
  let submitted
  return {
    reset() {
      if (!pending && !submitted?.uncertain) submitted = null
    },
    submit(plan) {
      const signature = JSON.stringify([plan.path, plan.body])
      if (pending) return pending
      if (submitted?.signature === signature && submitted.result) return Promise.resolve(submitted.result)
      if (submitted?.uncertain && submitted.signature !== signature) {
        return Promise.reject(new Error('Retry the original transaction before changing an unverified save.'))
      }
      if (submitted?.signature !== signature) submitted = { signature, id: id() }
      pending = api.post(plan.path, plan.body, { headers: { 'Idempotency-Key': submitted.id } })
        .then(response => {
          submitted.result = response.data
          submitted.uncertain = false
          return response.data
        }).catch(error => {
          if (error.response?.status >= 400 && error.response.status < 500) submitted = null
          else submitted.uncertain = true
          throw error
        }).finally(() => { pending = null })
      return pending
    }
  }
}
