import {test} from 'node:test'
import assert from 'node:assert/strict'
import {moderate} from './moderation.mjs'

test('private queue groups reports, strips terminal controls and omits reporters',async()=>{
  const report={comment_id:12,posted:'today',market_comments:{market:3,user_id:4,message:'test\x1b\r\n'}}
  const rows=await moderate([],async path=>{
    assert.match(path,/reviewed=is.null/)
    return [report,report]
  })
  assert.deepEqual(rows,[{id:12,market:3,trader:4,firstReport:'today',reports:2,message:'test   '}])
})
test('review commands are explicit, reversible and validate IDs before calling storage',async()=>{
  let calls=0
  const storage=async(path,init)=>{
    calls++
    assert.equal(path,'rpc/bm_review')
    assert.equal(JSON.parse(init.body).target_id,7)
    return true
  }
  for(const args of [['delete','7'],['hide','-1'],['restore','7','8'],['dismiss']])
    await assert.rejects(moderate(args,storage),/Use queue/)
  assert.equal(calls,0)
  for(const choice of ['hide','restore','dismiss'])await moderate([choice,'7'],storage)
  assert.equal(calls,3)
})
