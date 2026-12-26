import test from 'node:test'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

test('database credentials only go to an HTTPS origin',()=>{
  const source=readFileSync(new URL('../src/lib/storage.ts',import.meta.url),'utf8')
  const config=stripTypeScriptTypes(source.split('export async')[0].replace("import 'server-only'",''))
  const check=SUPABASE_URL=>vm.runInNewContext(config+'\nsupabaseConfig().url',{
    URL,process:{env:{SUPABASE_URL,SUPABASE_SECRET_KEY:'test'}}
  })
  for(const url of ['http://example.org','https://user@example.org','https://example.org/path','https://example.org/?query']){
    assert.throws(()=>check(url),/HTTPS origin/)
  }
  assert.equal(check('https://example.org/'),'https://example.org')
})

test('login and account management block framing without replacing trade CSP',async()=>{
  const source=readFileSync(new URL('../next.config.ts',import.meta.url),'utf8')
  const config=vm.runInNewContext(stripTypeScriptTypes(source).replace('export default nextConfig','nextConfig'),{process:{env:{}}})
  const rules=await config.headers()
  const headers=path=>new Headers(rules.filter(rule=>rule.source===path).flatMap(rule=>rule.headers.map(h=>[h.key,h.value])))
  const all=headers('/:path*')
  assert.equal(all.get('x-frame-options'),'DENY')
  assert.equal(all.get('x-content-type-options'),'nosniff')
  assert.equal(all.get('referrer-policy'),'strict-origin-when-cross-origin')
  assert.equal(all.has('content-security-policy'),false)
  assert.match(headers('/').get('content-security-policy'),/frame-ancestors 'none'/)
})
