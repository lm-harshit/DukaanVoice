import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { AccountGate, AccountSettings } from './Account.jsx'
import {
  Users, Truck, AlertTriangle, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, IndianRupee,
  LayoutDashboard, Moon, Package, Pencil, Plus, Receipt, Search,
  Settings, Store, Sun, Wallet, X, PanelLeftClose, PanelLeftOpen, AudioLines, ChevronRight, CalendarDays
} from 'lucide-react'
import { Billing, Profiles, StockMovements, BusinessReports, ProductFields, Pager } from './Business.jsx'
import Assistant from './assistant/Assistant.jsx'
import { productValues, summarize, chartDays, money, transactionTime } from './shop.js'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
  withCredentials: true,
  headers: { 'X-DukaanVoice-Request': '1' }
})

const pages = [
  ['Dashboard', LayoutDashboard, 'Sales, stock and recent activity at a glance.'],
  ['Inventory', Package, 'Track stock levels and update your product list.'],
  ['Transactions', Receipt, 'Find recorded sales, purchases and expenses.'],
  ['Billing', Receipt, 'Create invoices and review billing history.'],
  ['Customers', Users, 'Manage customers, purchases and Khata payments.'],
  ['Suppliers', Truck, 'Manage suppliers, stock purchases, and repayments.'],
  ['Reports', BarChart3, 'Review money coming in and going out.'],
  ['Voice assistant', AudioLines, 'Ask about your shop or prepare a transaction.'],
  ['Settings', Settings, 'Manage preferences on this device.']
]
const types = ['Sale', 'Purchase', 'Expense']
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

function Empty({ children }) {
  return <p className="empty">{children}</p>
}

function Metric({ icon: Icon, label, value, detail, tone = '', trend }) {
  const highest = Math.max(...(trend ?? []), 1)
  const showTrend = trend?.filter(Boolean).length >= 2
  return <article className="metric">
    <div className="metric-label"><Icon size={15} aria-hidden="true" /><span>{label}</span></div>
    <strong>{value}</strong>
    <div className="metric-foot"><small>{detail}</small>
      {showTrend && <span className={'spark ' + tone} aria-hidden="true">
        {trend.map((entry, index) => <i key={index} style={{ height: Math.max(8, entry / highest * 100) + '%' }} />)}
      </span>}
    </div>
  </article>
}

function Chart({ transactions }) {
  const [range, setRange] = useState(7)
  const [selected, setSelected] = useState(null)
  const days = chartDays(transactions, range)
  const active = days.find(day => day.key === selected) ?? days.at(-1)
  const max = Math.max(1, ...days.flatMap(day => [day.incoming, day.outgoing]))

  return <section className="panel content chart">
    <div className="section-head">
      <div><h2>Sales and spending</h2><p>Daily recorded activity, including credit sales</p></div>
      <select aria-label="Chart period" value={range} onChange={event => {
        setRange(Number(event.target.value))
        setSelected(null)
      }}>
        {[7, 14, 30].map(value => <option key={value} value={value}>Last {value} days</option>)}
      </select>
    </div>
    {days.some(day => day.incoming || day.outgoing) ? <>
      <div className="chart-summary" aria-live="polite">
        <strong>{active.label}</strong>
        <span><i />Sales {money(active.incoming)}</span>
        <span><i className="outgoing" />Spending {money(active.outgoing)}</span>
      </div>
      <div className="chart-grid"><div className="axis" aria-hidden="true"><span>{money(max)}</span><span>{money(max / 2)}</span><span>₹0</span></div><div className="plot" aria-label="Daily sales and spending">
        {days.map(day => <button key={day.key} type="button"
          aria-label={day.label + ', sales ' + money(day.incoming) + ', spending ' + money(day.outgoing)}
          title={day.label + ' · Sales ' + money(day.incoming) + ' · Spending ' + money(day.outgoing)}
          aria-pressed={active.key === day.key} onPointerEnter={event => { if (event.pointerType === "mouse") setSelected(day.key) }} onFocus={() => setSelected(day.key)} onClick={() => setSelected(day.key)}>
          <span className="bars" aria-hidden="true">
            <span style={{ height: 100 * day.incoming / max + '%' }} />
            <span className="outgoing" style={{ height: 100 * day.outgoing / max + '%' }} />
          </span>
          <small aria-hidden="true">{range === 7 || day === days[0] || day === days.at(-1) ? day.shortLabel : ' '}</small>
        </button>)}
      </div></div>
    </> : <Empty>No dated transactions in this period.</Empty>}
  </section>
}

function TransactionList({ items, compact = false }) {
  if (!items.length) return <Empty>No transactions to show.</Empty>
  return <div className={compact ? 'transaction-list compact' : 'transaction-list ledger'}>{!compact && <div className="ledger-header"><span>Transaction</span><span>Recorded</span><span>Amount</span></div>}{items.map((item, index) =>
    <article className="transaction" key={item._id ?? item.time + '-' + item.name + '-' + index}>
      <span className={'metric-icon ' + (item.type === 'Sale' ? '' : 'amber')}>
        {item.type === 'Sale' ? <ArrowDownLeft size={19} aria-hidden="true" /> : <ArrowUpRight size={19} aria-hidden="true" />}
      </span>
      <div className="transaction-name"><strong>{item.name}</strong><small>{compact ? transactionTime(item.time) : item.type}</small></div>{!compact && <time className="ledger-time">{transactionTime(item.time)}</time>}
      <div className="transaction-amount"><strong>{money(item.amount)}</strong>{compact && <small>{item.type}</small>}</div>
    </article>
  )}</div>
}

function Modal({ title, onClose, busy = false, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={event => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <div className="section-head">
      <h2 id="dialog-title">{title}</h2>
      <button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={20} /></button>
    </div>
    {children}
  </dialog>
}

function StockEditor({ editor, onClose, onSave, onArchive }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const existing = editor.item
  const [archive, setArchive] = useState(false)
  const request = useRef(null)
  async function submit(event) {
    event.preventDefault()
    const values = productValues(event.currentTarget, existing)
    const signature = JSON.stringify(values)
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
    setBusy(true)
    setError('')
    try {
      await onSave(existing, values, request.current.id)
      onClose()
    } catch (error) {
      setError(error.response?.data?.message || 'Could not save stock. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  async function archiveProduct() {
    setBusy(true)
    setError('')
    try {
      await onArchive(existing)
      onClose()
    } catch (error) {
      setError(error.response?.data?.message || 'Could not archive product.')
    } finally {
      setBusy(false)
    }
  }
  return <Modal title={existing ? 'Edit product' : 'Add product'} onClose={onClose} busy={busy}>
    <form className="form" onSubmit={submit}>
      <ProductFields item={existing} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button>
      {existing && (archive ? <div className="form">
        <p>Archive this product? Past transactions and stock movements remain available.</p>
        <button className="secondary" type="button" onClick={archiveProduct} disabled={busy}>Confirm archive</button>
      </div> : <button type="button" className="secondary" disabled={busy || existing.stock !== 0} onClick={() => setArchive(true)}>
        {existing.stock === 0 ? 'Archive product' : 'Set stock to zero to archive'}
      </button>)}
    </form>
  </Modal>
}

function Workspace({ account, onAccount, logout }) {
  const owner = account.user.role === 'owner'
  const permits = permission => owner || account.user.permissions.includes(permission)
  const financial = permits('transactions')
  const available = owner || account.user.permissions.length > 0
  const voice = financial || permits('billing')
  const access = page => ({
    Reports: owner, Customers: owner, Suppliers: owner, Billing: permits('billing'),
    Inventory: permits('inventory'), Transactions: financial, 'Voice assistant': voice
  })[page] !== false
  const [page, setPage] = useState('Dashboard')
  const [theme, setTheme] = useState(() => localStorage.getItem('dukaanvoice-theme') ||
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [toast, setToast] = useState(null)
  const [editor, setEditor] = useState(null)
  const [collapsed, setCollapsed] = useState(false)
  const [inventoryQuery, setInventoryQuery] = useState('')
  const [stockFilter, setStockFilter] = useState('all')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState('name')
  const [movementRevision, setMovementRevision] = useState(0)
  const [transactionQuery, setTransactionQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [historyOffset, setHistoryOffset] = useState(0)
  const [history, setHistory] = useState(null)
  const historyKey = new URLSearchParams({ offset: historyOffset, search: transactionQuery, type: typeFilter }).toString()
  const heading = useRef(null)
  useEffect(() => {
    if (!available) return
    const controller = new AbortController()
    api.get('/data', { signal: controller.signal }).then(response => {
      setData(response.data)
      setLoadError('')
    }).catch(error => {
      if (!axios.isCancel(error)) setLoadError(error.response?.data?.message || 'Could not connect to the shop API. Check the connection and try again.')
    })
    return () => controller.abort()
  }, [loadAttempt, available])
  useEffect(() => {
    if (page !== 'Transactions' || !financial) return
    const controller = new AbortController()
    api.get('/transactions?' + historyKey, { signal: controller.signal }).then(response => {
      setHistory({ key: historyKey, rows: response.data, next: Number(response.headers['x-next-offset']) || null })
    }).catch(error => {
      if (!controller.signal.aborted) setHistory({ key: historyKey, rows: [], error: error.response?.data?.message || 'Could not load transactions.' })
    })
    return () => controller.abort()
  }, [page, financial, historyKey, loadAttempt])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('dukaanvoice-theme', theme)
  }, [theme])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  function navigate(next) {
    if (!access(next)) return
    setPage(next)
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true })
      document.querySelector('nav button[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    window.scrollTo(0, 0)
  }

  function refreshInventory(items) {
    setData(current => ({ ...current, inventory: items }))
    setMovementRevision(revision => revision + 1)
  }

  function refreshBusiness(items) {
    refreshInventory(items)
    setLoadAttempt(attempt => attempt + 1)
  }

  async function saveStock(existing, values, id) {
    const request = { headers: { 'Idempotency-Key': id } }
    const response = existing
      ? await api.put('/inventory/' + encodeURIComponent(existing.name), values, request)
      : await api.post('/inventory', values, request)
    refreshInventory(response.data.inventory)
    setToast({ message: existing ? 'Product updated.' : 'Product added.' })
  }

  async function archiveProduct(item) {
    const { data: result } = await api.delete('/inventory/' + encodeURIComponent(item.name), { headers: { 'Idempotency-Key': crypto.randomUUID() } })
    refreshInventory(result.inventory)
    setToast({ message: 'Product archived.' })
  }

  function assistantSaved(result) {
    if (result.inventory) refreshBusiness(result.inventory)
    setToast({ message: 'Transaction saved.' })
  }

  const { inventory, transactions } = data ?? { inventory: [], transactions: [] }
  const low = inventory.filter(item => item.stock <= item.threshold)
  const { sales, purchases, expenses, orders, count } = data?.totals ?? summarize(transactions)
  const analytics = data?.analytics ?? transactions
  const categories = [...new Set(inventory.map(item => item.category).filter(Boolean))].sort()
  const visibleInventory = inventory.filter(item =>
    [item.name, item.sku, item.category].join(' ').toLowerCase().includes(inventoryQuery.trim().toLowerCase()) &&
    (!category || item.category === category) &&
    (stockFilter === 'all' || (stockFilter === 'out' && item.stock === 0) ||
      (stockFilter === 'low' && item.stock <= item.threshold) || (stockFilter === 'healthy' && item.stock > item.threshold))
  ).sort((left, right) => sort === 'name' ? left.name.localeCompare(right.name) : sort === 'stock' ? left.stock - right.stock : (right.sellingPricePaise ?? -1) - (left.sellingPricePaise ?? -1))
  const currentHistory = history?.key === historyKey ? history : null
  const dark = theme === 'dark'
  const trends = chartDays(analytics, 7)

  return <div className={'workspace ' + (collapsed ? 'collapsed' : '')}>
    <a className="skip" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="brand"><span><AudioLines size={23} /></span><strong>DukaanVoice</strong></div>
      <nav aria-label="Main navigation">
        {pages.filter(([name]) => access(name)).map(([name, Icon]) => <button key={name} aria-current={page === name ? 'page' : undefined}
          title={name} aria-label={name} onClick={() => navigate(name)}><Icon size={19} aria-hidden="true" /><span>{name}</span></button>)}
      </nav>
      <button className="side-theme collapse-toggle" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>
        {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Collapse sidebar</span>
      </button>
    </aside>

    <main id="main" tabIndex={-1}>
      <header className="topbar">
        <span className="breadcrumb"><Store size={16} aria-hidden="true" /> <span className="shop-context">{account.shop.name}</span> <ChevronRight size={13} /> <strong>{page}</strong></span>
        <div className="top-actions">
          {voice && <button className="top-voice secondary" aria-label="Open voice assistant" onClick={() => navigate('Voice assistant')}><AudioLines size={17} /><span>Voice assistant</span></button>}
          <button className="secondary sign-out" onClick={logout}>Sign out</button>
        <button className="icon-button" onClick={() => setTheme(dark ? 'light' : 'dark')}
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
        </div>
      </header>
      <div className="main-content">
        <header className="page-head">
          <div><h1 ref={heading} tabIndex={-1}>{page}</h1><p>{pages.find(([name]) => name === page)[2]}</p></div>
          {page === 'Inventory' && data && <button className="primary" onClick={() => setEditor({})}><Plus size={18} /> Add product</button>}
        </header>
        {page === 'Voice assistant' ? <>
          {loadError && <div className="panel content"><p className="error" role="alert">{loadError}</p><button className="secondary" onClick={() => { setLoadError(''); setLoadAttempt(attempt => attempt + 1) }}>Try again</button></div>}
          <Assistant api={api} inventory={inventory} preferredLanguage={account.shop.language} taxRates={account.shop.taxRates} onSaved={assistantSaved} ready={Boolean(data)} />
        </> : page === 'Settings' ? <><div className="settings"><section className="panel content">
          <div className="setting-title"><Sun size={19} /><h2>Appearance</h2></div>
          <p>Choose a theme for this device.</p>
          <label>Color theme<select value={theme} onChange={event => setTheme(event.target.value)}>
            <option value="light">Light</option><option value="dark">Dark</option>
          </select></label>
          </section><section className="panel content">
          <div className="setting-title"><AudioLines size={19} /><h2>Speech recognition</h2></div>
          <p>Select Hindi or Indian English in the assistant. Typed commands are available in Hindi, English and Hinglish.</p>
          {voice && <button className="secondary settings-action" onClick={() => navigate("Voice assistant")}>Open voice assistant <ArrowRight size={16} /></button>}
        </section></div><AccountSettings api={api} account={account} onAccount={onAccount} /></> : !available ? <section className="panel content"><h2>Shop access pending</h2><p>Ask the shop owner to enable billing, inventory, or transactions for your account.</p></section> : loadError ? <section className="panel content">
          <p className="error" role="alert">{loadError}</p>
          <button className="secondary" onClick={() => {
            setLoadError('')
            setLoadAttempt(attempt => attempt + 1)
          }}>Try again</button>
        </section> : !data ? <section aria-busy="true" aria-label="Loading shop data" className="skeletons">
          {[0, 1, 2, 3].map(index => <div key={index} className="panel skeleton" />)}
          <div className="panel skeleton wide" />
        </section> : <>
          {page === 'Dashboard' && <>
            <section className="panel overview" aria-label="Business overview">
              <div className="section-head overview-head">
                <div><h2>Business overview</h2><p>All-time totals · bars show the last 7 days</p></div>
                <span className="date-stamp"><CalendarDays size={15} />{new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}</span>
              </div>
              <div className={financial ? 'metrics' : 'metrics single-metric'}>
                {financial && <><Metric icon={IndianRupee} label="Sales" value={money(sales)} detail={orders + ' sales'} trend={trends.map(day => day.incoming)} />
                <Metric icon={Package} label="Purchases" value={money(purchases)} detail="All recorded purchases" trend={trends.map(day => day.purchases)} tone="amber" />
                <Metric icon={Wallet} label="Expenses" value={money(expenses)} detail="All recorded expenses" trend={trends.map(day => day.expenses)} tone="amber" />
                <Metric icon={Receipt} label="Transactions" value={count ?? transactions.length} detail="All recorded types" /></>}
                <Metric icon={AlertTriangle} label="Low stock" value={low.length} detail={'of ' + inventory.length + ' products'} />
              </div>
            </section>
            <div className={financial ? 'dashboard-grid' : 'dashboard-grid restricted-dashboard'}>
              {financial && <Chart transactions={analytics} />}
              <div className="dashboard-side"><section className="panel content">
                <div className="section-head"><h2>Stock watch</h2>{access("Inventory") && <button className="text-button" onClick={() => {
                  setInventoryQuery('')
                  setStockFilter('low')
                  navigate('Inventory')
                }}>View stock <ArrowRight size={15} /></button>}</div>
                {low.length ? <ul className="stock-list">{low.slice(0, 5).map(item =>
                  <li key={item.name}><strong>{item.name}</strong><span className="pill amber">{number.format(item.stock)} {item.unit} left</span></li>
                )}</ul> : <Empty>No products are low on stock.</Empty>}
              </section>
              <section className="panel content quick-actions"><h2>Quick actions</h2>{voice && <button className="secondary" onClick={() => navigate('Voice assistant')}><AudioLines size={17} /> Record transaction <ChevronRight size={15} /></button>}{access("Inventory") && <button className="secondary" onClick={() => setEditor({})}><Plus size={17} /> Add product <ChevronRight size={15} /></button>}</section></div>
            </div>
            {financial && <section className="panel content">
              <div className="section-head"><h2>Recent transactions</h2><button className="text-button" onClick={() => {
                setTypeFilter('all')
                setTransactionQuery('')
                setHistoryOffset(0)
                navigate('Transactions')
              }}>View all <ArrowRight size={15} /></button></div>
              <TransactionList items={transactions.slice(0, 5)} compact />
            </section>}
          </>}
          {page === 'Billing' && <Billing api={api} inventory={inventory} taxRates={account.shop.taxRates} onInventory={refreshBusiness} />}
          {page === 'Customers' && <Profiles key="customers" api={api} kind="customers" inventory={inventory} onInventory={refreshBusiness} />}
          {page === 'Suppliers' && <Profiles key="suppliers" api={api} kind="suppliers" inventory={inventory} onInventory={refreshBusiness} />}
          {page === 'Inventory' && <><section className="panel content">
            <div className="section-head filters">
              <div className="search"><Search size={18} aria-hidden="true" /><input aria-label="Search products" placeholder="Search products" value={inventoryQuery} onChange={event => setInventoryQuery(event.target.value)} /></div>
              <select aria-label="Stock status" value={stockFilter} onChange={event => setStockFilter(event.target.value)}>
                <option value="all">All stock statuses</option><option value="low">Low or out of stock</option><option value="out">Out of stock</option><option value="healthy">Healthy stock</option>
              </select>
              <select aria-label="Product category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}</select>
              <select aria-label="Sort products" value={sort} onChange={event => setSort(event.target.value)}><option value="name">Sort by name</option><option value="stock">Lowest stock first</option><option value="price">Highest price first</option></select>
            </div>
            <p className="result-count" role="status">{visibleInventory.length} of {inventory.length} products</p>
            {visibleInventory.length ? <div className="table-wrap inventory-table" tabIndex={0} role="region" aria-label="Inventory"><table>
              <thead><tr>{['Product', 'Stock', 'Threshold', 'Avg. cost', 'Price', 'Status', 'Action'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>{visibleInventory.map(item => <tr key={item.name}>
                <th scope="row">{item.name}<small>{[item.sku, item.category].filter(Boolean).join(" · ")}</small></th>
                <td>{number.format(item.stock)} {item.unit}</td><td>{number.format(item.threshold)} {item.unit}</td>
                <td>{item.averageCostPaise == null ? "—" : money(item.averageCostPaise / 100)}</td><td>{item.sellingPricePaise == null ? "—" : money(item.sellingPricePaise / 100)}</td>
                <td><span className={'pill ' + (item.stock <= item.threshold ? 'amber' : '')}>{item.stock === 0 ? 'Out of stock' : item.stock <= item.threshold ? 'Low stock' : 'In stock'}</span></td>
                <td><button className="icon-button" aria-label={'Update stock for ' + item.name} onClick={() => setEditor({ item })}><Pencil size={17} /></button></td>
              </tr>)}</tbody>
            </table></div> : <Empty>{inventory.length ? 'No products match your filters.' : 'Add your first product to start tracking stock.'}</Empty>}
          </section><StockMovements api={api} revision={movementRevision} /></>}
          {page === 'Transactions' && <section className="panel content">
            <div className="section-head filters">
              <div className="search"><Search size={18} aria-hidden="true" /><input aria-label="Search transactions" placeholder="Search transactions" value={transactionQuery} onChange={event => { setTransactionQuery(event.target.value); setHistoryOffset(0) }} /></div>
              <select aria-label="Transaction type" value={typeFilter} onChange={event => { setTypeFilter(event.target.value); setHistoryOffset(0) }}>
                <option value="all">All types</option>{types.map(type => <option key={type}>{type}</option>)}
              </select>
            </div>
            {currentHistory?.error ? <p className="error" role="alert">{currentHistory.error}</p>
              : currentHistory ? <TransactionList items={currentHistory.rows} /> : <Empty>Loading transactions…</Empty>}
            <Pager offset={historyOffset} resource={currentHistory ?? {}} onChange={setHistoryOffset} />
          </section>}
          {page === 'Reports' && <><BusinessReports api={api} /><Chart transactions={analytics} /></>}
        </>}
      </div>
    </main>
    {editor && <StockEditor editor={editor} onClose={() => setEditor(null)} onSave={saveStock} onArchive={archiveProduct} />}
    <div className="notifications" role="status">{toast && <div className="toast">{toast.message}
      <button className="icon-button" aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={16} /></button>
    </div>}</div>
  </div>
}

export default function App() {
  return <AccountGate api={api}>{(account, onAccount, logout) =>
    <Workspace key={account.user.id} account={account} onAccount={onAccount} logout={logout} />}
  </AccountGate>
}
