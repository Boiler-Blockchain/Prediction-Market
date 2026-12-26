import {createServer} from 'node:net'
import {pathToFileURL} from 'node:url'

export async function checkPort(port=3000,probe=fetch,server=createServer()){
  const free=await new Promise((resolve,reject)=>{
    server.once('error',err=>err.code==='EADDRINUSE'?resolve(false):reject(err))
    server.listen(port,'localhost',()=>server.close(()=>resolve(true)))
  })
  if(free)return 'free'
  try{
    const response=await probe('http://localhost:'+port+'/api/ready',{redirect:'error',signal:AbortSignal.timeout(8000)})
    if(response.ok && await response.text()==='BoilerMarket shared host')return 'running'
  }catch{}
  return 'occupied'
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const state=await checkPort().catch(()=>'occupied')
  if(state==='running'){
    console.log('BoilerMarket is already running at http://localhost:3000')
    process.exitCode=10
  }else if(state==='occupied'){
    console.error('Port 3000 is busy. Check the existing terminal or run netstat -ano | findstr :3000. No process was stopped.')
    process.exitCode=20
  }
}
