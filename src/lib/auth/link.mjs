export async function walletLink(session, body, {issue, verify, commit}) {
  const keep=session.address.toLowerCase()
  const extra=body?.extra
  if(body?.keep!==keep || typeof extra!=='string'||!/^0x[0-9a-f]{40}$/.test(extra)||keep===extra)
    throw Error('Invalid wallet pair')
  const statement='Permanently link '+extra+' to the BoilerMarket portfolio of '+keep+'. Both wallets will have full trading access. Keep only the latter balance and profile.'
  const pair=[keep,extra]
  if(body.step==='start')return {messages:await Promise.all(pair.map(address=>issue(address,statement)))}
  if(body.step!=='finish'||!Array.isArray(body.proofs)||body.proofs.length!==2)throw Error('Missing proof')
  for(const [i,address] of pair.entries()){
    const {message,signature}=body.proofs[i]
    if(typeof message!=='string'||typeof signature!=='string'||(await verify(message,signature,statement)).toLowerCase()!==address)
      throw Error('Wrong signer')
  }
  return {result:await commit(keep,extra)}
}
