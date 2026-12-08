const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2
})
const indianDate = { timeZone: 'Asia/Kolkata' }
const dayKey = new Intl.DateTimeFormat('sv-SE', indianDate)
const dayLabel = new Intl.DateTimeFormat('en-IN', { ...indianDate, day: 'numeric', month: 'short' })
const shortDay = new Intl.DateTimeFormat('en-IN', { ...indianDate, day: 'numeric' })

export const money = amount => currency.format(Number(amount) || 0)

export function transactionTime(value) {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable'
    : date.toLocaleString('en-IN', { ...indianDate, dateStyle: 'medium', timeStyle: 'short' })
}

export function summarize(transactions) {
  const totals = { sales: 0, purchases: 0, expenses: 0, orders: 0 }
  for (const transaction of transactions) {
    const amount = Number(transaction.amount) || 0
    if (transaction.type === 'Sale') {
      totals.sales += amount
      totals.orders++
    }
    if (transaction.type === 'Purchase') totals.purchases += amount
    if (transaction.type === 'Expense') totals.expenses += amount
  }
  return totals
}

export function chartDays(transactions, range, now = new Date()) {
  const today = Date.parse(dayKey.format(now) + 'T00:00:00Z')
  const days = Array.from({ length: range }, (_, index) => {
    const date = new Date(today - (range - index - 1) * 86400000)
    return { key: dayKey.format(date), label: dayLabel.format(date), shortLabel: shortDay.format(date), incoming: 0, outgoing: 0, purchases: 0, expenses: 0 }
  })
  const byDate = new Map(days.map(day => [day.key, day]))
  for (const transaction of transactions) {
    if (!transaction.time) continue
    const date = new Date(transaction.time)
    if (Number.isNaN(date.getTime())) continue
    const day = byDate.get(dayKey.format(date))
    if (!day) continue
    const amount = Number(transaction.amount) || 0
    if (transaction.type === 'Sale') day.incoming += amount
    if (transaction.type === 'Purchase') day.purchases += amount
    if (transaction.type === 'Expense') day.expenses += amount
    day.outgoing = day.purchases + day.expenses
  }
  return days
}

const productAliases = [
  ['चावल', 'chawal', 'rice'],
  ['चीनी', 'चिनि', 'chini', 'cheeni', 'sugar'],
  ['आटा', 'atta', 'aata', 'flour'],
  ['दाल', 'dal', 'daal', 'lentils'],
  ['तेल', 'tel', 'oil'],
  ['नमक', 'namak', 'salt'],
  ['दूध', 'doodh', 'milk']
]
const units = [
  { names: ['kg', 'kilo', 'kilogram', 'किलो', 'किग्रा'], family: 'weight', scale: 1000 },
  { names: ['g', 'gram', 'ग्राम'], family: 'weight', scale: 1 },
  { names: ['l', 'litre', 'liter', 'लीटर', 'लिटर'], family: 'volume', scale: 1000 },
  { names: ['ml', 'millilitre', 'milliliter', 'मिलीलीटर'], family: 'volume', scale: 1 },
  { names: ['packet', 'packets', 'पैकेट'], family: 'packet', scale: 1 },
  { names: ['pc', 'pcs', 'piece', 'pieces', 'पीस'], family: 'piece', scale: 1 }
]
const unitPattern = units.flatMap(unit => unit.names).sort((left, right) => right.length - left.length).join('|')
const quantityPattern = new RegExp('([0-9]+(?:\\.[0-9]+)?)\\s*(' + unitPattern + ')(?=$|[\\s,.])', 'u')
const currencyWords = 'रुपये|रुपए|रुपया|रु|rupees|rupaye|rs\\.?|inr'
const expenseWords = /दिया|दिए|भरा|भुगतान|\b(?:paid|payment|bill|expense|rent)\b/u
const purchaseWords = /खरीदा|खरीदे|खरीद|\b(?:kharida|khareeda|bought|purchase)\b/u
const normalize = text => text.toLowerCase().normalize('NFC')
const findUnit = value => units.find(unit => unit.names.includes(value))
const containsPhrase = (text, phrase) => (' ' + text.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim() + ' ').includes(' ' + phrase + ' ')

export function parseTransaction(transcript, inventory) {
  const text = normalize(transcript)
    .replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966))
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/15 सो|पंद्रह सौ/g, '1500')
  const type = purchaseWords.test(text) ? 'Purchase' : expenseWords.test(text) ? 'Expense' : 'Sale'
  const quantity = text.match(quantityPattern)
  const remainder = quantity ? text.replace(quantity[0], '') : text
  const explicitAmount = remainder.match(new RegExp('(?:₹|(?:' + currencyWords + ')\\s)\\s*(\\d+(?:\\.\\d+)?)', 'u')) ??
    remainder.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:' + currencyWords + '|₹)', 'u'))
  const amount = explicitAmount?.[1] ?? [...remainder.matchAll(/\d+(?:\.\d+)?/g)].at(-1)?.[0] ?? ''
  const item = [...inventory].sort((left, right) => right.name.length - left.name.length).find(item => {
    const name = normalize(item.name)
    const aliases = productAliases.find(group => group.includes(name)) ?? [name]
    return aliases.some(alias => containsPhrase(text, alias))
  })
  const spokenUnit = findUnit(quantity?.[2])
  const stockUnit = findUnit(item && normalize(item.unit))
  const stockQuantity = spokenUnit && stockUnit && spokenUnit.family === stockUnit.family
    ? String(Number((Number(quantity[1]) * spokenUnit.scale / stockUnit.scale).toPrecision(12)))
    : ''
  const description = type === 'Expense' ? text.replace(/[0-9]+(?:\.[0-9]+)?|₹/g, '')
    .replace(new RegExp(currencyWords, 'gu'), '')
    .replace(/आज|दिया|दिए|भरा|भुगतान|\b(?:paid|payment|expense)\b/gu, '').replace(/\s+/g, ' ').trim() : ''

  return { type, product: item?.name ?? '', quantity: stockQuantity, amount, description }
}

const numberValue = value => value === '' ? null : Number(value)

export function productValues(form, item) {
  const values = Object.fromEntries(new FormData(form))
  const cost = numberValue(values.costPrice)
  const unchangedCost = item && values.costPrice === (item.averageCostPaise == null ? '' : (item.averageCostPaise / 100).toFixed(2))
  return { ...values, stock: Number(values.stock), threshold: Number(values.threshold),
    costPrice: unchangedCost ? undefined : cost, sellingPrice: numberValue(values.sellingPrice) }
}
