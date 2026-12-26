import assert from 'node:assert/strict'
import {globSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

async function schemas(pattern,check){
  const files=globSync('node_modules/.pnpm/'+pattern)
  assert.ok(files.length,pattern)
  for(const file of files)check(await import(pathToFileURL(file).href))
}
await schemas('@coinbase+cdp-sdk@*/node_modules/@coinbase/cdp-sdk/_{esm,cjs}/policies/evmSchema.js',sdk=>{
  const types=sdk.SignEvmTypedDataFieldCriterionSchema.shape.types
  const valid={primaryType:'Message',types:{Message:[{name:'body',type:'string'}]}}
  assert.ok(types.safeParse(valid).success)
  assert.ok(!types.safeParse({...valid,types:{Message:[{name:123}]}}).success)
})
await schemas('@reown+appkit-wallet@*/node_modules/@reown/appkit-wallet/dist/esm/src/W3mFrameSchema.js',wallet=>{
  assert.ok(wallet.AppSyncThemeRequest.safeParse({themeVariables:{accent:'#24d29f'}}).success)
  assert.ok(!wallet.AppSyncThemeRequest.safeParse({themeVariables:{accent:false}}).success)
})
console.log('Wallet schema compatibility passed')
