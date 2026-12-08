const hindi = ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे').split(' ')
const english = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const numbers = new Map(hindi.map((word, index) => [word.normalize(), index]))
english.forEach((word, index) => numbers.set(word, index))
' twenty thirty forty fifty sixty seventy eighty ninety'.trim().split(' ').forEach((word, index) => numbers.set(word, (index + 2) * 10))
const alternates = {
  paanch: 5, panch: 5, chhe: 6, che: 6, 'पांच': 5, 'छः': 6, 'छह': 6, 'पन्द्रह': 15,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, saat: 7, aath: 8, nau: 9, das: 10,
  gyarah: 11, barah: 12, pandrah: 15, bees: 20, pachis: 25, pachchis: 25, tees: 30,
  chalis: 40, pachas: 50, pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90
}
Object.entries(alternates).forEach(([word, value]) => numbers.set(word, value))
const scales = new Map(Object.entries({ hundred: 100, sau: 100, 'सौ': 100, thousand: 1000, hazaar: 1000, hazar: 1000, 'हजार': 1000, 'हज़ार': 1000, lakh: 100000, 'लाख': 100000, crore: 10000000, 'करोड़': 10000000 }))
const half = new Map(Object.entries({ half: .5, aadha: .5, adha: .5, 'आधा': .5, 'आधी': .5, dedh: 1.5, 'डेढ़': 1.5, dhai: 2.5, 'ढाई': 2.5, 'पौना': .75 }))
const fractionPrefix = new Map(Object.entries({ 'साढ़े': .5, 'साढ़े': .5, saadhe: .5, 'सवा': .25, sawa: .25, 'पौने': -.25, paune: -.25 }))
const points = new Set(['point', 'decimal', 'दशमलव', 'पॉइंट'])
const numeric = /^\d+(?:\.\d+)?$/
const atom = token => numeric.test(token) ? Number(token) : numbers.get(token)

export function cleanText(input) {
  return input.toLowerCase().normalize('NFC')
    .replace(/[०-९]/g, digit => String(digit.codePointAt(0) - 0x966))
    .replace(/(?<=\d),(?=\d{2}(?:\D|$)|\d{3})/g, '')
    .replace(/(?<=[a-z])-(?=[a-z])/g, ' ')
    .replace(/([0-9])(?=[\p{L}])/gu, '$1 ')
    .replace(/([\p{L}])(?=[0-9])/gu, '$1 ')
}

export function readNumber(tokens, start) {
  let index = start
  let total = 0
  let group = 0
  let seen = false
  let previous
  const prefix = fractionPrefix.get(tokens[index])
  if (prefix !== undefined) index++
  if (half.has(tokens[index])) {
    const scale = scales.get(tokens[index + 1])
    return { value: half.get(tokens[index]) * (scale ?? 1), end: index + (scale ? 2 : 1) }
  }
  if (prefix !== undefined && scales.has(tokens[index])) return { value: (1 + prefix) * scales.get(tokens[index]), end: index + 1 }
  for (; index < tokens.length; index++) {
    const token = tokens[index]
    const value = atom(token)
    if (value !== undefined) {
      if (seen && previous !== 'scale' && !(previous >= 20 && previous % 10 === 0 && value < 10 && !numeric.test(token))) break
      group += value
      previous = value
      seen = true
    } else if (scales.has(token)) {
      const scale = scales.get(token)
      group = (group || 1) * scale
      if (scale >= 1000) {
        total += group
        group = 0
      }
      previous = 'scale'
      seen = true
    } else if (seen && (token === 'and' || token === 'aur' || token === 'और') && previous === 'scale' && atom(tokens[index + 1]) !== undefined) {
      continue
    } else if (points.has(token)) {
      let decimal = ''
      while (atom(tokens[index + 1]) !== undefined && atom(tokens[index + 1]) < 10) decimal += String(atom(tokens[++index]))
      if (!decimal) break
      return { value: total + group + Number('.' + decimal), end: index + 1 }
    } else break
  }
  if (seen && ['and', 'और', 'aur'].includes(tokens[index])) {
    const skip = ['a', 'an'].includes(tokens[index + 1]) ? 2 : 1
    if (half.get(tokens[index + skip]) === .5) return { value: total + group + .5, end: index + skip + 1 }
  }
  return seen ? { value: total + group + (prefix ?? 0), end: index } : null
}

export function tokenize(value) {
  return cleanText(value).match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+|₹|[@,;&]/gu) ?? []
}

export const phrase = (input, value) => (' ' + tokenize(input).join(' ') + ' ').includes(' ' + tokenize(value).join(' ') + ' ')

const units = [
  ['kg', 1000, 'mass', 'kilo', 'kilos', 'kilogram', 'kilograms', 'किलो', 'किलोग्राम', 'किग्रा'],
  ['g', 1, 'mass', 'gram', 'grams', 'ग्राम'],
  ['litre', 1000, 'volume', 'liter', 'litres', 'liters', 'l', 'लीटर', 'लिटर'],
  ['ml', 1, 'volume', 'millilitre', 'millilitres', 'milliliter', 'milliliters', 'मिलीलीटर'],
  ['piece', 1, 'piece', 'pieces', 'pc', 'pcs', 'पीस', 'नग', 'unit', 'units'],
  ['packet', 1, 'packet', 'packets', 'pack', 'packs', 'पैकेट'],
  ['box', 1, 'box', 'boxes', 'डिब्बा', 'डिब्बे'],
  ['dozen', 1, 'dozen', 'dozens', 'दर्जन'],
  ['metre', 1, 'length', 'metres', 'meter', 'meters', 'मीटर']
]
const canonical = value => units.find(unit => [unit[0], ...unit.slice(3)].includes(String(value ?? '').toLowerCase()))
export const unitAt = value => canonical(value)?.[0] ?? ''
export function inStockUnit(quantity, spoken, stock) {
  if (!spoken || spoken.toLowerCase() === stock?.toLowerCase()) return quantity
  const from = canonical(spoken)
  const to = canonical(stock)
  if (!from || !to || from[2] !== to[2]) return null
  return Number((quantity * from[1] / to[1]).toPrecision(12))
}

const productAliases = [
  ['rice', 'chawal', 'chaval', 'chaawal', 'चावल'],
  ['sugar', 'chini', 'cheeni', 'चीनी', 'शक्कर', 'shakkar'],
  ['flour', 'atta', 'aata', 'आटा', 'गेहूं का आटा'],
  ['lentils', 'dal', 'daal', 'दाल'],
  ['oil', 'tel', 'तेल'],
  ['milk', 'doodh', 'dudh', 'दूध'],
  ['salt', 'namak', 'नमक'],
  ['tea', 'chai', 'चाय'],
  ['soap', 'sabun', 'साबुन']
]

const hindiLetters = {
  क:'k', ख:'kh', ग:'g', घ:'gh', च:'ch', छ:'chh', ज:'j', झ:'jh', ट:'t', ठ:'th', ड:'d', ढ:'dh',
  त:'t', थ:'th', द:'d', ध:'dh', न:'n', प:'p', फ:'f', ब:'b', भ:'bh', म:'m', य:'y', र:'r',
  ल:'l', व:'v', श:'sh', ष:'sh', स:'s', ह:'h', अ:'a', आ:'a', इ:'i', ई:'i', उ:'u', ऊ:'u',
  ए:'e', ऐ:'ai', ओ:'o', औ:'au'
}
const vowelSigns = { 'ा':'a', 'ि':'i', 'ी':'i', 'ु':'u', 'ू':'u', 'े':'e', 'ै':'ai', 'ो':'o', 'ौ':'au', 'ृ':'ri', '्':'', 'ं':'n', 'ँ':'n' }
const phonetic = input => {
  let result = ''
  const letters = Array.from(input)
  for (let index = 0; index < letters.length; index++) {
    const letter = letters[index]
    if (!Object.hasOwn(hindiLetters, letter)) { result += letter; continue }
    result += hindiLetters[letter]
    if ('अआइईउऊएऐओऔ'.includes(letter)) continue
    const next = letters[index + 1]
    if (Object.hasOwn(vowelSigns, next)) result += vowelSigns[letters[++index]]
    else if (next) result += 'a'
  }
  return result.replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/oo+/g, 'u').replace(/[^a-z0-9]/g, '')
}
const sameWord = (left, right) => {
  if (left === right) return true
  if ([left, right].some(token => atom(token) !== undefined || half.has(token) || scales.has(token))) return false
  if (/^[a-z]+$/.test(left) === /^[a-z]+$/.test(right)) return false
  const normalized = phonetic(left ?? '')
  const other = phonetic(right ?? '')
  if (normalized.length >= 3 && normalized === other) return true
  const consonants = normalized.replace(/[aeiou]/g, '')
  return consonants.length >= 3 && consonants === other.replace(/[aeiou]/g, '')
}

export function entityMatches(tokens, records, kind) {
  const mentions = []
  for (const [index, token] of tokens.entries()) {
    const eligible = []
    for (const record of records) {
      const name = tokenize(record.name).join(' ')
      const exact = [name, ...(kind === 'product' && record.sku ? [tokenize(record.sku).join(' ')] : [])]
      const shared = kind === 'product'
        ? productAliases.filter(group => group.some(alias => phrase(name, alias))).flat()
        : name.split(' ').filter(part => part.length > 2)
      for (const alias of [...exact, ...shared]) {
        const parts = alias.split(' ')
        if (!sameWord(parts[0], token) || parts.some((part, offset) => !sameWord(part, tokens[index + offset]))) continue
        const score = parts.length * 10 + (exact.includes(alias) ? 2 : 0) + (parts.every((part, offset) => part === tokens[index + offset]) ? 1 : 0)
        eligible.push({ record, score, end: index + parts.length })
      }
    }
    if (!eligible.length) continue
    const best = Math.max(...eligible.map(item => item.score))
    const candidates = eligible.filter(item => item.score === best)
    const end = candidates[0].end
    if (mentions.at(-1)?.end > index) continue
    mentions.push({ index, end, candidates: [...new Set(candidates.map(item => item.record))] })
  }
  return mentions
}

const dateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
export const indianDay = date => dateFormatter.format(date)
const asDate = key => new Date(key + 'T00:00:00Z')
export const shiftDay = (key, days) => {
  const date = asDate(key)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const has = (input, choices) => choices.some(choice => phrase(input, choice))

export function dateRange(input, now = new Date()) {
  const today = indianDay(now)
  const yesterday = shiftDay(today, -1)
  const week = shiftDay(today, -(asDate(today).getUTCDay() + 6) % 7)
  const month = today.slice(0, 8) + '01'
  const explicit = [...input.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(item => item[0])
  if (explicit.length) {
    if (explicit.length > 2 || explicit.some(day => Number.isNaN(asDate(day).getTime()) || asDate(day).toISOString().slice(0, 10) !== day) || explicit[1] < explicit[0]) return { error: true }
    return { from: explicit[0], to: explicit[1] ?? explicit[0] }
  }
  if (has(input, ['yesterday', 'बीता कल', 'kal ka', 'कल'])) return { from: yesterday, to: yesterday }
  if (has(input, ['today', 'aaj', 'आज'])) return { from: today, to: today }
  if (has(input, ['last week', 'pichle hafte', 'पिछले हफ्ते', 'पिछले सप्ताह'])) return { from: shiftDay(week, -7), to: shiftDay(week, -1) }
  if (has(input, ['this week', 'weekly', 'is hafte', 'इस हफ्ते', 'इस सप्ताह', 'साप्ताहिक'])) return { from: week, to: today }
  if (has(input, ['last month', 'pichle mahine', 'पिछले महीने'])) {
    const end = shiftDay(month, -1)
    return { from: end.slice(0, 8) + '01', to: end }
  }
  if (has(input, ['this month', 'monthly', 'is mahine', 'इस महीने', 'महीने का', 'मासिक'])) return { from: month, to: today }
  if (has(input, ['last 7 days', 'पिछले सात दिन'])) return { from: shiftDay(today, -6), to: today }
  if (has(input, ['last 30 days', 'पिछले तीस दिन'])) return { from: shiftDay(today, -29), to: today }
  if (has(input, ['tomorrow', 'next week', 'next month', 'last year', 'last quarter', 'this year', 'this quarter', 'day before yesterday', 'जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']) ||
    /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d|\blast\s+\d+\s+(?:days|weeks|months)\b/iu.test(input)) return { error: true }
  return {}
}
