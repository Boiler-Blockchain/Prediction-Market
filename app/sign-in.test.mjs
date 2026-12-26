import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

function client(reply){
  const calls=[],redirects=[]
  const source=readFileSync(new URL('../src/lib/auth/sign-in.ts',import.meta.url),'utf8')
  const signIn=vm.runInNewContext(stripTypeScriptTypes(source).replace('export async','async')+';signInToExchange',{
    window:{location:{replace:path=>redirects.push(path)}},
    fetch:async(path,init)=>{
      calls.push([path,JSON.parse(init.body)])
      const body=calls.length===1?{message:'Sign in to BoilerMarket'}:reply
      return {ok:!body.error,json:async()=>body}
    }
  })
  return {calls,redirects,signIn}
}

test('login signs only the issued challenge and verifies before entering markets',async()=>{
  const {calls,redirects,signIn}=client({address:'0xabc'})
  await signIn('0xAbC',11155111,async message=>{
    assert.equal(message,'Sign in to BoilerMarket')
    assert.equal(redirects.length,0)
    return 'test-signature'
  })
  assert.deepEqual(calls,[['/api/auth/siwe/nonce',{address:'0xAbC',chainId:11155111}],
    ['/api/auth/siwe/verify',{message:'Sign in to BoilerMarket',signature:'test-signature'}]])
  assert.deepEqual(redirects,['/trade'])
})
test('cancelled, mismatched and rejected logins cannot redirect',async()=>{
  for(const result of [{error:'expired'},{address:'0xdef'},null]){
    const {redirects,signIn}=client(result)
    await assert.rejects(signIn('0xabc',11155111,async()=>{
      if(!result)throw Error('Cancelled')
      return 'test-signature'
    }))
    assert.equal(redirects.length,0)
  }
})
