import { dateRange, entityMatches, inStockUnit, phrase, readNumber, tokenize, unitAt } from './language.js'

const has = (input, words) => words.some(word => phrase(input, word))
const saleTerms = ['sell', 'sold', 'sale', 'invoice', 'bill for', 'becha', 'becho', 'bech', 'बेचा', 'बेची', 'बेचे', 'बेचो', 'बेच', 'बिक्री', 'बिल बनाओ']
const purchaseTerms = ['buy', 'bought', 'purchase', 'purchased', 'kharida', 'khareeda', 'kharido', 'खरीदा', 'खरीदी', 'खरीदे', 'खरीदो', 'खरीद']
const expenseTerms = ['expense', 'kharcha', 'खर्च', 'खर्चा', 'paid', 'भरा', 'दिया', 'rent', 'बिजली बिल']
const repaymentTerms = ['repayment', 'repaid', 'repay', 'received payment', 'received from', 'vasooli', 'chukaya', 'चुकाया', 'चुकाए', 'वसूली', 'वापस दिए', 'जमा किया', 'जमा करो']
const lowTerms = ['low stock', 'stock low', 'out of stock', 'kam stock', 'stock kam', 'कम स्टॉक', 'स्टॉक कम', 'कम माल', 'खत्म']
const queryWords = ['show', 'what', 'how much', 'how many', 'list', 'history', 'report', 'total', 'kitna', 'kitni', 'kitne', 'dikhao', 'batao', 'बताओ', 'दिखाओ', 'कितना', 'कितनी', 'कितने', 'हिसाब', 'इतिहास']
const creditTerms = ['credit', 'khata', 'udhar', 'उधार', 'खाता']
const supplierTerms = ['supplier', 'vendor', 'wholesaler', 'सप्लायर', 'आपूर्तिकर्ता']
const moneyTokens = new Set(['₹', 'rs', 'inr', 'rupees', 'rupee', 'rupaye', 'rupay', 'rs', 'रुपये', 'रुपए', 'रुपया', 'रु'])
const priceTokens = new Set(['at', '@', 'each', 'per', 'rate', 'price', 'दर', 'रेट', 'प्रति'])
const separators = new Set(['and', 'aur', 'और', '&', ',', ';', 'plus', 'साथ'])
const ignoreDescription = new Set(['expense', 'record', 'add', 'paid', 'pay', 'for', 'a', 'an', 'the', 'cash', 'upi', 'today', 'aaj', 'खर्च', 'खर्चा', 'दिया', 'भरा', 'का', 'के', 'में', 'आज', 'से', 'करो', 'करें', 'लिखो', 'जोड़ो', 'add', 'via'])

function payment(input) {
  const available = [
    ['Credit', creditTerms],
    ['UPI', ['upi', 'gpay', 'phonepe', 'paytm', 'यूपीआई', 'ऑनलाइन']],
    ['Cash', ['cash', 'nakad', 'नकद', 'कैश']]
  ].filter(([, variants]) => has(input, variants))
  return available.length === 1 ? available[0][0] : ''
}

function numbers(tokens) {
  const entries = []
  for (let index = 0; index < tokens.length; index++) {
    // In a command, English "do" is a verb unless followed by a unit or written in a mixed transcript.
    if (tokens[index] === 'do' && ['you', 'we', 'not', 'have', 'i'].includes(tokens[index + 1])) continue
    const parsed = readNumber(tokens, index)
    if (!parsed) continue
    const unit = unitAt(tokens[parsed.end]) || (['a', 'an'].includes(tokens[parsed.end]) ? unitAt(tokens[parsed.end + 1]) : '')
    const currency = moneyTokens.has(tokens[index - 1]) || moneyTokens.has(tokens[parsed.end]) || (!unit && ['for', 'mein', 'me', 'में'].includes(tokens[index - 1]))
    const rate = priceTokens.has(tokens[index - 1]) || priceTokens.has(tokens[parsed.end]) ||
      (currency && priceTokens.has(tokens[parsed.end + 1]))
    entries.push({ ...parsed, index, unit, currency, rate })
    index = parsed.end - 1
  }
  return entries
}

function findQuery(input, vendors) {
  const explicit = has(input, queryWords)
  const writeSale = has(input, ['sell', 'sold', 'becha', 'becho', 'बेचा', 'बेची', 'बेचे', 'बेचो', 'बेच', 'बिल बनाओ', 'create invoice', 'make invoice'])
  const writePurchase = has(input, ['buy', 'bought', 'purchased', 'kharida', 'kharido', 'खरीदा', 'खरीदी', 'खरीदे', 'खरीदो', 'record purchase'])
  const writeExpense = has(input, ['paid', 'record expense', 'add expense', 'भरा', 'दिया'])
  if ((/^\s*invoice\b/iu.test(input) && numbers(tokenize(input)).some(entry => entry.unit)) || has(input, ['sell', 'buy', 'becho', 'kharido', 'बेचो', 'खरीदो', 'बिल बनाओ', 'create invoice', 'make invoice', 'record purchase', 'record expense', 'add expense']) || !explicit && (writeSale || writePurchase || writeExpense) || has(input, repaymentTerms)) return null
  if (has(input, ['insights', 'business insights', 'recommendations', 'business tips', 'insight', 'सलाह', 'सुझाव', 'insights dikhao'])) return 'insights'
  if (has(input, lowTerms)) return 'low'
  if (has(input, ['best selling', 'bestselling', 'top products', 'top selling', 'सबसे ज्यादा बिकने वाला', 'सबसे ज्यादा बिका', 'sabse zyada bikne', 'सबसे ज्यादा बिक्री'])) return 'best'
  if (has(input, ['cash flow', 'cashflow', 'नकदी प्रवाह', 'cash ka hisab', 'कैश फ्लो'])) return 'cash'
  if (has(input, ['profit', 'profits', 'munafa', 'munafe', 'मुनाफा', 'मुनाफ़ा', 'लाभ', 'फायदा'])) return 'profit'
  if (has(input, ['invoice history', 'recent invoices', 'last invoice', 'my invoices', 'invoices', 'बिल इतिहास', 'पुराने बिल', 'बिल दिखाओ']) || explicit && has(input, ['invoice', 'बिल'])) return 'invoices'
  if (has(input, ['recent transactions', 'transactions', 'activity', 'लेनदेन', 'लेन देन', 'हिसाब किताब'])) return 'transactions'
  if (has(input, ['outstanding', 'balance', 'pending', 'credit balance', 'owe', 'owes', 'dues', 'bakaya', 'बकाया', 'कितना उधार']) || explicit && has(input, creditTerms)) return 'credit'
  if (has(input, ['inventory', 'stock', 'स्टॉक', 'भंडार', 'माल कितना', 'बचा', 'बची', 'remaining', 'available']) && (explicit || !has(input, [...saleTerms, ...purchaseTerms]))) return 'stock'
  if (has(input, supplierTerms) || vendors.length && (explicit || has(input, ['purchases', 'खरीद']))) return 'supplier'
  if (has(input, ['purchases', 'purchase history', 'खरीद इतिहास', 'खरीद कितनी']) || explicit && has(input, purchaseTerms)) return 'purchases'
  if (has(input, ['expenses', 'spending', 'खर्चे', 'खर्च कितना']) || explicit && has(input, expenseTerms)) return 'expenses'
  if ((has(input, ['sales', 'revenue', 'bikri', 'बिक्री']) || explicit && has(input, ['sold', 'becha', 'बेचा', 'बिका'])) && (explicit || !has(input, ['credit sale', 'record sale', 'sale of']))) return 'sales'
  return null
}

const firstEntity = (tokens, records, kind) => {
  const found = entityMatches(tokens, records, kind)
  const choices = [...new Set(found.flatMap(item => item.candidates))]
  return choices.length === 1 ? { id: choices[0]._id, choices: [] } : { id: '', choices: choices.map(item => item._id) }
}

function amountFrom(tokens, fallback = false) {
  const entries = numbers(tokens)
  const explicit = entries.filter(item => item.currency)
  if (explicit.length === 1) return explicit[0].value
  return fallback && entries.length === 1 ? entries[0].value : null
}

function emptyLine(initial = {}) {
  return { product: '', alternatives: [], quantity: null, spokenUnit: '', price: null, total: null, ...initial }
}

function extractLines(tokens, inventory, kind) {
  const matches = entityMatches(tokens, inventory, 'product')
  const entries = numbers(tokens)
  if (!matches.length) {
    const qty = entries.find(item => item.unit)
    return [emptyLine({ quantity: qty?.value ?? null, spokenUnit: qty?.unit ?? '', total: amountFrom(tokens) })]
  }
  const claimed = new Set()
  const lines = matches.map((match, index) => {
    const previous = matches[index - 1]
    const next = matches[index + 1]
    const start = previous?.end ?? 0
    const end = next?.index ?? tokens.length
    const get = (min, max) => entries.filter(item => item.index >= min && item.index < max && !claimed.has(item.index))
    const before = get(start, match.index).filter(item => !item.currency && !item.rate)
    const after = get(match.end, end).filter(item => !item.currency && !item.rate)
    const separator = tokens.findIndex((token, position) => position >= match.end && position < end && separators.has(token))
    const nextStart = separator < 0 ? end : separator
    const qty = before.at(-1) ?? after.find(item => item.index < nextStart && (item.unit || !next))
    if (qty) claimed.add(qty.index)
    const rateOrTotal = get(match.end, nextStart).find(item => item.currency || item.rate) ??
      get(start, match.index).find(item => item.currency && !previous)
    if (rateOrTotal) claimed.add(rateOrTotal.index)
    return emptyLine({
      product: match.candidates.length === 1 ? match.candidates[0].name : '',
      alternatives: match.candidates.length === 1 ? [] : match.candidates.map(item => item.name),
      quantity: qty?.value ?? null,
      spokenUnit: qty?.unit ?? '',
      price: rateOrTotal?.rate ? rateOrTotal.value : null,
      total: rateOrTotal && !rateOrTotal.rate ? rateOrTotal.value : rateOrTotal?.rate && kind === 'purchase' && qty ? Math.round(rateOrTotal.value * qty.value * 100) / 100 : null
    })
  })
  const unmatchedConjunction = kind === 'sale' && tokens.some((token, index) => {
    if (!separators.has(token) || index < matches[0].end || entries.some(item => item.index <= index && item.end > index)) return false
    let end = tokens.findIndex((word, position) => position > index &&
      (separators.has(word) || ['cash', 'upi', 'credit', 'नकद', 'यूपीआई', 'उधार', 'for', 'to', 'with', 'on', 'paid', 'pay', 'payment'].includes(word)))
    if (end < 0) end = tokens.length
    return end > index + 1 && !matches.some(match => match.index > index && match.index < end)
  })
  const unassigned = entries.some(item => item.unit && !claimed.has(item.index) &&
    !matches.some(match => item.index >= match.index && item.index < match.end))
  if ((unassigned || unmatchedConjunction) && kind === 'sale') {
    const missing = entries.find(item => item.unit && !claimed.has(item.index))
    lines.push(emptyLine({ quantity: missing?.value ?? null, spokenUnit: missing?.unit ?? '' }))
  }
  return lines
}

function clarify(field, en, hi, extra = {}) {
  return { field, en, hi, ...extra }
}
const customerQuestion = clarify('customer', 'Which customer?', 'कौन सा ग्राहक?', { entity: 'customers' })
const supplierQuestion = clarify('supplier', 'Which supplier?', 'कौन सा सप्लायर?', { entity: 'suppliers' })
const paymentQuestion = clarify('payment', 'Which payment method: cash, UPI or credit?', 'भुगतान नकद, यूपीआई या उधार?')
const amountQuestion = clarify('amount', 'What is the amount in rupees? Use up to two decimal places.', 'रकम कितने रुपये है? दशमलव के बाद अधिकतम दो अंक रखें।')
const positiveMoney = value => Number.isFinite(value) && value > 0 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6
const rangeQuestion = clarify('range', 'Which period? Try today, this week, this month, or YYYY-MM-DD dates.', 'कौन सी अवधि? आज, इस हफ्ते, इस महीने या YYYY-MM-DD की तारीख दें।')

export function needs(draft, catalog) {
  if (!draft) return null
  if (['sale', 'purchase'].includes(draft.kind)) {
    for (const [index, line] of draft.lines.entries()) {
      const product = catalog.inventory.find(item => item.name === line.product)
      if (!product) return clarify('product', 'Which product is on line ' + (index + 1) + '?', 'लाइन ' + (index + 1) + ' में कौन सा सामान है?', { index, options: line.alternatives })
      const quantity = inStockUnit(line.quantity, line.spokenUnit, product.unit)
      if (!(typeof quantity === 'number' && Number.isFinite(quantity) && quantity > 0) ||
          Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 1e-6) {
        return clarify('quantity', 'What quantity of ' + product.name + '? Use ' + product.unit + ' or a compatible unit.', product.name + ' की मात्रा बताएं। इकाई ' + product.unit + ' है।', { index })
      }
      if (draft.kind === 'sale' && quantity > product.stock + 1e-9) {
        return clarify('quantity', product.name + ' has only ' + product.stock + ' ' + product.unit + ' available. Enter a smaller quantity.', product.name + ' केवल ' + product.stock + ' ' + product.unit + ' उपलब्ध है। कम मात्रा दें।', { index })
      }
      if (draft.kind === 'purchase' && !positiveMoney(line.total)) {
        return clarify('lineTotal', 'What did this purchase of ' + product.name + ' cost in total?', product.name + ' की खरीद की कुल कीमत क्या है?', { index })
      }
      if (draft.kind === 'sale' && !(line.total != null ? positiveMoney(line.total) : line.price != null ? positiveMoney(line.price) : product.sellingPricePaise > 0)) {
        return clarify('linePrice', 'What is the unit price of ' + product.name + '? You can also say the total for this line.', product.name + ' की प्रति इकाई या कुल कीमत क्या है?', { index })
      }
    }
    if (draft.kind === 'sale' && new Set(draft.lines.map(line => line.product)).size !== draft.lines.length) return clarify('duplicate', 'Combine repeated products into one invoice line.', 'एक ही सामान को एक लाइन में जोड़ें।')
  }
  if (draft.kind === 'sale' && !draft.payment) return paymentQuestion
  if (draft.kind === 'sale' && draft.taxRequested && draft.taxRate == null) return clarify('tax', 'Choose a configured GST rate in the invoice preview.', 'बिल की समीक्षा में कॉन्फ़िगर की हुई जीएसटी दर चुनें।')
  if ((draft.kind === 'repayment' || draft.kind === 'sale' && (draft.payment === 'Credit' || draft.customerRequired || draft.customerChoices?.length)) && !catalog.customers.some(item => item._id === draft.customerId)) {
    return { ...customerQuestion, options: draft.customerChoices }
  }
  if (draft.kind === 'purchase' && (draft.supplierRequired || draft.payment === 'Credit' || draft.supplierChoices?.length) && !catalog.suppliers.some(item => item._id === draft.supplierId)) {
    return { ...supplierQuestion, options: draft.supplierChoices }
  }
  if (draft.kind === 'repayment' && !['Cash', 'UPI'].includes(draft.payment)) return clarify('payment', 'Was the repayment received in cash or by UPI?', 'रकम नकद मिली या यूपीआई से?')
  if (['expense', 'repayment'].includes(draft.kind) && !positiveMoney(draft.amount)) return amountQuestion
  if (draft.kind === 'expense' && !draft.description.trim()) return clarify('description', 'What was this expense for?', 'यह खर्च किस लिए था?')
  if (draft.kind === 'repayment' && Math.round(draft.amount * 100) > catalog.customers.find(item => item._id === draft.customerId)?.balancePaise) {
    return clarify('amount', 'That exceeds the current outstanding balance. Enter a smaller repayment.', 'रकम बकाये से ज्यादा है। कम रकम बताएं।')
  }
  return null
}

const emptyDraft = (kind, values = {}) => ({ kind, lines: [], payment: '', customerId: '', supplierId: '', description: '', amount: null, discount: 0, ...values })
const changes = ['change', 'correct', 'instead', 'actually', 'make it', 'kar do', 'badlo', 'बदलो', 'बदल', 'की जगह', 'कर दो']
const cancelWords = ['cancel', 'discard', 'start over', 'रद्द', 'रद्द करो', 'हटाओ', 'rehne do']
const confirmWords = ['confirm', 'save', 'yes', 'haan', 'हाँ', 'हां', 'पक्का', 'सेव करो', 'confirm karo']
const exact = (value, variants) => variants.some(option => tokenize(value).join(' ') === tokenize(option).join(' '))

export function turn(input, current, catalog, now = new Date()) {
  const tokens = tokenize(input)
  if (!tokens.length) return { status: 'unsupported' }
  if (exact(input, cancelWords)) return { status: 'cancel' }
  if (exact(input, confirmWords)) return { status: current?.kind ? 'use-confirm' : 'unsupported', draft: current?.kind ? current : null }
  const customer = firstEntity(tokens, catalog.customers, 'customer')
  const supplier = firstEntity(tokens, catalog.suppliers, 'supplier')
  const query = findQuery(input, supplier.id || supplier.choices) ?? (has(input, queryWords) && entityMatches(tokens, catalog.inventory, 'product').length && !has(input, [...saleTerms, ...purchaseTerms, ...expenseTerms]) ? 'stock' : null)
  if (current?.query && !query) {
    if (current.field === 'stockProduct') {
      const products = entityMatches(tokens, catalog.inventory, 'product')
      if (!products.length || products.some(match => match.candidates.length !== 1)) {
        return { status: 'query-question', pending: current, question: clarify('stockProduct', 'Which inventory product?', 'स्टॉक में किस सामान की जानकारी चाहिए?') }
      }
      return { status: 'query', query: { ...current.query, products: products.map(match => match.candidates[0].name) } }
    }
    const previous = current.query
    if (current.field === 'range') {
      const range = dateRange(input, now)
      if (!range.from || range.error) return { status: 'query-question', pending: current, question: rangeQuestion }
      return { status: 'query', query: { ...previous, range } }
    }
    const entity = current.field === 'supplier' ? supplier : customer
    if (!entity.id) return { status: 'query-question', pending: current, question: { ...(current.field === 'supplier' ? supplierQuestion : customerQuestion), options: entity.choices.length ? entity.choices : current.options } }
    return { status: 'query', query: { ...previous, [current.field + 'Id']: entity.id } }
  }
  if (query) {
    const range = dateRange(input, now)
    if (['stock', 'low', 'credit'].includes(query) && range.from) return { status: 'snapshot-only', query: { kind: query } }
    const matches = entityMatches(tokens, catalog.inventory, 'product')
    const found = matches.flatMap(item => item.candidates)
    const result = { kind: query, range, customerId: customer.id, supplierId: supplier.id, products: [...new Set(found.map(item => item.name))] }
    const ask = (question, options = []) => ({ status: 'query-question', pending: { query: result, field: question.field, options }, question: { ...question, options } })
    if (range.error) return ask(rangeQuestion)
    if (['credit', 'invoices'].includes(query) && (customer.choices.length ||
      !customer.id && !range.from && /(?:balance|credit|invoices?|history)\s+(?:for|of)\s+(?!all\b)\S/iu.test(input))) {
      return ask(customerQuestion, customer.choices)
    }
    if (query === 'supplier' && !supplier.id) return ask(supplierQuestion, supplier.choices)
    if (query === 'stock' && (matches.some(match => match.candidates.length > 1) ||
      !matches.length && /(?:stock|inventory)\s+(?:of|for)\s+\S/iu.test(input))) {
      return ask(clarify('stockProduct', 'Which inventory product?', 'स्टॉक में किस सामान की जानकारी चाहिए?'), result.products)
    }
    return { status: 'query', query: result }
  }

  if (/(^|[\s₹])[-−]\s*₹?\s*\.?[\d०-९]/u.test(input) || has(input, ['minus', 'negative', 'माइनस', 'ऋणात्मक'])) return { status: 'negative' }
  if (has(input, ['or', 'ya', 'या']) && (entityMatches(tokens, catalog.inventory, 'product').length > 1 ||
    numbers(tokens).filter(item => item.currency).length > 1)) return { status: 'alternatives' }
  const explicitKind = has(input, repaymentTerms) ? 'repayment'
    : has(input, saleTerms) ? 'sale' : has(input, purchaseTerms) ? 'purchase' : has(input, expenseTerms) ? 'expense' : ''
  const correction = has(input, changes)
  if (current?.kind && (!explicitKind || correction)) {
    const draft = structuredClone(current)
    const missing = needs(draft, catalog)
    const method = payment(input)
    const product = entityMatches(tokens, catalog.inventory, 'product')
    const matched = [...new Set(product.flatMap(item => item.candidates))]
    const payable = amountFrom(tokens, true)
    const entries = numbers(tokens)
    const namedIndex = matched.length === 1 ? draft.lines.findIndex(line => line.product === matched[0].name) : -1
    const index = namedIndex >= 0 ? namedIndex : missing?.index ?? (draft.lines.length === 1 ? 0 : -1)
    const line = draft.lines[index]
    let handled = false
    if (method) { draft.payment = method; handled = true }
    if (customer.id && ['sale', 'repayment'].includes(draft.kind)) {
      draft.customerId = customer.id; draft.customerChoices = []; handled = true
    } else if (customer.choices.length && ['sale', 'repayment'].includes(draft.kind)) {
      draft.customerId = ''; draft.customerChoices = customer.choices; handled = true
    }
    if (supplier.id && draft.kind === 'purchase') { draft.supplierId = supplier.id; draft.supplierChoices = []; handled = true }
    else if (supplier.choices.length && draft.kind === 'purchase') { draft.supplierId = ''; draft.supplierChoices = supplier.choices; handled = true }
    const editingPrice = has(input, ['price', 'rate', 'total', 'कीमत', 'रेट', 'कुल'])
    const editingProduct = has(input, ['product', 'item', 'सामान', 'उत्पाद'])
    if (line && (missing?.field === 'product' || correction && matched.length && (editingProduct || !entries.length))) {
      if (matched.length) {
        line.product = matched.length === 1 ? matched[0].name : ''
        line.alternatives = matched.length > 1 ? matched.map(item => item.name) : []
        if (correction) { line.price = null; line.total = null }
        handled = true
      }
    }
    if (line && payable !== null && (editingPrice || ['linePrice', 'lineTotal'].includes(missing?.field) && !has(input, ['quantity', 'मात्रा']))) {
      const perUnit = draft.kind === 'sale' && !has(input, ['total', 'कुल']) && (editingPrice || entries.some(entry => entry.rate) || !entries.some(entry => entry.currency))
      line[perUnit ? 'price' : 'total'] = payable
      if (perUnit) line.total = null
      handled = true
    } else if (line && entries.length && (missing?.field === 'quantity' || correction && !editingProduct && !editingPrice)) {
      const value = entries.find(item => item.unit) ?? entries[0]
      line.quantity = value.value
      line.spokenUnit = value.unit || line.spokenUnit
      if (correction && draft.kind === 'sale') line.total = null
      if (draft.kind === 'purchase' && line.price > 0) line.total = Math.round(line.price * line.quantity * 100) / 100
      handled = true
    }
    if (['repayment', 'expense'].includes(draft.kind) && payable !== null && (missing?.field === 'amount' || correction)) {
      draft.amount = payable
      handled = true
    }
    if (missing?.field === 'description' && !handled) { draft.description = input.trim(); handled = true }
    return { status: handled ? 'draft' : 'unresolved', draft }
  }

  if (!explicitKind) return { status: 'unsupported' }
  const draft = emptyDraft(explicitKind, {
    payment: payment(input), customerId: customer.id, customerChoices: customer.choices,
    supplierId: supplier.id, supplierChoices: supplier.choices
  })
  if (explicitKind === 'sale') {
    draft.customerRequired = has(input, ['customer', 'grahak', 'ग्राहक']) ||
      /\bto\s+(?!(?:cash|upi|credit)\b)[\p{L}\p{M}]/iu.test(input) || tokens.includes('को')
  }
  if (explicitKind === 'sale' || explicitKind === 'purchase') {
    const discount = /\bdiscount\b|छूट/u.exec(input)
    const beforeDiscount = discount ? input.slice(0, discount.index) : input
    const multi = entityMatches(tokenize(beforeDiscount), catalog.inventory, 'product').length > 1
    const grandTotal = multi ? /\b(?:grand |invoice )?total\b|कुल बिल/u.exec(beforeDiscount) : null
    draft.lines = extractLines(tokenize(grandTotal ? beforeDiscount.slice(0, grandTotal.index) : beforeDiscount), catalog.inventory, explicitKind)
    if (grandTotal) draft.expectedTotal = amountFrom(tokenize(beforeDiscount.slice(grandTotal.index)), true)
    if (discount) draft.discount = amountFrom(tokenize(input.slice(discount.index)), true) ?? 0
    draft.supplierRequired = explicitKind === 'purchase' && (has(input, supplierTerms) || /\bfrom\b/iu.test(input) && !supplier.id)
    if (explicitKind === 'purchase' && draft.lines.length > 1) return { status: 'single-purchase' }
    if (explicitKind === 'sale') draft.taxRequested = has(input, ['gst', 'जीएसटी', 'tax'])
  } else {
    draft.amount = amountFrom(tokens, true)
    if (explicitKind === 'expense') {
      const skipped = new Set(numbers(tokens).flatMap(item => Array.from({ length: item.end - item.index }, (_, offset) => item.index + offset)))
      draft.description = tokens.filter((token, index) => !skipped.has(index) && !moneyTokens.has(token) && !ignoreDescription.has(token)).join(' ')
    }
  }
  return { status: 'draft', draft }
}
