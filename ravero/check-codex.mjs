// Use a clean profile, no user credentials, and stop before opening the browser.
import { prepareCodexBinary } from '../desktop/codex-bootstrap.mjs'
import {
  readCodexStatus,
  startCodexLogin,
  cancelCodexLogin,
} from '../desktop/codex-planner.mjs'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const userDataDir = resolve('out', 'Ravero Test')
const env = {
  ...process.env,
  CODEX_HOME: resolve('out', 'Clean Profile'),
  SKYDIVE_CODEX_PATH: '',
}
mkdirSync(env.CODEX_HOME, { recursive: true })
const opts = { env, userDataDir }
const cli = await prepareCodexBinary(opts)
console.log('CLI installed', cli.version)
const info = await readCodexStatus(opts)
console.log(
  'Codex startup',
  info.code,
  info.binarySource,
  info.installed,
  info.isolated,
)
assert.equal(info.code, 'codexUnauthenticated')
assert.equal(info.isolated, true)
let opened = false
const result = await startCodexLogin({
  ...opts,
  timeoutMs: 30000,
  onAuthUrl: () => {
    opened = true
    queueMicrotask(cancelCodexLogin)
  },
})
console.log('Browser handoff', opened, result.code)
assert.ok(opened)
assert.equal(result.code, 'cancelled')
