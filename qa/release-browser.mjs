import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const host = new URL(process.env.DUKAANVOICE_QA_URL || 'http://localhost:3018')
const local = ['localhost', '127.0.0.1'].includes(host.hostname)
const staging = host.origin === 'https://dukaanvoice-v2.vercel.app' && process.env.DUKAANVOICE_LIVE_STAGING_TEST === '1'
assert.ok(local || staging, 'Browser QA requires loopback or explicit opt-in for the approved V2 staging origin')
assert.equal((await fetch(new URL('/api/health', host))).status, 200)
const folder = process.env.DUKAANVOICE_QA_ARTIFACTS || join(tmpdir(), 'DukaanVoice-Release-QA-Screenshots')
await mkdir(folder, { recursive: true })
const profile = await mkdtemp(join(tmpdir(), 'dukaanvoice-release-browser-'))
const port = await new Promise((resolve, reject) => {
  const listener = createServer().once('error', reject)
  listener.listen(0, '127.0.0.1', () => {
    const value = listener.address().port
    listener.close(() => resolve(value))
  })
})
const executable = process.env.DUKAANVOICE_BROWSER ||
  (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'chromium')
const browser = spawn(executable, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: 'ignore' })
let launchError
browser.on('error', cause => { launchError = cause })
let ws
let checking = ''
const errors = []
const pause = (ms = 90) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check, description) {
  let cause
  for (let attempt = 0; attempt < 145; attempt++) {
    try { const result = await check(); if (result) return result } catch (error) { cause = error }
    await pause()
  }
  throw Error('Expected ' + description + ' during ' + checking, { cause })
}

try {
  const page = await until(async () => {
    if (launchError) throw launchError
    return (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(item => item.type === 'page')
  }, 'browser launch')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let id = 0
  const waiting = new Map()
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text)
    if (!message.id) return
    const event = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.error) event.reject(Error(message.error.message))
    else event.resolve(message.result)
  }
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async expression => {
    const response = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (response.exceptionDetails) throw Error(response.result.description ?? response.exceptionDetails.text)
    return response.result.value
  }
  const waitText = value => until(() => evaluate('document.body.innerText.includes(' + JSON.stringify(value) + ')'), value)
  const click = (selector, text) => evaluate('(()=>{const button=[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(value=>value.textContent.trim()===' + JSON.stringify(text) + ');if(!button||button.disabled)throw Error("Button unavailable");button.click()})()')
  const control = (expression, value) => evaluate('(()=>{const el=' + expression + ';const proto=Object.getPrototypeOf(el);Object.getOwnPropertyDescriptor(proto,"value").set.call(el,' + JSON.stringify(value) + ');el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}));})()')
  const field = (name, value, scope = 'document') => control(scope + '.querySelector(' + JSON.stringify('[name="' + name + '"]') + ')', value)
  const choose = (label, value) => control('[...document.querySelectorAll("label")].find(el=>el.firstChild?.textContent.trim()===' + JSON.stringify(label) + ').querySelector("select")', value)
  const goto = async label => {
    await evaluate('(()=>{const tab=document.querySelector(' + JSON.stringify('nav button[aria-label="' + label + '"]') + ');tab.scrollIntoView({block:"nearest",inline:"nearest"});tab.click()})()')
    await until(() => evaluate('document.querySelector("h1").textContent===' + JSON.stringify(label)), label)
  }
  const get = async route => {
    const result = await evaluate('fetch(' + JSON.stringify('/api' + route) + ').then(async response=>({status:response.status, data:await response.json()}))')
    return result
  }
  async function capture(mode, label) {
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), mode + ' viewport overflow on ' + label)
    const result = await cdp('Page.captureScreenshot', { format: 'png' })
    await writeFile(join(folder, mode + '-' + label + '.png'), Buffer.from(result.data, 'base64'))
  }
  const employeeCard = '[...document.querySelectorAll(".admin-card")].find(el=>el.innerText.includes("Create employee"))'
  const profile = async (kind, name) => {
    await click('.section-head button', 'Add ' + kind)
    await field('name', name, 'document.querySelector("dialog")')
    await click('dialog form button', 'Save profile')
    await waitText(name)
    await waitText('Edit ' + kind)
  }
  const say = async value => {
    await control('document.querySelector(".assistant-composer textarea")', value)
    await evaluate('document.querySelector("button[aria-label=\\"Send command\\"]").click()')
  }

  await cdp('Runtime.enable')
  await cdp('Page.enable')
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: [
    'window.SpeechRecognition = class {',
    'start() { setTimeout(()=>{this.onerror?.({error:"not-allowed"});this.onend?.()},25) }',
    'stop() { this.onend?.() }',
    'abort() { this.onend?.() }',
    '}'
  ].join('\n') })
  const selectedViewport = process.env.DUKAANVOICE_QA_VIEWPORT
  assert.ok(!selectedViewport || ['desktop', 'mobile'].includes(selectedViewport))
  const reportFile = join(folder, 'results.json')
  const results = selectedViewport ? JSON.parse(await readFile(reportFile,'utf8').catch(() => '{}')) : {}
  for (const [mode, width, height] of [['desktop',1440,960], ['mobile',390,844]]) {
    if (selectedViewport && mode !== selectedViewport) continue
    checking = mode + ' registration'
    const password = randomUUID()
    const employeePassword = randomUUID()
    const temporaryPassword = randomUUID()
    const tag = randomUUID().slice(0,8)
    const email = 'release-owner-' + tag + '@example.test'
    const employeeEmail = 'release-employee-' + tag + '@example.test'
    const shopName = mode === 'mobile' ? 'Neighbourhood Grocery and Provisions Shop' : 'Neighbourhood Grocery'
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: mode === 'mobile' })
    await cdp('Page.navigate', { url: host.href })
    await waitText('Sign in to your shop')
    assert.equal((await get('/data')).status, 401)
    await capture(mode,'sign-in')
    await click('.account-card button','Create a shop')
    await waitText('Create your shop')
    await capture(mode,'registration')
    await field('shopName',shopName)
    await field('ownerName','Sample proprietor')
    await field('email',email)
    await field('password',password)
    await click('.account-card form button','Create shop')
    await waitText('Stock watch')
    await capture(mode,'dashboard')
    checking = mode + ' settings and inventory'
    await goto('Settings')
    await field('invoicePrefix','QA')
    await field('invoiceStart','11')
    await field('taxRates','18')
    await field('contact','Sample market')
    await click('.admin-card form button','Save shop settings')
    await waitText('Shop settings saved.')
    await capture(mode,'settings')
    await goto('Inventory')
    for (const [name, unit, sku, price, cost] of [['चावल','kg','R-01',80,50],['Masala tea','packet','T-01',60,30]]) {
      await click('.page-head button','Add product')
      const scope='document.querySelector("dialog")'
      for (const [key,value] of Object.entries({ name, sku, unit, stock:'10', threshold:'2', sellingPrice:String(price), costPrice:String(cost) })) await field(key,value,scope)
      await click('dialog form button','Save product')
      await waitText(name)
      await until(() => evaluate('!document.querySelector("dialog[open]")'), 'product dialog close')
    }
    await capture(mode,'inventory')
    checking = mode + ' supplier purchase'
    await goto('Suppliers')
    await profile('supplier','Meera Wholesale')
    await field('product','चावल')
    await field('unit','kg')
    await field('quantity','4')
    await field('amount','240')
    await click('form button','Record purchase')
    await until(async () => (await get('/inventory')).data.find(item=>item.name==='चावल').stock===14,'supplier purchase stock')
    await waitText('₹240.00')
    await capture(mode,'suppliers')
    checking = mode + ' customer and voice cash sale'
    await goto('Customers')
    await profile('customer','Anjali Mehta')
    await profile('customer','Anjali Sharma')
    await goto('Voice assistant')
    await waitText('Shop conversation')
    await until(() => evaluate('document.querySelector(".assistant-feedback").textContent.trim()===""'),'assistant ready')
    await evaluate('document.querySelector("button[aria-label=\\"Start microphone\\"]").click()')
    await waitText('Microphone permission was denied.')
    await say('Sell two kilos of rice in cash')
    await waitText('Total ₹160.00')
    assert.equal((await get('/invoices')).data.length,0)
    await say('Confirm')
    assert.equal((await get('/invoices')).data.length,0)
    if (mode === 'mobile') await click('.assistant-entry button','Open transaction preview')
    await capture(mode,'voice-preview')
    await click('.assistant-review button','Confirm and save')
    await waitText('QA-000011')
    checking = mode + ' two-product GST invoice'
    await goto('Billing')
    await waitText('QA-000011')
    await control('document.querySelector("form.business-form .business-fields select")','चावल')
    await control('document.querySelector("form.business-form .business-fields select")','Masala tea')
    await control('document.querySelectorAll(".invoice-line input[type=number]")[2]','2')
    await control('[...document.querySelectorAll("label")].find(el=>el.firstChild?.textContent.trim()==="Discount (₹)").querySelector("input")','10')
    await choose('GST rate','1800')
    await waitText('₹224.20')
    await capture(mode,'billing')
    await click('form.business-form button','Confirm invoice')
    await waitText('QA-000012 saved')
    const invoices = (await get('/invoices')).data
    const two = invoices.find(item=>item.number==='QA-000012')
    assert.deepEqual([two.lines.length,two.taxablePaise,two.taxPaise,two.totalPaise],[2,19000,3420,22420])
    const pdf = await evaluate('fetch("/api/invoices/' + two._id + '/pdf").then(async r=>({type:r.headers.get("content-type"),head:(await r.text()).slice(0,5)}))')
    assert.deepEqual(pdf,{type:'application/pdf',head:'%PDF-'})
    checking = mode + ' credit sale and repayment'
    await goto('Voice assistant')
    await waitText('Shop conversation')
    await until(() => evaluate('document.querySelector(".assistant-feedback").textContent.trim()===""'),'assistant ready')
    await say('Ek packet chai becha')
    await waitText('Which payment method')
    await say('Credit')
    await waitText('Which customer?')
    await say('Anjali')
    await waitText('Anjali Mehta / Anjali Sharma')
    await say('Anjali Mehta')
    await say('Make it two packets')
    await waitText('Total ₹120.00')
    await say('Make it one packet')
    await waitText('Total ₹60.00')
    assert.equal((await get('/invoices')).data.length,2)
    await click('.assistant-review button','Confirm and save')
    await waitText('QA-000013')
    await say('आज की बिक्री बताओ')
    await waitText('Sales revenue')
    await waitText('₹410.00')
    await goto('Customers')
    await waitText('Anjali Mehta')
    await evaluate('[...document.querySelectorAll(".profile-list tbody tr")].find(row=>row.textContent.includes("Anjali Mehta")).querySelector("button").click()')
    await waitText('Record repayment')
    await field('amount','20')
    await click('form button','Record repayment')
    await until(async () => (await get('/customers')).data.find(row=>row.name==='Anjali Mehta').balancePaise===4000,'partial repayment')
    await waitText('₹40.00')
    await capture(mode,'customers')
    checking = mode + ' reporting and exports'
    await goto('Transactions')
    await waitText('QA-000013')
    await capture(mode,'transactions')
    await goto('Reports')
    await waitText('Gross profit')
    await waitText('₹161.43')
    await capture(mode,'reports')
    assert.ok(await evaluate('(()=>{const table=document.querySelector(".business-table-simple");return table.scrollWidth<=table.clientWidth})()'), 'The report totals fit the viewport')
    const report = (await get('/reports')).data.total
    assert.deepEqual([report.sales,report.purchases,report.cogs,report.grossProfit,report.outstanding,report.received,report.cashFlow], [41000,24000,24857,16143,4000,40420,16420])
    const csv = await evaluate('[...document.querySelectorAll("main a")].find(el=>el.textContent.trim()==="CSV").href')
    const csvText = await evaluate('fetch('+JSON.stringify(csv)+').then(r=>r.text())')
    assert.match(csvText, /"grossProfit","161.43"/)
    await goto('Settings')
    await waitText('Backup and audit')
    const link = await evaluate('[...document.querySelectorAll("main a")].find(el=>el.textContent.includes("Export shop data")).href')
    const ndjson = await evaluate('fetch('+JSON.stringify(link)+').then(r=>r.text())')
    const footer = JSON.parse(ndjson.trimEnd().split('\n').at(-1))
    assert.equal(footer.complete,true)
    assert.ok(!ndjson.includes('passwordHash')&&!ndjson.includes(employeePassword))
    checking = mode + ' restricted employee and persistence'
    await field('name','Sample billing employee',employeeCard)
    await field('email',employeeEmail,employeeCard)
    await field('password',temporaryPassword,employeeCard)
    await evaluate('document.querySelector("input[name=capabilities][value=billing]").click()')
    await click('.admin-card form button','Create employee')
    await waitText('Employee created.')
    await click('.topbar button','Sign out')
    await waitText('Sign in to your shop')
    const login=async(email,password)=>{
      await field('email',email)
      await field('password',password)
      await click('.account-card form button','Sign in')
    }
    await login(employeeEmail,temporaryPassword)
    await waitText('Set a new password before accessing your shop.')
    await field('currentPassword',temporaryPassword)
    await field('password',employeePassword)
    await click('.account-page form button','Change password')
    await waitText('Stock watch')
    assert.equal((await get('/reports')).status,403)
    assert.ok(await evaluate('!!document.querySelector("nav button[aria-label=\\"Billing\\"]") && !document.querySelector("nav button[aria-label=\\"Inventory\\"]")'))
    await capture(mode,'employee')
    await click('.topbar button','Sign out')
    await waitText('Sign in to your shop')
    await login(email,password)
    await waitText('Stock watch')
    const final = await get('/inventory')
    assert.deepEqual(final.data.map(item=>[item.name,item.stock]),[['चावल',11],['Masala tea',7]])
    assert.equal((await get('/invoices')).data.length,3)
    assert.deepEqual((await get('/reports')).data.total,report)
    await click('.topbar button','Sign out')
    await waitText('Sign in to your shop')
    assert.equal((await get('/data')).status,401)
    results[mode]={salesPaise:report.sales, cogsPaise:report.cogs, grossProfitPaise:report.grossProfit,
      cashFlowPaise:report.cashFlow, creditPaise:report.outstanding, invoices:3, stock:final.data.map(item=>[item.name,item.stock])}
    console.log(mode + ' journey passed ' + JSON.stringify(results[mode]))
  }
  assert.deepEqual(errors,[])
  await writeFile(reportFile,JSON.stringify(results,null,2))
  console.log('Screenshots: ' + folder)
} finally {
  ws?.close()
  browser.kill()
}
