import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtemp,unlink,readFile,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {tables,locations,archives,saveBackup,readArchive,seal,unseal,expired,inspectSnapshot,startBackups} from './backup.mjs'
import {recoverySQL} from './recovery.mjs'

const now=new Date('2026-01-01T09:01:00Z')
const later=new Date(+now+3600000)
test('scheduler retries after failure, skips a completed hour and stops on shutdown',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:+now})
  t.mock.method(console,'error',()=>{})
  t.mock.method(console,'info',()=>{})
  let calls=0
  const stop=startBackups(null,async()=>{
    if(++calls===1)throw Error('offline')
    return {name:'bm-'+new Date().toISOString().slice(0,13)+'.bmb',commands:1}
  })
  async function advance(){
    t.mock.timers.tick(300000)
    await new Promise(resolve=>setImmediate(resolve))
  }
  await new Promise(resolve=>setImmediate(resolve))
  await advance()
  assert.equal(calls,2)
  for(let i=0;i<10;i++)await advance()
  assert.equal(calls,2)
  await advance()
  assert.equal(calls,3)
  stop()
  t.mock.timers.tick(7200000)
  assert.equal(calls,3)
})
function snapshot(saved=now){
  const rows=Object.fromEntries(tables.map(name=>[name,[]]))
  rows.users=[{id:1,wallet_address:'wallet-account'}]
  rows.trader_profiles=[{user_id:1,bio:"O'Brien $restore$ 🚂"}]
  rows.bm_controls=[{revision:0,paused:false}]
  rows.bm_commands=[{seq:1,actor_id:1,body:{op:'create',u:3,m:1,time:1,asset:'BTC',strike:10,closesAt:60000}}]
  return {saved,format:1,tables:rows}
}

test('encrypted archives reject damage, truncation and incorrect keys',()=>{
  const key=randomBytes(32),plain=JSON.stringify(snapshot())
  const bytes=seal(plain,key)
  assert.equal(bytes.includes('wallet-account'),false)
  assert.notDeepEqual(bytes,seal(plain,key))
  assert.equal(unseal(bytes,key),plain)
  assert.throws(()=>unseal(bytes,randomBytes(32)))
  assert.throws(()=>unseal(bytes.subarray(0,14),key))
  bytes[bytes.length-1]^=1
  assert.throws(()=>unseal(bytes,key))
})
test('hourly saves verify disk contents and preserve prior archives on failure',async t=>{
  const root=await mkdtemp(join(tmpdir(),'bm-backup-'))
  const paths=locations(root)
  t.after(async()=>{
    for(const name of await archives(paths))await unlink(join(paths.directory,name))
    await rmdir(paths.directory)
    await rmdir(join(root,'out'))
    await rmdir(root)
  })
  const first=JSON.stringify(snapshot())
  const archive=await saveBackup(async(path,init)=>{
    assert.equal(path,'rpc/bm_snapshot_v1')
    assert.equal(init.method,'POST')
    return first
  },paths,now)
  assert.equal(archive.existing,false)
  assert.equal((await saveBackup(assert.fail,paths,now)).existing,true)
  assert.equal((await readArchive(archive.name,paths)).text,first)
  const regressed=snapshot(later)
  regressed.tables.bm_commands=[]
  await assert.rejects(saveBackup(async()=>JSON.stringify(regressed),paths,later),/shorter/)
  await assert.rejects(saveBackup(async()=>first,paths,later),/Stale/)
  await assert.rejects(saveBackup(async()=>{throw Error('offline')},paths,later),/offline/)
  assert.deepEqual(await archives(paths),[archive.name])
  await saveBackup(async()=>JSON.stringify(snapshot(later)),paths,later)
  assert.equal((await archives(paths)).length,2)
  await unlink(paths.keyFile)
  await assert.rejects(saveBackup(assert.fail,paths,later),{code:'ENOENT'})
  await assert.rejects(readFile(paths.keyFile),{code:'ENOENT'})
  await assert.rejects(readArchive('../x.bmb',paths))
})
test('retention protects latest 24 hourly and 14 daily archives and ignores unrelated files',()=>{
  const names=Array.from({length:720},(_,i)=>'bm-'+new Date(+now-i*3600000).toISOString().slice(0,13)+'.bmb')
  const drop=expired([...names,'notes.txt','other.bmb'])
  assert.equal(drop.length,720-38)
  assert.ok(names.slice(0,24).every(name=>!drop.includes(name)))
  assert.ok(drop.every(name=>names.includes(name)))
})
test('recovery requires complete tables, no session data, intact sequence and matching fills',()=>{
  for(const change of [r=>delete r.trades,r=>r.wallet_auth_sessions=[],r=>r.bm_commands[0].seq=2,
    r=>r.bm_commands[0].actor_id=2,r=>r.trades.push({bm_event:1})]){
    const data=snapshot()
    change(data.tables)
    assert.throws(()=>inspectSnapshot(JSON.stringify(data)))
  }
  const sql=recoverySQL(JSON.stringify(snapshot()))
  assert.match(sql,/access exclusive mode/)
  assert.match(sql,/empty database/)
  assert.match(sql,/paused=true/)
  assert.doesNotMatch(sql,/insert into public\.(bm_admins|wallet_auth_)|O'Brien|wallet-account|truncate/i)
  assert.match(sql,/insert into public.bm_wallet_links/)
  assert.match(sql,/alter column id restart/)
})
