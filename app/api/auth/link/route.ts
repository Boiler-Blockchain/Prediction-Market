import {createChallenge,getSession,hasTrustedOrigin,linkVerifiedWallet,verifySiweLogin} from '@/lib/auth/server'
import {walletLink} from '@/lib/auth/link.mjs'
import {allow,limited,readBody,TooLarge} from '@/lib/limits.mjs'
import {sepolia} from 'viem/chains'

export async function POST(request:Request){
  const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
  if(!hasTrustedOrigin(request)||request.headers.get('content-type')!=='application/json')return reply({},403)
  try{
    const session=await getSession()
    if(!session)return reply({},401)
    if(!allow('link:'+session.userId,8))return limited()
    return reply(await walletLink(session,JSON.parse(await readBody(request,48000)),{
      issue:async(address:string,statement:string)=>(await createChallenge(address,sepolia.id,statement)).message,
      verify:verifySiweLogin,commit:linkVerifiedWallet
    }))
  }catch(error){return reply({},error instanceof TooLarge?413:400)}
}
