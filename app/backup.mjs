import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,readdir,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {replay} from './exchange.mjs'

export const tables='users markets trades reputation_snapshots bm_commands trader_profiles trader_preferences market_comments price_alerts bm_wallet_links bm_reports bm_moderation bm_restrictions bm_admin_log bm_controls bm_admins'.split(' ')
const signature=Buffer.from('BMARCH01')
const pattern=/^bm-\d{4}-\d\d-\d\dT\d\d\.bmb$/
const filename=date=>'bm-'+date.toISOString().slice(0,13)+'.bmb'
export function locations(root=process.cwd()){
  return {directory:join(root,'out','private-backups'),keyFile:join(root,'.env.backup-key')}
}

export function inspectSnapshot(text){
  const {format,saved,tables:data}=JSON.parse(text)
  if(format!==1||!Number.isFinite(Date.parse(saved))||!data||Object.keys(data).length!==tables.length||
    tables.some(name=>!Array.isArray(data[name]))||data.bm_controls.length!==1)throw Error('Unexpected backup format')
  const users=new Set(data.users.map(u=>u.id))
  if(data.bm_commands.some(({seq,actor_id,body},i)=>seq!==i+1||!users.has(actor_id)||body.u!==actor_id+2))
    throw Error('Invalid journal sequence or actor')
  const book=replay(data.bm_commands.map(entry=>entry.body))
  if(book.version!==data.bm_commands.length||book.fills.length!==data.trades.filter(t=>t.bm_event!=null).length)
    throw Error('Fill reconciliation failed')
  return {saved,commands:book.version,matches:book.fills.length/2,userRecords:users.size,profiles:data.trader_profiles.length,
    links:data.bm_wallet_links.length,scores:data.reputation_snapshots.length}
}

export function seal(text,key){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(signature)
  const body=Buffer.concat([cipher.update(text,'utf8'),cipher.final()])
  return Buffer.concat([signature,iv,cipher.getAuthTag(),body])
}
export function unseal(bytes,key){
  if(bytes.length<37||!bytes.subarray(0,8).equals(signature))throw Error('Unknown backup')
  const decoder=createDecipheriv('aes-256-gcm',key,bytes.subarray(8,20))
  decoder.setAAD(signature)
  decoder.setAuthTag(bytes.subarray(20,36))
  return Buffer.concat([decoder.update(bytes.subarray(36)),decoder.final()]).toString('utf8')
}

async function keyFor({keyFile},create=false){
  if(create){
    try{await writeFile(keyFile,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})}
    catch(err){if(err.code!=='EEXIST')throw err}
  }
  const hex=(await readFile(keyFile,'utf8')).trim()
  if(!/^[0-9a-f]{64}$/.test(hex))throw Error('Invalid backup key')
  return Buffer.from(hex,'hex')
}

export async function archives(paths=locations()){
  await mkdir(paths.directory,{recursive:true,mode:0o700})
  return (await readdir(paths.directory)).filter(name=>pattern.test(name)).sort().reverse()
}

export async function readArchive(name,paths=locations()){
  if(!pattern.test(name))throw Error('Expected an archive filename')
  const text=unseal(await readFile(join(paths.directory,name)),await keyFor(paths))
  return {text,summary:inspectSnapshot(text)}
}

// Keep the latest 24 successful hours and one archive per prior day for 14 days.
export function expired(names){
  const sorted=[...names].filter(n=>pattern.test(n)).sort().reverse()
  const days=new Set()
  return sorted.slice(24).filter(name=>{
    const day=name.slice(3,13)
    if(days.has(day)||days.size>=14)return true
    days.add(day)
    return false
  })
}

export async function saveBackup(storage,paths=locations(),now=new Date()){
  const names=await archives(paths)
  const key=await keyFor(paths,!names.length)
  const name=filename(now)
  let head=0
  if(names.length){
    // Never rotate data after an accidental key replacement or a damaged latest file.
    const prior=await readArchive(names[0],paths)
    head=prior.summary.commands
    if(names[0]>name)throw Error('Host clock precedes newest archive')
    if(names[0]===name)return {name,...prior.summary,existing:true}
  }
  const text=await storage('rpc/bm_snapshot_v1',{method:'POST',body:'{}',signal:AbortSignal.timeout(60000)})
  if(typeof text!=='string')throw Error('Missing snapshot')
  const path=join(paths.directory,name),temp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(temp,seal(text,key),{mode:0o600,flag:'wx',flush:true})
    const recovered=unseal(await readFile(temp),key)
    if(recovered!==text)throw Error('Archive readback failed')
    const summary=inspectSnapshot(recovered)
    if(summary.commands<head)throw Error('Journal shorter than previous backup')
    if(Math.abs(Date.parse(summary.saved)-now.getTime())>600000)throw Error('Stale snapshot or host clock')
    await rename(temp,path)
    for(const old of expired([name,...names]))await unlink(join(paths.directory,old))
    return {name,...summary,existing:false}
  }finally{await unlink(temp).catch(()=>{})}
}

export function startBackups(storage,save=saveBackup){
  let hour='',running=false
  async function tick(){
    const current=filename(new Date())
    if(running||hour===current)return
    running=true
    try{
      const result=await save(storage)
      hour=result.name
      console.info('Verified encrypted backup',result.name,result.commands,'commands')
    }catch{
      console.error('Backup failed. Check database, disk, backup key and engine. Retrying in five minutes.')
    }finally{running=false}
  }
  const timer=setInterval(tick,300000)
  timer.unref?.()
  void tick()
  return ()=>clearInterval(timer)
}
