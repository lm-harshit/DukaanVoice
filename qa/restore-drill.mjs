import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const project = 'dukaanvoice-release-qa'
const compose = ['compose', '-p', project, '-f', 'docker-compose.yml', '-f', 'docker-compose.qa.yml']
function docker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    let errors = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve(output.trim()) : reject(Error(errors.trim() || 'Docker command failed')))
  })
}
const source = await docker([...compose, 'ps', '-q', 'mongo'])
assert.match(source,/^[a-f0-9]{12,64}$/)
const role = await docker(['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}/{{index .Config.Labels "com.docker.compose.service"}}',source])
assert.equal(role, project + '/mongo')
const target = project + '-restore-' + randomUUID().slice(0,8)
const metrics = [
  'const database = db.getSiblingDB("dukaanvoice_release_qa")',
  'const shops = database.shops.find({}, {_id:1}).sort({_id:1}).toArray()',
  'print(JSON.stringify({ ownerAccounts: database.users.countDocuments({role:"owner"}),',
  '  shops: shops.map(shop => {',
  '    const table = name => database.getCollection("shop_" + shop._id + "_" + name)',
  '    return { id: shop._id, products: table("inventory").countDocuments(), invoices: table("invoices").countDocuments(),',
  '      sales: table("transactions").aggregate([{$match:{type:"Sale"}},{$group:{_id:null,total:{$sum:"$amountPaise"}}}]).toArray()[0]?.total ?? 0,',
  '      credit: table("customers").aggregate([{$group:{_id:null,total:{$sum:"$balancePaise"}}}]).toArray()[0]?.total ?? 0 }',
  '  }) }))'
].join('\n')
const stats = async container => JSON.parse(await docker(['exec',container,'mongosh','--quiet','--eval',metrics]))
const before = await stats(source)
assert.ok(before.shops.filter(shop=>shop.invoices>=3).length>=2,'Complete the two synthetic browser journeys before the restore drill')
let created = false
try {
  await docker(['run','-d','--rm','--name',target,'--network','none','--tmpfs','/data/db','mongo:8','mongod','--replSet','dvrestore','--bind_ip','127.0.0.1'])
  created = true
  for (let attempt=0;attempt<70;attempt++) {
    try {
      const ready = await docker(['exec',target,'mongosh','--quiet','--eval',
        'try { rs.status() } catch { rs.initiate({_id:"dvrestore",members:[{_id:0,host:"localhost:27017"}]}) }; print(db.hello().isWritablePrimary)'])
      if (ready.endsWith('true')) break
    } catch {
      // The isolated server may still be starting.
    }
    if (attempt===69) throw Error('Recovery replica set did not elect a primary')
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  const dump = spawn('docker',['exec',source,'mongodump','--host','127.0.0.1','--oplog','--archive'],{windowsHide:true,stdio:['ignore','pipe','pipe']})
  const restore = spawn('docker',['exec','-i',target,'mongorestore','--host','127.0.0.1','--oplogReplay','--archive'],{windowsHide:true,stdio:['pipe','ignore','pipe']})
  const completion = (child, description) => new Promise((resolve,reject)=>{
    let errors=''
    child.stderr.setEncoding('utf8').on('data', chunk=>{errors+=chunk})
    child.on('error',reject)
    child.on('close', code=>code===0 ? resolve() : reject(Error(description+' failed: '+errors.slice(-1200))))
  })
  restore.stdin.on('error', () => {})
  dump.stdout.pipe(restore.stdin)
  await Promise.all([completion(dump,'Backup'),completion(restore,'Restore')])
  assert.deepEqual(await stats(target), before)
  console.log('Physical archive restore matched ' + before.shops.length + ' isolated shops, including invoice, stock, sales and credit metrics.')
} finally {
  if (created) await docker(['rm','-f',target]).catch(()=>{})
}
