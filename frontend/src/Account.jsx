import { useEffect, useState } from 'react'
import { AudioLines, Download, KeyRound, Users } from 'lucide-react'

const errors = error => error.response?.data?.message || 'The shop service is unavailable. Try again.'
const accountChanged = 'dukaanvoice-account-changed'
function announceAccountChange() {
  try { localStorage.setItem(accountChanged, crypto.randomUUID()) }
  catch { /* Workspace requests also validate the current shop server-side. */ }
}
const capabilities = ['billing', 'inventory', 'transactions']
const can = (user, ...permissions) => user.role === 'owner' || permissions.some(permission => user.permissions.includes(permission))

function PasswordForm({ api, account, onAccount }) {
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState('')
  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    setFeedback('')
    setFailure('')
    try {
      const { data } = await api.post('/auth/password', Object.fromEntries(new FormData(form)))
      form.reset()
      onAccount(data)
      setFeedback('Password changed.')
    } catch (error) {
      setFailure(errors(error))
    } finally { setBusy(false) }
  }
  return <section className="panel content">
    <div className="setting-title"><KeyRound size={17} /><h2>Change password</h2></div>
    {account.user.mustChange && <p>Set a new password before accessing your shop.</p>}
    <form className="form" onSubmit={submit}>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength="12" maxLength="72" required /></label>
      {failure && <p role="alert" className="error">{failure}</p>}
      {feedback && <p role="status">{feedback}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  </section>
}

export function AccountGate({ api, children }) {
  const [account, setAccount] = useState(undefined)
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [restart, setRestart] = useState(0)
  const shopId = account?.shop.id

  useEffect(() => {
    if (!shopId) return
    const interceptor = api.interceptors.request.use(config => {
      config.headers.set('X-DukaanVoice-Shop', shopId)
      return config
    })
    return () => api.interceptors.request.eject(interceptor)
  }, [api, shopId])

  useEffect(() => {
    const controller = new AbortController()
    api.get('/auth/session', { signal: controller.signal }).then(({ data }) => {
      setAccount(data)
    }).catch(error => {
      if (controller.signal.aborted) return
      setAccount(null)
      if (error.response?.status !== 401) setFailure(errors(error))
    })
    const interceptor = api.interceptors.response.use(value => value, error => {
      if (error.response?.status === 401 && /sign in|session has expired/i.test(error.response.data?.message ?? '')) {
        setAccount(null)
      } else if (error.response?.status === 409 && error.response.data?.message === 'Shop session changed. Reopen the workspace.') {
        setAccount(undefined)
        setRestart(value => value + 1)
      }
      return Promise.reject(error)
    })
    function checkRestoredPage(event) {
      if (!event.persisted) return
      setAccount(undefined)
      setRestart(value => value + 1)
    }
    function syncAccount(event) {
      if (event.key !== accountChanged) return
      setAccount(undefined)
      setRestart(value => value + 1)
    }
    window.addEventListener('storage', syncAccount)
    window.addEventListener('pageshow', checkRestoredPage)
    return () => {
      controller.abort()
      api.interceptors.response.eject(interceptor)
      window.removeEventListener('pageshow', checkRestoredPage)
      window.removeEventListener('storage', syncAccount)
    }
  }, [api, restart])

  async function enter(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      const { data } = await api.post(register ? '/auth/register' : '/auth/login', Object.fromEntries(new FormData(event.currentTarget)))
      setAccount(data)
      setRegister(false)
      announceAccountChange()
    } catch (error) {
      setFailure(errors(error))
    } finally { setBusy(false) }
  }

  async function logout() {
    try {
      await api.post('/auth/logout', {})
      setAccount(null)
      announceAccountChange()
    } catch (error) {
      if (error.response?.status === 401) setAccount(null)
      else setFailure(errors(error))
    }
  }

  if (account && !account.user.mustChange) return <>{children(account, setAccount, logout)}
    {failure && <div className="notifications" role="alert"><div className="toast">{failure}<button className="secondary" onClick={() => setFailure('')}>Dismiss</button></div></div>}
  </>
  return <main className="account-page">
    <div className="account-brand"><AudioLines size={24} /><strong>DukaanVoice</strong></div>
    {account === undefined ? <p role="status">Checking your session…</p> : account?.user.mustChange ? <>
      <PasswordForm api={api} account={account} onAccount={setAccount} />
      <button className="secondary" onClick={logout}>Sign out</button>
    </> : <section className="panel content account-card">
      <h1>{register ? 'Create your shop' : 'Sign in to your shop'}</h1>
      <p>{register ? 'Set up your workspace and manage your shop in one place.' : 'Use your shop account to access DukaanVoice.'}</p>
      <form className="form" key={String(register)} onSubmit={enter}>
        {register && <>
          <label>Shop name<input name="shopName" maxLength="160" required /></label>
          <label>Owner name<input name="ownerName" autoComplete="name" maxLength="160" required /></label>
        </>}
        <label>Email<input name="email" type="email" autoComplete="username" maxLength="254" required /></label>
        <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} maxLength="72" /></label>
        {register && <small>Use at least 12 characters. You can finish your business profile in Settings.</small>}
        {failure && <p className="error" role="alert">{failure}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create shop' : 'Sign in'}</button>
      </form>
      <div className="account-options business-actions">
        <button className="secondary" onClick={() => { setRegister(value => !value); setFailure('') }}>{register ? 'Use an existing account' : 'Create a shop'}</button>
        {failure && <button className="text-button" onClick={() => { setFailure(''); setRestart(value => value + 1) }}>Check connection</button>}
      </div>
    </section>}
  </main>
}

function ShopProfile({ api, account, onAccount }) {
  const [logo, setLogo] = useState(account.shop.logo ?? '')
  const [busy, setBusy] = useState(false)
  const [readingLogo, setReadingLogo] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const shop = account.shop
  function fileChanged(event) {
    const file = event.target.files[0]
    if (!file) return
    setFailure('')
    if (file.size > 130000 || !['image/png', 'image/jpeg'].includes(file.type)) {
      setFailure('Choose a PNG or JPEG image under 130 KB.')
      return
    }
    const reader = new FileReader()
    setReadingLogo(true)
    reader.onload = () => { setLogo(reader.result); setReadingLogo(false) }
    reader.onerror = () => { setFailure('Could not read the logo.'); setReadingLogo(false) }
    reader.readAsDataURL(file)
  }
  async function save(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    const input = form.taxRates.trim()
    const taxRates = input ? input.split(',').map(value => {
      const rate = value.trim()
      return /^\d{1,3}(?:\.\d{1,2})?$/.test(rate) ? Math.round(Number(rate) * 100) : NaN
    }) : []
    if (taxRates.some(rate => !Number.isFinite(rate) || rate > 10000)) {
      setFailure('Enter comma-separated tax percentages from 0 to 100.')
      return
    }
    setBusy(true)
    setFailure('')
    setNotice('')
    try {
      const { data } = await api.put('/shop', { ...form, invoiceStart: Number(form.invoiceStart), taxRates, logo })
      onAccount({ ...account, shop: data })
      setNotice('Shop settings saved.')
    } catch (error) { setFailure(errors(error)) }
    finally { setBusy(false) }
  }
  return <section className="panel content admin-card">
    <h2>Shop profile</h2><p>These details appear on invoices and business reports.</p>
    <form className="form" onSubmit={save}>
      <div className="business-fields">
        <label>Shop name<input name="name" defaultValue={shop.name} maxLength="160" required /></label>
        <label>Owner name<input name="ownerName" defaultValue={shop.ownerName} maxLength="160" required /></label>
        <label>Contact details<input name="contact" defaultValue={shop.contact} maxLength="160" /></label>
        <label>GSTIN (optional)<input name="gstin" defaultValue={shop.gstin} maxLength="15" /></label>
        <label>Preferred language<select name="language" defaultValue={shop.language}><option value="en-IN">English</option><option value="hi-IN">हिंदी</option></select></label>
        <label>Invoice prefix<input name="invoicePrefix" defaultValue={shop.invoicePrefix} pattern="[A-Za-z0-9]{1,12}" required /></label>
        <label>Invoice numbering floor<input name="invoiceStart" defaultValue={shop.invoiceStart} type="number" min="1" max="99999999" required /></label>
        <label>Optional tax rates (%)<input name="taxRates" defaultValue={shop.taxRates.map(rate => rate / 100).join(', ')} placeholder="5, 12, 18" /></label>
      </div>
      <label>Business address<textarea name="address" rows="2" defaultValue={shop.address} maxLength="400" /></label>
      <label>Shop logo<input type="file" accept="image/png,image/jpeg" onChange={fileChanged} /></label>
      {logo && <div className="business-actions"><img className="shop-logo-preview" src={logo} alt="Shop logo" /><button type="button" className="secondary" onClick={() => setLogo('')}>Remove logo</button></div>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="primary" disabled={busy || readingLogo}>Save shop settings</button>
    </form>
  </section>
}

function EmployeeForm({ employee, save, busy }) {
  return <form className="form" onSubmit={event => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    save(employee, { ...Object.fromEntries(values), permissions: values.getAll('capabilities'), disabled: values.has('disabled') }, event.currentTarget)
  }}>
    {employee ? <strong>{employee.name} · {employee.email}</strong> : <div className="business-fields">
      <label>Employee name<input name="name" maxLength="160" required /></label>
      <label>Employee email<input name="email" type="email" maxLength="254" required /></label>
      <label>Temporary password<input name="password" type="password" autoComplete="new-password" minLength="12" maxLength="72" required /></label>
    </div>}
    <fieldset className="permission-list"><legend>Permissions</legend>
      {capabilities.map(permission => <label key={permission}><input type="checkbox" name="capabilities" value={permission} defaultChecked={employee?.permissions.includes(permission)} />{permission}</label>)}
      {employee && <label><input type="checkbox" name="disabled" defaultChecked={employee.disabled} />Disabled</label>}
    </fieldset>
    <button className={employee ? 'secondary' : 'primary'} disabled={busy}>{employee ? 'Update access' : 'Create employee'}</button>
  </form>
}

function Employees({ api }) {
  const [employees, setEmployees] = useState(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [failure, setFailure] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    api.get('/employees', { signal: controller.signal }).then(({ data }) => setEmployees(data)).catch(error => {
      if (!controller.signal.aborted) setFailure(errors(error))
    })
    return () => controller.abort()
  }, [api])
  async function save(employee, fields, form) {
    setBusy(true)
    setFeedback('')
    setFailure('')
    try {
      const { data } = employee ? await api.put('/employees/' + employee.id, fields) : await api.post('/employees', fields)
      setEmployees(rows => employee ? (rows ?? []).map(row => row.id === data.id ? data : row) : [...(rows ?? []), data])
      if (!employee) form.reset()
      setFeedback(employee ? 'Employee access updated.' : 'Employee created. Share the temporary password securely.')
    } catch (error) { setFailure(errors(error)) }
    finally { setBusy(false) }
  }
  return <section className="panel content admin-card">
    <div className="setting-title"><Users size={17} /><h2>Employees</h2></div>
    <p>Choose what each employee can use. Temporary passwords must be changed on first sign-in.</p>
    <EmployeeForm save={save} busy={busy} />
    {failure && <p className="error" role="alert">{failure}</p>}
    {feedback && <p role="status">{feedback}</p>}
    {employees?.map(row => <div key={row.id} className="employee-row"><EmployeeForm employee={row} save={save} busy={busy} /></div>)}
  </section>
}

function Backup({ api }) {
  const [audit, setAudit] = useState(null)
  const [failure, setFailure] = useState('')
  async function showAudit() {
    try { setAudit((await api.get('/audit')).data); setFailure('') }
    catch (error) { setFailure(errors(error)) }
  }
  return <section className="panel content admin-card">
    <h2>Backup and audit</h2>
    <p>The export contains business records. Keep the file private.</p>
    <div className="business-actions form">
      <a className="secondary" href={api.getUri({ url: '/backup' })}><Download size={17} /> Export shop data</a>
      <button className="secondary" onClick={showAudit}>Show recent audit entries</button>
    </div>
    {failure && <p role="alert" className="error">{failure}</p>}
    {audit && <ul className="stock-list">{audit.map(row => <li key={row._id}><span>{row.action}</span><small>{new Date(row.time).toLocaleString('en-IN')}</small></li>)}</ul>}
  </section>
}

export function AccountSettings({ api, account, onAccount }) {
  return <div className="admin-settings">
    {can(account.user) && <><ShopProfile api={api} account={account} onAccount={onAccount} /><Employees api={api} /><Backup api={api} /></>}
    <PasswordForm api={api} account={account} onAccount={onAccount} />
  </div>
}
