import { useEffect, useRef, useState } from 'react'
import { AudioLines, Check, Mic, Send, Square, Volume2, VolumeX, X } from 'lucide-react'
import { money } from '../shop.js'
import { needs, turn } from './engine.js'
import { confirmation, readBusiness, review } from './business.js'
import { createRecognition, speak } from './speech.js'

const examples = [
  ['Sell two kilos of rice on credit', 'Sale'],
  ['पचास रुपये बिजली बिल भरा', 'Expense'],
  ['Aaj ki sales dikhao', 'Sales'],
  ['Show low stock', 'Inventory'],
  ['इस महीने का मुनाफा बताओ', 'Profit'],
  ['Show business insights', 'Insights']
]
const notices = {
  alternatives: ['I heard multiple alternatives. Tell me which product or amount to use.', 'एक से ज्यादा विकल्प मिले। कौन सा सामान या रकम इस्तेमाल करनी है?'],
  negative: ['Enter a positive quantity or amount.', 'मात्रा या रकम शून्य से ज्यादा बताएं।'],
  unsupported: ['I could not identify a shop command. Try a suggestion or describe the sale, expense, or report you need.', 'यह दुकान का निर्देश समझ नहीं आया। नीचे का उदाहरण आजमाएं या बिक्री, खर्च या रिपोर्ट बताएं।'],
  unresolved: ['I did not understand that correction. Answer the question or edit the review fields.', 'बदलाव समझ नहीं आया। सवाल का जवाब दें या समीक्षा में बदलाव करें।'],
  cancel: ['Draft cleared.', 'मसौदा हटा दिया।'],
  'use-confirm': ['Check the preview and select Confirm and save to record it.', 'समीक्षा देखें और रिकॉर्ड करने के लिए पुष्टि बटन दबाएं।'],
  'single-purchase': ['Record one product at a time for a supplier purchase.', 'सप्लायर की खरीद में एक बार में एक सामान दर्ज करें।'],
  'snapshot-only': ['I can show the current balance or stock. Historical snapshots are unavailable.', 'मैं मौजूदा बकाया या स्टॉक दिखा सकता हूं। पिछली स्थिति उपलब्ध नहीं है।']
}
const fields = {
  sale: ['Sale invoice', 'बिक्री का बिल'], purchase: ['Stock purchase', 'माल की खरीद'],
  expense: ['Operating expense', 'दुकान का खर्च'], repayment: ['Khata repayment', 'उधार की वापसी']
}
const formNumber = value => value === '' ? null : Number(value)

function DraftReview({ draft, catalog, hi, onEdit, onCancel, onConfirm, busy, plan, question }) {
  const tr = (en, hindi) => hi ? hindi : en
  const change = (key, value) => onEdit({ ...draft, [key]: value })
  const changeLine = (position, patch) => change('lines', draft.lines.map((line, index) => index === position ? { ...line, ...patch } : line))
  const profiles = (label, key, values) => <label>{label}
    <select value={draft[key]} onChange={event => {
      const choices = key === 'customerId' ? 'customerChoices' : 'supplierChoices'
      onEdit({ ...draft, [key]: event.target.value, [choices]: [] })
    }}>
      <option value="">{tr('Choose a profile', 'नाम चुनें')}</option>
      {values.map(value => <option key={value._id} value={value._id}>{value.name}</option>)}
    </select>
  </label>
  return <section id="assistant-review" tabIndex={-1} className="panel content form assistant-review" aria-label="Transaction preview">
    <div className="section-head"><h2>{fields[draft.kind][hi ? 1 : 0]}</h2>
      <button className="icon-button" aria-label="Cancel draft" disabled={busy} onClick={onCancel}><X size={17} /></button></div>
    {question && <p className="assistant-question">{hi ? question.hi : question.en}</p>}
    <form onSubmit={event => { event.preventDefault(); onConfirm() }}>
      <fieldset className="form" disabled={busy}>
        {draft.lines.map((line, index) => {
          const product = catalog.inventory.find(item => item.name === line.product)
          const billingLine = plan?.body?.lines?.[index]
          return <div className="assistant-line form" key={index}>
            <label>{tr('Product', 'सामान')} {index + 1}<select value={line.product} required onChange={event => changeLine(index, { product: event.target.value, alternatives: [], price: null, total: null })}>
              <option value="">{tr('Choose a product', 'सामान चुनें')}</option>
              {catalog.inventory.map(item => <option key={item.name}>{item.name}</option>)}
            </select></label>
            <div className="business-fields">
              <label>{tr('Quantity', 'मात्रा')} ({line.spokenUnit || product?.unit || '—'})<input type="number" step=".001" min=".001" required value={line.quantity ?? ''} onChange={event => changeLine(index, { quantity: formNumber(event.target.value) })} /></label>
              {draft.kind === 'purchase' || line.total != null
                ? <label>{tr('Line total (₹)', 'लाइन की कुल कीमत (₹)')}<input type="number" min=".01" step=".01" value={line.total ?? ''} onChange={event => changeLine(index, { total: formNumber(event.target.value) })} /></label>
                : <label>{tr('Unit price (₹)', 'प्रति इकाई कीमत (₹)')}<input type="number" min=".01" step=".01" value={line.price ?? ''} placeholder={product?.sellingPricePaise ? tr('Catalog price', 'सूची की कीमत') : ''} onChange={event => changeLine(index, { price: formNumber(event.target.value) })} /></label>}
            </div>
            {billingLine && <small>{money(billingLine.price)} / {billingLine.unit} · {money(Math.round(billingLine.price * billingLine.quantity * 100) / 100)}</small>}
            {line.spokenUnit && product && line.spokenUnit.toLowerCase() !== product.unit.toLowerCase() && <button type="button" className="text-button" onClick={() => changeLine(index, { spokenUnit: '', quantity: null })}>{tr('Enter quantity in ' + product.unit, product.unit + ' में मात्रा दर्ज करें')}</button>}
            {draft.lines.length > 1 && <button type="button" className="text-button" onClick={() => change('lines', draft.lines.filter((_, position) => position !== index))}>{tr('Remove line', 'लाइन हटाएं')}</button>}
          </div>
        })}
        {draft.kind === 'expense' && <label>{tr('Description', 'विवरण')}<input maxLength="160" required value={draft.description} onChange={event => change('description', event.target.value)} /></label>}
        {['expense', 'repayment'].includes(draft.kind) && <label>{tr('Amount (₹)', 'रकम (₹)')}<input type="number" min=".01" step=".01" required value={draft.amount ?? ''} onChange={event => change('amount', formNumber(event.target.value))} /></label>}
        {['sale', 'repayment', 'purchase'].includes(draft.kind) && <label>{tr('Payment method', 'भुगतान का तरीका')}<select required value={draft.payment || (draft.kind === 'purchase' ? 'Cash' : '')} onChange={event => change('payment', event.target.value)}>
          <option value="">{tr('Choose payment', 'भुगतान चुनें')}</option>
          <option value="Cash">{tr('Cash', 'नकद')}</option><option value="UPI">UPI</option>
          {draft.kind !== 'repayment' && <option value="Credit">{tr('Credit', 'उधार')}</option>}
        </select></label>}
        {['sale', 'repayment'].includes(draft.kind) && profiles(tr('Customer', 'ग्राहक'), 'customerId', catalog.customers)}
        {draft.kind === 'purchase' && profiles(tr('Supplier', 'सप्लायर'), 'supplierId', catalog.suppliers)}
        {draft.kind === 'sale' && (catalog.taxRates.length > 0 || draft.taxRequested) && <label>{tr('GST rate', 'जीएसटी दर')}<select value={draft.taxRate ?? (draft.taxRequested ? '' : 0)} onChange={event => change('taxRate', formNumber(event.target.value))}>
          <option value="">{tr('Choose a rate', 'दर चुनें')}</option><option value="0">{tr('No tax', 'बिना टैक्स')}</option>
          {catalog.taxRates.filter(Boolean).map(rate => <option key={rate} value={rate}>{rate / 100}%</option>)}</select></label>}
        {draft.kind === 'sale' && <label>{tr('Discount (₹)', 'छूट (₹)')}<input type="number" min="0" step=".01" value={draft.discount ?? ''} onChange={event => change('discount', formNumber(event.target.value))} /></label>}
        {draft.expectedTotal != null && <label>{tr('Stated invoice total (₹)', 'बताई गई कुल रकम (₹)')}<input type="number" step=".01" min=".01" value={draft.expectedTotal} onChange={event => change('expectedTotal', formNumber(event.target.value))} /></label>}
        {plan?.invalid && <p className="error" role="alert">{plan.expected
          ? tr('The stated invoice total differs from the item prices. Check the prices or edit the stated total.', 'बताई गई कुल रकम सामान की कीमतों से अलग है। कीमत या कुल रकम ठीक करें।')
          : tr('Enter a positive price and keep the discount below the subtotal.', 'कीमत शून्य से ज्यादा रखें और छूट कुल कीमत से कम रखें।')}</p>}
        {plan && !plan.invalid && <div className="assistant-total">
          <strong>{tr('Total', 'कुल रकम')} {money(plan.value / 100)}</strong>
          {plan.tax > 0 && <small>GST {money(plan.tax / 100)}</small>}
          {plan.rounding > 0 && <small>{tr('Includes a rounding adjustment of ', 'राउंडिंग समायोजन ')}{money(plan.rounding / 100)}</small>}
        </div>}
        <div className="business-actions">
          <button className="primary" disabled={!plan || plan.invalid || busy}><Check size={16} />{busy ? tr('Saving…', 'सेव हो रहा है…') : tr('Confirm and save', 'पुष्टि करें और सेव करें')}</button>
          <button type="button" className="secondary" onClick={onCancel}>{tr('Cancel', 'रद्द करें')}</button>
        </div>
      </fieldset>
    </form>
  </section>
}

export default function Assistant({ api, inventory, ready, onSaved, preferredLanguage, taxRates = [] }) {
  const [profiles, setProfiles] = useState(null)
  const [profileError, setProfileError] = useState('')
  const [reload, setReload] = useState(0)
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const [listening, setListening] = useState(false)
  const [language, setLanguage] = useState(preferredLanguage ?? 'hi-IN')
  const [responseLanguage, setResponseLanguage] = useState(preferredLanguage ?? 'en-IN')
  const [muted, setMuted] = useState(true)
  const [draft, setDraft] = useState(null)
  const [queryContext, setQueryContext] = useState(null)
  const [history, setHistory] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const historyList = useRef(null)
  const microphone = useRef(null)
  const readRequest = useRef(null)
  const writer = useRef(null)
  const working = useRef(false)
  const hi = responseLanguage === 'hi-IN'
  const tr = (en, hindi) => hi ? hindi : en
  const catalog = { inventory, taxRates, customers: profiles?.customers ?? [], suppliers: profiles?.suppliers ?? [] }
  const question = needs(draft, catalog)
  const plan = draft && !question ? review(draft, catalog) : null
  const lastReply = history.findLast(item => item.role === 'assistant')

  useEffect(() => {
    const controller = new AbortController()
    async function directory(path) {
      const rows = []
      let offset = 0
      do {
        const response = await api.get(path, { params: { limit: 200, offset }, signal: controller.signal })
        rows.push(...response.data)
        offset = Number(response.headers['x-next-offset']) || 0
      } while (offset)
      return rows
    }
    Promise.all(['/customers', '/suppliers'].map(path => directory(path).catch(error => {
      if (error.response?.status === 403) return []
      throw error
    }))).then(([customers, suppliers]) => {
      setProfiles({ customers, suppliers })
      setProfileError('')
    }).catch(() => {
      if (!controller.signal.aborted) setProfileError('Could not load customer and supplier records.')
    })
    return () => controller.abort()
  }, [api, reload])

  useEffect(() => () => {
    const active = microphone.current
    if (active) {
      active.onend = null
      active.onresult = null
      active.onerror = null
      active.abort()
    }
    readRequest.current?.abort()
    window.speechSynthesis?.cancel()
  }, [])

  useEffect(() => {
    const list = historyList.current
    if (list) list.scrollTop = list.scrollHeight
  }, [history])

  function addMessage(role, text, answer) {
    const entry = { id: crypto.randomUUID(), role, text, answer }
    setHistory(current => [...current, entry].slice(-80))
    if (role === 'assistant' && !muted) speak(window, speechText(entry), responseLanguage)
  }

  function speechText(entry) {
    return [entry.text, ...(entry.answer?.rows.slice(0, 5).map(row => row.join(' ')) ?? []), entry.answer?.note].filter(Boolean).join('. ')
  }

  function listen() {
    if (microphone.current) {
      microphone.current.stop()
      return
    }
    window.speechSynthesis?.cancel()
    setError('')
    const session = createRecognition(window, language, {
      result(final, partial) {
        if (final) setTranscript(final)
        setInterim(partial)
      },
      error(reason) {
        if (reason === 'aborted') return
        setError(reason === 'not-allowed' || reason === 'service-not-allowed'
          ? tr('Microphone permission was denied. You can still type your command.', 'माइक्रोफ़ोन की अनुमति नहीं मिली। आप निर्देश टाइप कर सकते हैं।')
          : tr('Speech recognition is unavailable. Try again or type your command.', 'आवाज़ पहचान उपलब्ध नहीं है। फिर कोशिश करें या निर्देश टाइप करें।'))
        setListening(false)
      },
      end() {
        microphone.current = null
        setInterim('')
        setListening(false)
      }
    })
    if (!session) return
    try {
      session.start()
      microphone.current = session
      setListening(true)
    } catch {
      setError(tr('Could not start the microphone. You can still type your command.', 'माइक्रोफ़ोन शुरू नहीं हुआ। आप निर्देश टाइप कर सकते हैं।'))
    }
  }

  function clearDraft() {
    setDraft(null)
    setQueryContext(null)
    writer.current?.reset()
  }

  function questionText(next) {
    if (!next) return tr('Review the transaction details before confirming.', 'पुष्टि करने से पहले जानकारी की समीक्षा करें।')
    const options = next.options?.map(value => catalog[next.entity]?.find(item => item._id === value)?.name ?? value)
    return (hi ? next.hi : next.en) + (options?.length ? ' ' + options.join(' / ') : '')
  }

  async function submit(command) {
    if (working.current || !command.trim() || !ready || !profiles) return
    setTranscript('')
    setError('')
    addMessage('user', command.trim())
    const result = turn(command, queryContext ?? draft, catalog)
    if (result.status === 'query-question') {
      setQueryContext(result.pending)
      addMessage('assistant', questionText(result.question))
      return
    }
    if (result.status === 'query') {
      setQueryContext(null)
      const controller = new AbortController()
      readRequest.current = controller
      working.current = true
      setBusy('reading')
      try {
        const answer = await readBusiness(api, result.query, hi, controller.signal)
        addMessage('assistant', answer.title, answer)
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.response?.data?.message || tr('Could not read shop records. Try again.', 'दुकान का रिकॉर्ड नहीं मिला। फिर कोशिश करें।'))
      } finally {
        working.current = false
        setBusy('')
      }
      return
    }
    if (result.status === 'draft') {
      setQueryContext(null)
      setDraft(result.draft)
      addMessage('assistant', questionText(needs(result.draft, catalog)))
      return
    }
    if (result.status === 'cancel') clearDraft()
    addMessage('assistant', notices[result.status]?.[hi ? 1 : 0] ?? notices.unsupported[hi ? 1 : 0])
  }

  async function confirm() {
    if (working.current || !plan || plan.invalid || listening) return
    working.current = true
    setBusy('saving')
    setError('')
    writer.current ??= confirmation(api)
    try {
      const result = await writer.current.submit(plan)
      clearDraft()
      if (draft.kind === 'repayment' || plan.body.payment === 'Credit') setReload(value => value + 1)
      onSaved(result)
      addMessage('assistant', tr('Saved successfully.', 'रिकॉर्ड सेव हो गया।') + (result.invoice ? ' ' + result.invoice.number : ''))
    } catch (failure) {
      setError(failure.response?.data?.message || tr('Could not verify the save. Retry the same confirmation.', 'सेव की पुष्टि नहीं हुई। उसी पुष्टि को फिर दबाएं।'))
    } finally {
      working.current = false
      setBusy('')
    }
  }

  return <div className="assistant-layout">
    <section className="panel assistant-chat">
      <div className="assistant-top section-head">
        <div><h2><AudioLines size={19} />{tr('Shop conversation', 'दुकान की बातचीत')}</h2>
          <p>{tr('Ask a question or draft a transaction.', 'सवाल पूछें या लेनदेन तैयार करें।')}</p></div>
        <div className="business-actions">
          <button className="icon-button" aria-label={muted ? 'Unmute voice responses' : 'Mute voice responses'} aria-pressed={!muted}
            onClick={() => { if (!muted) window.speechSynthesis?.cancel(); setMuted(value => !value) }}>{muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
          <button className="icon-button" aria-label="Stop speech" onClick={() => window.speechSynthesis?.cancel()}><Square size={16} /></button>
          <button className="secondary" disabled={!lastReply} onClick={() => {
            if (!speak(window, speechText(lastReply), responseLanguage)) setError(tr('Speech playback is unavailable on this device.', 'इस डिवाइस में आवाज़ चलाना उपलब्ध नहीं है।'))
          }}>{tr('Replay', 'फिर सुनें')}</button>
        </div>
      </div>
      <div ref={historyList} className="assistant-history" role="log" aria-live="polite" aria-label="Conversation history">
        {!history.length && <div className="assistant-welcome"><span><AudioLines size={32} /></span>
          <strong>{tr('How can I help with your shop?', 'दुकान में मैं आपकी कैसे मदद करूं?')}</strong>
          <p>{tr('Speak in Hindi or English, or type in Hinglish.', 'हिंदी या अंग्रेज़ी में बोलें, या हिंग्लिश में टाइप करें।')}</p></div>}
        {history.map(entry => <article key={entry.id} className={'assistant-message ' + entry.role}>
          <small>{entry.role === 'user' ? tr('You', 'आप') : 'DukaanVoice'}</small><p>{entry.text}</p>
          {entry.answer && <div className="assistant-answer">
            {entry.answer.period && <p>{entry.answer.period}</p>}
            {entry.answer.rows.length ? <dl>{entry.answer.rows.map(([label, value], index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              : <p>{tr('No matching records.', 'कोई मिलता-जुलता रिकॉर्ड नहीं मिला।')}</p>}
            {entry.answer.note && <p className="answer-note">{entry.answer.note}</p>}
          </div>}
        </article>)}
      </div>
      <div className="assistant-entry">
        <div className="assistant-settings business-fields">
          <label>{tr('Microphone language', 'माइक्रोफ़ोन की भाषा')}<select value={language} disabled={listening} onChange={event => setLanguage(event.target.value)}>
            <option value="hi-IN">हिंदी (भारत)</option><option value="en-IN">English (India)</option>
          </select></label>
          <label>{tr('Response language', 'जवाब की भाषा')}<select value={responseLanguage} onChange={event => { window.speechSynthesis?.cancel(); setResponseLanguage(event.target.value) }}>
            <option value="en-IN">English</option><option value="hi-IN">हिंदी</option>
          </select></label>
        </div>
        <form className="assistant-composer" onSubmit={event => { event.preventDefault(); submit(transcript) }}>
          <button type="button" className={'mic assistant-mic ' + (listening ? 'listening' : '')} disabled={Boolean(busy)}
            aria-label={listening ? 'Stop listening' : 'Start microphone'} onClick={listen}>{listening ? <Square size={18} /> : <Mic size={20} />}</button>
          <textarea aria-label="Type or edit command" value={transcript} onChange={event => setTranscript(event.target.value)}
            rows="2" placeholder={tr('Type or edit the transcript…', 'निर्देश टाइप करें या बोलकर लिखे शब्द बदलें…')} />
          <button className="primary" aria-label="Send command" disabled={!!busy || listening || !transcript.trim() || !ready || !profiles}><Send size={18} />{tr('Send', 'भेजें')}</button>
        </form>
        <p className="assistant-feedback" role="status">{listening ? (interim || tr('Listening…', 'सुन रहा है…')) :
          busy === 'reading' ? tr('Reading shop records…', 'दुकान का रिकॉर्ड देख रहा है…') :
          busy === 'saving' ? tr('Saving…', 'सेव हो रहा है…') : !profiles && !profileError ? tr('Loading shop records…', 'दुकान का रिकॉर्ड लोड हो रहा है…') : ''}</p>
        {draft && <button className="secondary assistant-review-jump" type="button" onClick={() => {
          const preview = document.getElementById('assistant-review')
          preview?.focus({ preventScroll: true })
          preview?.scrollIntoView({ block: 'start' })
        }}>{tr('Open transaction preview', 'लेनदेन की समीक्षा देखें')}</button>}
        {error && <p className="error" role="alert">{error}</p>}
        {profileError && <p className="error" role="alert">{profileError} <button className="secondary" onClick={() => setReload(value => value + 1)}>Retry</button></p>}
      </div>
    </section>
    <aside className="assistant-sidebar">
      {draft && <DraftReview draft={draft} catalog={catalog} hi={hi} onEdit={setDraft} busy={!!busy || listening}
        plan={plan} question={question} onConfirm={confirm} onCancel={() => { clearDraft(); addMessage('assistant', notices.cancel[hi ? 1 : 0]) }} />}
      <section className="panel content examples assistant-examples">
        <h2>{tr('Try a command', 'एक निर्देश आजमाएं')}</h2>
        {examples.map(([command, label]) => <button key={command} onClick={() => setTranscript(command)} disabled={!!busy || listening}>
          <span><small>{label}</small><strong>{command}</strong></span><AudioLines size={15} /></button>)}
      </section>
    </aside>
  </div>
}
