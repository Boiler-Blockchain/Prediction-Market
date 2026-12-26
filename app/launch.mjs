import { spawn } from 'node:child_process'
import { openSync, closeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const log = openSync(new URL('./server.log', import.meta.url), 'a')
const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url)), '--open'], {
  detached: true, windowsHide: true, stdio: ['ignore', log, log, 'ipc']
})
closeSync(log)
let ready = false
child.once('message', url => {
  ready = true
  console.log('BoilerMarket is running at', url)
  child.disconnect()
  child.unref()
})
child.once('exit', () => {
  if (!ready) {
    console.error('Startup failed. See app/server.log for details.')
    process.exitCode = 1
  }
})
