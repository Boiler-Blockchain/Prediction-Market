import {inspectJournal} from './operations.mjs'
import {archives,readArchive} from './backup.mjs'
import {probeWeb,problems,readHeartbeat} from './health.mjs'
import {setTimeout as wait} from 'node:timers/promises'

const {SUPABASE_URL:url,SUPABASE_SECRET_KEY:key}=process.env
if(!key||!url||new URL(url).protocol!=='https:')throw Error('Missing HTTPS database configuration')
async function storage(path){
  const headers={apikey:key}
  if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key
  const r=await fetch(url.replace(/\/+$/,'')+'/rest/v1/'+path,{headers,signal:AbortSignal.timeout(10000),redirect:'error'})
  if(!r.ok)throw Error('Database request failed')
  return r.json()
}
const watch=process.argv.includes('--watch')
do{
  if(watch)console.clear()
  console.log('BoilerMarket private host',new Date().toISOString())
  const [web,state]=await Promise.all([probeWeb(),readHeartbeat()])
  const issues=problems(web,state)
  console.log('Web server',web?'reachable':'unavailable')
  for(const issue of issues)console.warn('ALERT',issue)
  try{
    await storage('bm_commands?select=seq&order=seq.desc&limit=1')
    console.log('Supabase reachable')
    const {markets,summary,review}=await inspectJournal(storage)
    console.table(markets.filter(m=>!['YES','NO'].includes(m.status)))
    console.table(summary)
    if(review.length){
      console.log('Concentrated trading to review. No penalty applied.')
      console.table(review)
    }
    try{
      const reports=await storage('bm_reports?select=comment_id&reviewed=is.null&limit=1')
      if(reports.length)console.log('Pending comment reports. Run npm run moderate.')
    }catch{console.warn('Moderation queue unavailable. Check migration 009.')}
    process.exitCode=summary.delayed||issues.length?1:0
    if(process.argv.includes('--backup')){
      try{
        const [latest]=await archives()
        const {summary:verified}=await readArchive(latest)
        console.log('Latest verified backup',verified.saved,verified.commands,'commands')
        if(Date.now()-Date.parse(verified.saved)>75*60000||verified.commands>summary.commands){
          console.error('Backup is overdue or the journal has regressed.')
          process.exitCode=1
        }
      }catch{
        console.error('No readable encrypted backup. Check backup key and server logs.')
        process.exitCode=1
      }
    }
  }catch{
    console.error('Host check failed. Check database connectivity, Rust, Python and backup permissions.')
    process.exitCode=1
  }
  if(watch)await wait(60000)
}while(watch)
