import { useEffect, useRef, useState } from 'react'
import { Download, Plus, Printer, X } from 'lucide-react'
import { money, transactionTime } from './shop.js'

const inr = paise => paise == null ? 'Unavailable' : money(paise / 100)
const array = value => Array.isArray(value) ? value : []
const message = error => error.response?.data?.message || 'The request could not be completed. Try again.'

function useResource(api, path, revision = 0) {
  const [state, setState] = useState(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api.get(path, { signal: controller.signal }).then(response => {
      setState({ path, revision, retry, data: response.data, outstanding: response.headers['x-total-outstanding-paise'], next: Number(response.headers['x-next-offset']) || response.data?.nextOffset || null })
    }).catch(error => {
      if (!controller.signal.aborted) setState({ path, revision, retry, error: message(error) })
    })
    return () => controller.abort()
  }, [api, path, revision, retry])
  return { ...(state?.path === path && state.revision === revision && state.retry === retry ? state : {}), retry: () => setRetry(value => value + 1) }
}

export function Pager({ offset, resource, onChange }) {
  if (!offset && !resource.next) return null
  return <div className="business-actions form">
    <button className="secondary" type="button" disabled={!offset} onClick={() => onChange(Math.max(0, offset - 100))}>Previous</button>
    <button className="secondary" type="button" disabled={!resource.next} onClick={() => onChange(resource.next)}>Next</button>
  </div>
}

function useMutation(api) {
  const request = useRef(null)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(method, path, payload) {
    if (pending.current) return
    const signature = JSON.stringify([method, path, payload])
    if (request.current && request.current.signature !== signature) {
      setError('The previous save could not be verified. Retry its original details before submitting changes.')
      return
    }
    request.current ??= { signature, id: crypto.randomUUID() }
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const response = await api.request({ method, url: path, data: payload, headers: { 'Idempotency-Key': request.current.id } })
      request.current = null
      return response.data
    } catch (failure) {
      if (failure.response?.status >= 400 && failure.response.status < 500) request.current = null
      setError(request.current ? 'The save could not be verified. Retry with the same details.' : message(failure))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { busy, error, save }
}

function Notice({ resource }) {
  if (resource.error) return <div role="alert" className="error">{resource.error} <button className="secondary" onClick={resource.retry}>Retry</button></div>
  if (!resource.data) return <p className="empty" role="status">Loading records…</p>
  return null
}

function Table({ headings, rows, empty = 'No records to show.' }) {
  if (!rows.length) return <p className="empty">{empty}</p>
  return <div className={'table-wrap business-table' + (headings.length === 2 ? ' business-table-simple' : '')} tabIndex={0} role="region" aria-label={headings[0] + ' records'}>
    <table><thead><tr>{headings.map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
      <tbody>{rows.map(([id, ...cells]) => <tr key={id}>{cells.map((value, index) => <td key={index}>{value}</td>)}</tr>)}</tbody>
    </table>
  </div>
}

function Field({ label, ...props }) {
  return <label>{label}<input {...props} /></label>
}

const unitGroups = [
  { kg: 1000, g: 1 },
  { litre: 1000, liter: 1000, l: 1000, ml: 1 }
]
function unitOptions(base) {
  const group = unitGroups.find(group => Object.hasOwn(group, base?.toLowerCase()))
  if (!group) return base ? [base] : []
  const alternate = Object.keys(group).find(unit => group[unit] !== group[base.toLowerCase()])
  return [base, alternate]
}

function PDFLink({ api, invoice }) {
  const href = api.getUri({ url: '/invoices/' + encodeURIComponent(invoice._id) + '/pdf' })
  async function download(event) {
    event.preventDefault()
    let url
    const link = event.currentTarget
    try {
      const response = await fetch(href, { credentials: "include" })
      if (!response.ok) throw Error('PDF request failed')
      url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = invoice.number + '.pdf'
      anchor.click()
    } catch {
      window.location.assign(link.href)
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }
  return <span className="business-actions">
    <a className="secondary" href={href} onClick={download}><Download size={15} /> PDF</a>
    <a className="secondary" href={href} target="_blank" rel="noreferrer"><Printer size={15} /> Print PDF</a>
  </span>
}

export function Billing({ api, inventory, onInventory, taxRates = [] }) {
  const [revision, setRevision] = useState(0)
  const [offset, setOffset] = useState(0)
  const [customerSearch, setCustomerSearch] = useState('')
  const customers = useResource(api, '/customers?' + new URLSearchParams({ search: customerSearch }))
  const invoices = useResource(api, '/invoices?offset=' + offset, revision)
  const mutation = useMutation(api)
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState([])
  const [discount, setDiscount] = useState('0')
  const [payment, setPayment] = useState('Cash')
  const [taxRate, setTaxRate] = useState(0)
  const [customerId, setCustomer] = useState('')
  const [saved, setSaved] = useState(null)
  const productSelect = useRef(null)
  const subtotal = lines.reduce((sum, line) => sum + Math.round(Number(line.quantity) * Math.round(Number(line.price) * 100)), 0)
  const taxable = subtotal - Math.round(Number(discount) * 100)
  const tax = Number.isSafeInteger(taxable) && taxable > 0 ? Number((BigInt(taxable) * BigInt(taxRate) + 5000n) / 10000n) : 0
  const total = taxable + tax
  function add(event) {
    const item = inventory.find(item => item.name === event.target.value)
    if (!item) return
    setLines(current => [...current, { product: item.name, unit: item.unit, quantity: '1', price: item.sellingPricePaise == null ? '' : String(item.sellingPricePaise / 100) }])
    setSearch('')
    productSelect.current.value = ''
  }
  async function submit(event) {
    event.preventDefault()
    const response = await mutation.save('post', '/invoices', {
      lines: lines.map(line => ({ product: line.product, unit: line.unit, quantity: Number(line.quantity), price: Number(line.price) })),
      discount: Number(discount), taxRate, payment, customerId: customerId || null
    })
    if (!response) return
    setSaved(response.invoice)
    setLines([])
    setDiscount('0')
    setOffset(0)
    onInventory(response.inventory)
    setRevision(value => value + 1)
  }
  function changeLine(product, field, value) {
    setLines(current => current.map(line => line.product === product ? { ...line, [field]: value } : line))
  }
  return <>
    <form className="panel content form business-form" onSubmit={submit}>
      <h2>New invoice</h2>
      <div className="business-fields">
        <Field label="Search inventory" value={search} onChange={event => setSearch(event.target.value)} />
        <label>Add product<select ref={productSelect} defaultValue="" onChange={add}><option value="">Choose a product</option>
          {inventory.filter(item => item.stock > 0 && !lines.some(line => line.product === item.name) &&
            (item.name + ' ' + (item.sku ?? '')).toLowerCase().includes(search.trim().toLowerCase())).map(item =>
            <option key={item.name}>{item.name}</option>)}
        </select></label>
      </div>
      {lines.length ? lines.map(line => {
        const item = inventory.find(item => item.name === line.product)
        return <div className="invoice-line" key={line.product}>
          <div><strong>{line.product}</strong><small>{item?.stock ?? 0} {item?.unit} available</small></div>
          <Field label="Quantity" type="number" min=".001" max={line.unit === item?.unit ? item?.stock ?? 0 : undefined} step=".001" required value={line.quantity} onChange={event => changeLine(line.product, 'quantity', event.target.value)} />
          <label>Unit<select value={line.unit} onChange={event => setLines(current => current.map(entry => entry.product === line.product ? { ...entry, unit: event.target.value, price: "" } : entry))}>{unitOptions(item?.unit).map(unit => <option key={unit}>{unit}</option>)}</select></label>
          <Field label="Unit price (₹)" type="number" min=".01" step=".01" required value={line.price} onChange={event => changeLine(line.product, 'price', event.target.value)} />
          <button className="icon-button" type="button" aria-label={'Remove ' + line.product} onClick={() => setLines(items => items.filter(item => item.product !== line.product))}><X size={17} /></button>
        </div>
      }) : <p className="empty">Add products to start an invoice.</p>}
      <div className="business-fields">
        <Field label="Discount (₹)" type="number" min="0" step=".01" value={discount} onChange={event => setDiscount(event.target.value)} />
        <label>Payment<select value={payment} onChange={event => setPayment(event.target.value)}>{['Cash', 'UPI', 'Credit'].map(method => <option key={method}>{method}</option>)}</select></label>
        {taxRates.length > 0 && <label>GST rate<select value={taxRate} onChange={event => setTaxRate(Number(event.target.value))}><option value="0">No tax</option>{taxRates.filter(Boolean).map(rate => <option key={rate} value={rate}>{rate / 100}%</option>)}</select></label>}
        <Field label="Find customer" value={customerSearch} onChange={event => { setCustomerSearch(event.target.value); setCustomer("") }} />
        <label>Customer {payment === 'Credit' ? '(required)' : '(optional)'}<select required={payment === 'Credit'} value={customerId} onChange={event => setCustomer(event.target.value)}><option value="">Choose a customer</option>
          {array(customers.data).map(customer => <option key={customer._id} value={customer._id}>{customer.name}</option>)}</select></label>
      </div>
      <Notice resource={customers} />
      {mutation.error && <p className="error" role="alert">{mutation.error}</p>}
      <div className="section-head"><p>Subtotal {inr(subtotal)}{taxRate > 0 && <> · GST {inr(tax)}</>} · <strong>Total {inr(total)}</strong></p>
        <button className="primary" disabled={!lines.length || taxable <= 0 || mutation.busy}>{mutation.busy ? 'Saving…' : 'Confirm invoice'}</button></div>
    </form>
    {saved && <section className="panel content section-head"><p role="status">{saved.number} saved · {inr(saved.totalPaise)}</p><PDFLink api={api} invoice={saved} /></section>}
    <section className="panel content"><h2>Invoice history</h2><Notice resource={invoices} />
      {invoices.data && <Table headings={['Invoice', 'Customer', 'Payment', 'Total', 'Document']} rows={invoices.data.map(invoice =>
        [invoice._id, <><strong>{invoice.number}</strong><small>{transactionTime(invoice.time)}</small></>, invoice.customerName || 'Walk-in', invoice.payment, inr(invoice.totalPaise), <PDFLink api={api} invoice={invoice} />])} />}
      <Pager offset={offset} resource={invoices} onChange={setOffset} />
    </section>
  </>
}

function ProfileEditor({ record, save, close, busy, error }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="profile-title" onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="section-head"><h2 id="profile-title">{record._id ? 'Edit profile' : 'Add profile'}</h2>
      <button type="button" className="icon-button" onClick={close} disabled={busy} aria-label="Close profile"><X size={16} /></button></div>
    <form className="form" onSubmit={event => { event.preventDefault(); save(Object.fromEntries(new FormData(event.currentTarget))) }}>
      <Field label="Name" name="name" maxLength="160" required defaultValue={record.name} />
      <Field label="Phone" name="phone" type="tel" maxLength="160" defaultValue={record.phone} />
      <Field label="Email" name="email" type="email" maxLength="160" defaultValue={record.email} />
      <Field label="Address" name="address" maxLength="160" defaultValue={record.address} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>Save profile</button>
    </form>
  </dialog>
}

export function Profiles({ api, kind, inventory, onInventory }) {
  const supplier = kind === 'suppliers'
  const single = supplier ? 'supplier' : 'customer'
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState('')
  const [purchaseProduct, setPurchaseProduct] = useState('')
  const [editor, setEditor] = useState(null)
  const [revision, setRevision] = useState(0)
  const profiles = useResource(api, '/' + kind + '?' + new URLSearchParams({ offset, search: query, balance: supplier ? 'all' : filter, summary: '1' }), revision)
  const details = useResource(api, selected ? '/' + kind + '/' + selected : '', revision)
  const mutation = useMutation(api)
  const list = array(profiles.data)
  const display = list
  const profile = details.data?.[single]
  async function saveProfile(values) {
    const response = await mutation.save(editor._id ? 'put' : 'post', '/' + kind + (editor._id ? '/' + editor._id : ''), values)
    if (!response) return
    setEditor(null)
    setSelected(response._id)
    setRevision(value => value + 1)
  }
  async function record(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    const repayment = !supplier || event.currentTarget.dataset.kind === 'repayment'
    const result = !repayment
      ? await mutation.save('post', '/transactions', { type: 'Purchase', product: values.product, quantity: Number(values.quantity), unit: values.unit, amount: Number(values.amount), payment: values.method, name: values.product + ' · ' + profile.name, supplierId: profile._id })
      : await mutation.save('post', '/' + kind + '/' + profile._id + '/payments', { amount: Number(values.amount), method: values.method })
    if (!result) return
    if (result.inventory) onInventory(result.inventory)
    form.reset()
    setPurchaseProduct('')
    setRevision(value => value + 1)
  }
  return <>
    <section className="panel content profile-list">
      <div className="section-head"><h2>{supplier ? 'Supplier directory' : 'Customers and Khata'}</h2><button className="primary" onClick={() => setEditor({})}><Plus size={16} /> Add {single}</button></div>
      {profiles.outstanding != null && <p>{supplier ? 'Total supplier payables' : 'Total customer credit'} <strong>{inr(Number(profiles.outstanding))}</strong></p>}
      <div className="business-fields form">
        <Field label={'Search ' + kind} value={query} onChange={event => { setQuery(event.target.value); setOffset(0) }} />
        {!supplier && <label>Balance<select value={filter} onChange={event => { setFilter(event.target.value); setOffset(0) }}><option value="all">All customers</option><option value="pending">Pending</option><option value="settled">Settled</option></select></label>}
      </div>
      <Notice resource={profiles} />
      {profiles.data && <Table headings={['Name', 'Contact', supplier ? 'Address' : 'Balance', 'Details']} rows={display.map(item =>
        [item._id, item.name, item.phone || item.email || '—', supplier ? <>{item.address || '—'}<small>Payable {inr(item.balancePaise ?? 0)}</small></> : inr(item.balancePaise), <button className="secondary" onClick={() => setSelected(item._id)}>View</button>])} />}
      <Pager offset={offset} resource={profiles} onChange={setOffset} />
    </section>
    {selected && <Notice resource={details} />}
    {profile && <section className="panel content">
      <div className="section-head"><div><h2>{profile.name}</h2><p>{[profile.phone, profile.email, profile.address].filter(Boolean).join(' · ')}</p></div>
        <button className="secondary" onClick={() => setEditor(profile)}>Edit {single}</button></div>
      <p>Outstanding <strong>{inr(profile.balancePaise ?? 0)}</strong></p>
      {(supplier || profile.balancePaise > 0) && <form className="form" onSubmit={record}>
        <div className="business-fields">
          {supplier && <><label>Product<select name="product" required value={purchaseProduct} onChange={event => setPurchaseProduct(event.target.value)}><option value="">Select product</option>{inventory.map(item => <option key={item.name}>{item.name}</option>)}</select></label>
            <label>Unit<select key={purchaseProduct} name="unit" required><option value="">Select unit</option>{unitOptions(inventory.find(item => item.name === purchaseProduct)?.unit).map(unit => <option key={unit}>{unit}</option>)}</select></label>
            <Field label="Quantity" name="quantity" type="number" min=".001" step=".001" required /></>}
          <Field label={supplier ? 'Purchase total (₹)' : 'Repayment (₹)'} name="amount" type="number" min=".01" max={supplier ? undefined : profile.balancePaise / 100} step=".01" required />
          <label>Method<select name="method"><option>Cash</option><option>UPI</option>{supplier && <option>Credit</option>}</select></label>
        </div>
        <button className="primary" disabled={mutation.busy}>{supplier ? 'Record purchase' : 'Record repayment'}</button>
      </form>}
      {supplier && profile.balancePaise > 0 && <form className="form" onSubmit={record} data-kind="repayment">
        <div className="business-fields"><Field label="Supplier repayment (₹)" name="amount" type="number" min=".01" max={profile.balancePaise / 100} step=".01" required />
        <label>Repayment method<select name="method"><option>Cash</option><option>UPI</option></select></label></div>
        <button className="secondary" disabled={mutation.busy}>Record supplier repayment</button>
      </form>}
      {mutation.error && !editor && <p className="error" role="alert">{mutation.error}</p>}
      {supplier ? <div className="form"><h3>Purchase history</h3><Table headings={['Purchase', 'Date', 'Quantity', 'Payment', 'Amount']} rows={details.data.purchases.map(row =>
        [row._id, row.product, transactionTime(row.time), row.quantity, row.payment ?? 'Paid', money(row.amount)])} />
        <h3>Supplier ledger</h3><Table headings={['Entry', 'Date', 'Method', 'Amount', 'Balance']} rows={details.data.ledger.map(row =>
          [row._id, row.kind, transactionTime(row.time), row.method, inr(row.amountPaise), inr(row.balancePaise)])} /></div>
        : <div className="form"><h3>Purchase history</h3><Table headings={['Invoice', 'Date', 'Payment', 'Total']} rows={details.data.invoices.map(invoice =>
          [invoice._id, <><strong>{invoice.number}</strong><div><PDFLink api={api} invoice={invoice} /></div></>, transactionTime(invoice.time), invoice.payment, inr(invoice.totalPaise)])} />
          <h3>Khata ledger</h3><Table headings={['Entry', 'Date', 'Method', 'Amount', 'Balance']} rows={details.data.ledger.map(row =>
            [row._id, row.kind + (row.reference ? ' · ' + row.reference : ''), transactionTime(row.time), row.method, inr(row.amountPaise), inr(row.balancePaise)])} /></div>}
    </section>}
    {editor && <ProfileEditor record={editor} save={saveProfile} close={() => setEditor(null)} busy={mutation.busy} error={mutation.error}/>}
  </>
}

export function StockMovements({ api, revision }) {
  const [product, setProduct] = useState('')
  const [offset, setOffset] = useState(0)
  const history = useResource(api, '/movements?' + new URLSearchParams({ offset, product }), revision)
  const records = array(history.data)
  return <section className="panel content">
    <div className="section-head"><h2>Stock movements</h2><label>Product<select value={product} onChange={event => { setProduct(event.target.value); setOffset(0) }}>
      <option value="">All products</option>{[...new Set(records.map(row => row.product))].sort().map(name => <option key={name}>{name}</option>)}</select></label></div>
    <Notice resource={history} />
    {history.data && <Table headings={['Product', 'Date', 'Reason', 'Change', 'Balance']} rows={records.map(row =>
      [row._id, row.product, transactionTime(row.time), row.reason, (row.delta > 0 ? '+' : '') + row.delta + ' ' + row.unit, row.stock + ' ' + row.unit])} />}
    <Pager offset={offset} resource={history} onChange={setOffset} />
  </section>
}

const reportKinds = { 'profit-loss': 'Profit and loss', sales: 'Sales', purchases: 'Purchases', expenses: 'Expenses', inventory: 'Inventory', credit: 'Customer credit', 'supplier-credit': 'Supplier credit', 'best-selling': 'Best-selling products' }
const dateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
function queryString(period, from, to) {
  if (period === 'all') return ''
  const today = dateFormatter.format(new Date())
  const date = new Date(today + 'T00:00:00Z')
  if (period === 'weekly') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  if (period === 'monthly') date.setUTCDate(1)
  const query = new URLSearchParams()
  const start = period === 'custom' ? from : date.toISOString().slice(0, 10)
  const end = period === 'custom' ? to : today
  if (start) query.set('from', start)
  if (end) query.set('to', end)
  return query.size ? '?' + query : ''
}
export function BusinessReports({ api }) {
  const [period, setPeriod] = useState('all')
  const [kind, setKind] = useState('profit-loss')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const range = queryString(period, from, to)
  const [offset, setOffset] = useState(0)
  const type = { sales: 'Sale', purchases: 'Purchase', expenses: 'Expense' }[kind]
  const snapshot = ['inventory', 'credit', 'supplier-credit'].includes(kind)
  const query = new URLSearchParams(snapshot ? '' : range)
  if (type) query.set('type', type)
  query.set('offset', offset)
  const report = useResource(api, '/reports?' + query)
  let headings = []
  let rows = []
  const data = report.data
  if (data && kind === 'profit-loss') {
    const total = data.total
    headings = ['Metric', 'Amount']
    rows = [
      ['Sales revenue', total.sales], ['Purchases', total.purchases], ['Operating expenses', total.expenses],
      [total.unknownSales ? 'Known cost of goods sold' : 'Cost of goods sold', total.cogs],
      ['Gross profit', total.grossProfit], ['Net profit', total.netProfit], ['Cash flow', total.cashFlow], ['Current outstanding credit', total.outstanding], ['Supplier payables', total.supplierOutstanding], ['Tax billed', total.taxBilled]
    ].map(([label, value]) => [label, label, inr(value)])
  }
  if (data && ['sales', 'purchases', 'expenses'].includes(kind)) {
    const type = { sales: 'Sale', purchases: 'Purchase', expenses: 'Expense' }[kind]
    headings = ['Description', 'Date', 'Amount']
    rows = data.rows.filter(row => row.type === type).map(row => [row._id, row.name, transactionTime(row.time), money(row.amount)])
  }
  if (data && kind === 'inventory') {
    headings = ['Product', 'SKU', 'Category', 'Stock', 'Threshold']
    rows = data.inventory.map(row => [row.name, row.name, row.sku || '—', row.category || '—', row.stock + ' ' + row.unit, row.threshold])
  }
  if (data && kind === 'credit') {
    headings = ['Customer', 'Outstanding']
    rows = data.customers.map(row => [row._id, row.name, inr(row.balancePaise)])
  }
  if (data && kind === 'supplier-credit') {
    headings = ['Supplier', 'Outstanding']
    rows = data.suppliers.map(row => [row._id, row.name, inr(row.balancePaise ?? 0)])
  }
  if (data && kind === 'best-selling') {
    headings = ['Product', 'Quantity sold', 'Stock unit']
    rows = data.best.map(row => [row.id, row.product, row.quantity, row.unit || '—'])
  }
  return <section className="panel content print-report">
    <div className="section-head"><h2>Business reports</h2><div className="business-actions no-print">
      <a className="secondary" href={api.getUri({ url: '/reports/' + kind + '.csv' + (snapshot ? '' : range) })}><Download size={16} /> CSV</a>
      <button className="secondary" onClick={() => window.print()} disabled={!data}><Printer size={16} /> Print</button></div></div>
    <div className="business-fields form no-print">
      <label>Report<select value={kind} onChange={event => { setKind(event.target.value); setOffset(0) }}>{Object.entries(reportKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {!snapshot && <label>Period<select value={period} onChange={event => { setPeriod(event.target.value); setOffset(0) }}>
        <option value="all">All recorded activity</option><option value="daily">Today</option><option value="weekly">This week</option><option value="monthly">This month</option><option value="custom">Custom range</option>
      </select></label>}
      {!snapshot && period === 'custom' && <><Field label="From" type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setOffset(0) }} />
        <Field label="To" type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setOffset(0) }} /></>}
    </div>
    <h3 className="report-name">{reportKinds[kind]}{data?.shop && <> · {data.shop}</>}</h3>
    <p>{snapshot ? 'Current balances and stock' : range ? range.slice(1).replaceAll('&', ' · ').replace('from=', 'From ').replace('to=', 'To ') : 'All recorded activity'}</p>
    <Notice resource={report} />
    {data && kind === 'profit-loss' && data.total.unknownSales > 0 && <p className="empty">{data.total.unknownSales} sales have missing historical cost. Full cost and profit totals are unavailable for this range.</p>}
    {data && <Table headings={headings} rows={rows} />}
    {type && <div className="no-print"><Pager offset={offset} resource={report} onChange={setOffset} /></div>}
  </section>
}

export function ProductFields({ item }) {
  return <>
    <Field label="Product name" name="name" maxLength="160" required defaultValue={item?.name} />
    <div className="business-fields"><Field label="SKU" name="sku" maxLength="160" defaultValue={item?.sku} />
      <Field label="Category" name="category" maxLength="160" defaultValue={item?.category} /></div>
    <div className="business-fields">
      <Field label="Stock unit" name="unit" list="stock-units" maxLength="160" required defaultValue={item?.unit} />
      <datalist id="stock-units">{['kg', 'g', 'litre', 'ml', 'piece', 'packet', 'box', 'dozen', 'metre'].map(unit => <option key={unit} value={unit} />)}</datalist>
      <Field label="Stock quantity" name="stock" type="number" min="0" step=".001" required defaultValue={item?.stock ?? 0} />
      <Field label="Low-stock threshold" name="threshold" type="number" min="0" step=".001" required defaultValue={item?.threshold ?? 0} />
    </div>
    <div className="business-fields">
      <Field label="Average unit cost (₹)" name="costPrice" type="number" min="0" step=".01" defaultValue={item?.averageCostPaise == null ? '' : (item.averageCostPaise / 100).toFixed(2)} />
      <Field label="Selling price (₹)" name="sellingPrice" type="number" min="0" step=".01" defaultValue={item?.sellingPricePaise == null ? '' : item.sellingPricePaise / 100} />
    </div>
  </>
}
