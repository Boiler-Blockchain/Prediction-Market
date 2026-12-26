import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {checkPort} from './preflight.mjs'

test('launcher only reuses a recognized local host and leaves other processes alone',async()=>{
  const server=busy=>Object.assign(new EventEmitter(),{
    listen(port,host,ready){
      assert.equal(host,'localhost')
      if(busy)this.emit('error',{code:'EADDRINUSE'})
      else ready()
    },close(done){done()}
  })
  assert.equal(await checkPort(3000,assert.fail,server(false)),'free')
  for(const [body,result] of [['BoilerMarket shared host','running'],['Other app','occupied']]){
    assert.equal(await checkPort(3000,async(url,options)=>{
      assert.equal(options.redirect,'error')
      return new Response(body)
    },server(true)),result)
  }
  assert.equal(await checkPort(3000,async()=>{throw Error()},server(true)),'occupied')
})
