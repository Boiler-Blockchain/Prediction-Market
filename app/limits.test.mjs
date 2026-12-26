import {test} from 'node:test'
import assert from 'node:assert/strict'
import {allow,readBody,TooLarge,limited} from '../src/lib/limits.mjs'
test('limits are separate per identity, expire, and offer retry instructions',()=>{
  assert.ok(allow('a',1,0))
  assert.equal(allow('a',1,59999),false)
  assert.ok(allow('b',1,59999))
  assert.ok(allow('a',1,60000))
  assert.equal(limited().status,429)
})
test('body cap counts bytes even without a declared length',async()=>{
  const req=()=>new Request('http://localhost',{method:'POST',body:'€€'})
  assert.equal(await readBody(req(),6),'€€')
  await assert.rejects(readBody(req(),5),TooLarge)
})
