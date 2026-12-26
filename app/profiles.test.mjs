import test from 'node:test'
import assert from 'node:assert/strict'
import {profileInput,readProfiles} from './profiles.mjs'

const valid={trader:5,username:'Gold_012',avatar:0,bio:'  BTC  '}
test('only the current session can save its profile',()=>{
  assert.ok(profileInput(valid,6).error)
  assert.deepEqual(profileInput({...valid,user_id:6,score:99},5).profile,
    {user_id:5,username:'Gold_012',avatar:0,bio:'BTC'})
})
test('profiles reject invalid names, reserved handles, unsafe avatars and long bios',()=>{
  for(const username of ['1abc','aa','a'.repeat(21),'Trader5','Admin','@coin','<script>'])
    assert.ok(profileInput({...valid,username},5).error)
  for(const avatar of [-1,8,0.5,'https://example.org'])
    assert.ok(profileInput({...valid,avatar},5).error)
  assert.ok(profileInput({...valid,bio:'x'.repeat(121)},5).error)
})
test('only personal and ranked display fields are returned',async()=>{
  const storage=async path=>{
    assert.ok(path.endsWith('in.(5,6)'))
    return [5,6,7].map(user_id=>({user_id,username:'user'+user_id,bio:'',avatar:2,wallet_address:'hidden'}))
  }
  const result=await readProfiles(storage,5,[{traderId:5},{traderId:6}])
  assert.deepEqual(Object.keys(result),['5','6'])
  assert.deepEqual(result[6],{username:'user6',bio:'',avatar:2})
})
