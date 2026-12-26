'use client'

import { useState } from 'react'
import { usePrivy, useWallets, useSignMessage as useEmbeddedSign } from '@privy-io/react-auth'
import { useAccount, useConnect, useSignMessage, useSwitchChain } from 'wagmi'
import { sepolia } from 'viem/chains'

async function post(body:unknown){
  const response=await fetch('/api/auth/link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!response.ok)throw Error()
  return response.json()
}

export function LinkWallet({current}:{current:string}){
  const {login,authenticated,ready,logout}=usePrivy()
  const {wallets}=useWallets()
  const embedded=wallets.find(w=>w.walletClientType==='privy')?.address.toLowerCase()
  const {signMessage}=useEmbeddedSign()
  const {address,chainId}=useAccount()
  const {connectAsync,connectors}=useConnect()
  const {switchChainAsync}=useSwitchChain()
  const {signMessageAsync}=useSignMessage()
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  const [done,setDone]=useState(false)
  const keep=current.toLowerCase()
  const external=address?.toLowerCase()
  const extra=keep===embedded?external:keep===external?embedded:undefined
  const connector=connectors.find(c=>c.id==='injected'||c.id==='io.metamask')??connectors[0]

  async function run(action:()=>Promise<void>){
    setBusy(true)
    setStatus('')
    try{await action()}catch{setStatus('Could not confirm the link. Check both wallets and your connection before retrying.')}
    finally{setBusy(false)}
  }
  async function link(){
    if(!address||!extra||extra===keep||!embedded)return
    if(chainId!==sepolia.id)await switchChainAsync({chainId:sepolia.id})
    const {messages}=await post({step:'start',keep,extra})
    const proofs=[]
    for(const [i,signer] of [keep,extra].entries()){
      const message=messages[i]
      setStatus('Confirm message '+(i+1)+' of 2 in '+(signer===embedded?'Privy':'your browser wallet')+'.')
      const signature=signer===embedded
        ? (await signMessage({message},{address:embedded,uiOptions:{title:'Link BoilerMarket accounts'}})).signature
        : await signMessageAsync({account:address,message})
      proofs.push({message,signature})
    }
    const {result}=await post({step:'finish',keep,extra,proofs})
    if(result==='ok'){setDone(true);setStatus('Linked. Both logins now open this portfolio.')}
    else if(result==='used')setStatus('The second account has market activity. Only unused accounts can be added. Sign in to the portfolio you want to keep first.')
    else if(result==='linked')setStatus('One of these accounts already has a link. Each portfolio can have only one additional login.')
    else setStatus('Link unavailable. Sign in again and retry.')
  }
  return <details className="link-wallet">
    <summary>Link email or Google with a browser wallet</summary>
    <p>Start from the portfolio you want to keep. Linking is permanent. Both logins will have full access. The other profile and play balance will be unavailable. Accounts with orders, markets or trades cannot be added.</p>
    <p>Keep this portfolio<br/><code>{keep}</code></p>
    {!done && <>
      {!authenticated ? <button className="auth-button secondary" disabled={busy||!ready} onClick={()=>login({loginMethods:['email','google']})}>Choose email or Google</button>
        : <button className="auth-button secondary" disabled={busy} onClick={()=>void run(logout)}>Switch Privy login</button>}
      {!external && connector && <button className="auth-button secondary" disabled={busy} onClick={()=>void run(async()=>{await connectAsync({connector})})}>Connect browser wallet</button>}
      {external && embedded && (!extra||extra===keep) && <p>Choose two different wallets, including the one shown above.</p>}
      {extra && extra!==keep && <>
        <p>Add this login<br/><code>{extra}</code></p>
        <button className="auth-button" disabled={busy} onClick={()=>void run(link)}>Link with two signatures</button>
      </>}
    </>}
    <p role="status">{status}</p>
  </details>
}
