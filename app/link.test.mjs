import {test} from 'node:test'
import assert from 'node:assert/strict'
import {walletLink} from '../src/lib/auth/link.mjs'

const keep='0x'+'a'.repeat(40),extra='0x'+'b'.repeat(40)
const session={address:keep}
const pair={keep,extra}
function fixture(){
  const commits=[]
  const services={
    issue:(address,statement)=>address+' '+statement,
    verify:(message,signature,statement)=>{
      assert.equal(message,signature+' '+statement)
      return signature
    },
    commit:(a,b)=>{commits.push([a,b]);return 'ok'}
  }
  const call=body=>walletLink(session,{...pair,...body},services)
  return {call,commits}
}
test('wallet linking requires two proofs for the same direction and active session',async()=>{
  const {call,commits}=fixture()
  const {messages}=await call({step:'start'})
  const proofs=messages.map((message,i)=>({message,signature:[keep,extra][i]}))
  for(const body of [{proofs:[]},{proofs:[proofs[0],proofs[0]]},{proofs:[...proofs].reverse()},
    {proofs,keep:extra,extra:keep},{proofs,extra:keep},{proofs,extra:'0x'+'c'.repeat(40)},
    {proofs:[proofs[0],{message:'Sign in',signature:extra}]}]){
    await assert.rejects(call({step:'finish',...body}))
  }
  assert.equal(commits.length,0)
  assert.deepEqual(await call({step:'finish',proofs}),{result:'ok'})
  assert.deepEqual(commits,[[keep,extra]])
})
