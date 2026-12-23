import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { findExtractedBinary } from '../desktop/codex-bootstrap.mjs'
import { detectCodexCli } from '../desktop/codex-planner.mjs'
import { createSignIn } from '../ui/ravero-connect.mjs'
test('Windows selects the actual CLI and rejects helper-only packages', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rv-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'bin', 'codex-exec-server.exe'), '')
  writeFileSync(join(dir, 'codex-code-mode-host.exe'), '')
  assert.throws(() => findExtractedBinary(dir, 'codex.exe'), {
    code: 'extractFailed',
  })
  const cli = join(dir, 'codex-x86_64-pc-windows-msvc.exe')
  writeFileSync(cli, '')
  assert.equal(findExtractedBinary(dir, 'codex.exe'), cli)
})
test('1.5 helper masquerading as codex.exe fails identity check', async () => {
  assert.equal(
    await detectCodexCli({
      binary: 'codex.exe',
      execFile: async () => ({ stdout: 'codex-exec-server 0.179.0' }),
    }),
    null,
  )
})
const signedOut = {
  code: 'codexUnauthenticated',
  installed: true,
  loggedIn: false,
  isolated: true,
}
const signedIn = { ...signedOut, loggedIn: true, code: 'ready' }
const missing = {
  code: 'codexMissing',
  installed: false,
  loggedIn: false,
  isolated: false,
}
test('installed but failed startup never downloads or begins login', async () => {
  const calls = []
  const go = createSignIn(
    async (op) => {
      calls.push(op)
      return { ...signedOut, isolated: false, code: 'network' }
    },
    false,
    () => {},
  )
  for (let i = 0; i < 2; i++) await assert.rejects(go(), /could not start/)
  assert.deepEqual(calls, ['codexStatus', 'codexStatus'])
})
test('bundled CLI never downloads after a detection timeout', async () => {
  const go = createSignIn(
    async (op) => {
      assert.equal(op, 'codexStatus')
      return missing
    },
    true,
    () => {},
  )
  await assert.rejects(go(), /Windows could not start/)
})
test('unbundled setup downloads only once through failed login and retry', async () => {
  let count = 0,
    logins = 0
  const go = createSignIn(
    async (op) => {
      if (op === 'codexPrepare') {
        count++
        return { ok: true }
      }
      if (op === 'codexStatus')
        return !count ? missing : logins === 2 ? signedIn : signedOut
      if (op === 'codexLogin')
        return ++logins === 1 ? { ok: false, code: 'cancelled' } : { ok: true }
      assert.fail()
    },
    false,
    () => {},
  )
  await assert.rejects(go(), /cancelled/)
  assert.equal(await go(), signedIn)
  assert.equal(count, 1)
})
