import {archives,locations,readArchive,saveBackup} from './backup.mjs'
import {recoverySQL} from './recovery.mjs'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

async function storage(path,init){
  const {SUPABASE_URL:url,SUPABASE_SECRET_KEY:key}=process.env
  if(!key||!url||new URL(url).protocol!=='https:')throw Error()
  const headers={apikey:key,'Content-Type':'application/json'}
  if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key
  const response=await fetch(url.replace(/\/+$/,'')+'/rest/v1/'+path,{...init,headers,redirect:'error'})
  if(!response.ok)throw Error()
  return response.json()
}

const [action='verify',requested]=process.argv.slice(2)
try{
  if(action==='save')console.log(await saveBackup(storage))
  else if(action==='list')console.table(await archives())
  else if(action==='verify'||action==='export'){
    const name=requested||(await archives())[0]
    if(!name)throw Error()
    const {text,summary}=await readArchive(name)
    console.log('Verified',name,summary)
    if(action==='export'){
      const file=join(locations().directory,name+'.sql')
      await writeFile(file,recoverySQL(text),{mode:0o600,flag:'wx'})
      console.log('Private plaintext recovery SQL written to',file)
      console.log('Use only on a fresh isolated project. Remove the export after recovery.')
    }
  }else throw Error()
}catch{
  console.error('Backup operation failed. Check the archive, key, engine and database. Export never overwrites an existing SQL file.')
  process.exitCode=1
}
