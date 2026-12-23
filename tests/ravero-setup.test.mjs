import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { raveroSetup } from '../desktop/ravero-setup.mjs'
import { createSetup } from '../desktop/setup.mjs'
import { loadConfig } from '../desktop/config.mjs'
import { devNull } from 'node:os'
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(b.toString(), 'base64').toString(),
}
const key = 'offline-example-key'
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'rv-setup-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const open = (extra = {}) => {
    const setup = createSetup({
      directory,
      safeStorage: storage,
      platform: 'win32',
      base: loadConfig(devNull, {}),
    })
    const handoff = { key: '' }
    const status = async () => ({
      loggedIn: true,
      isolated: true,
      models: [{ isDefault: true, supportsImage: true }],
    })
    const send = async (url, options) => {
      assert.equal(new URL(url).hostname, 'api.munito.ai')
      assert.equal(options.redirect, 'error')
      assert.equal(options.headers.Authorization, 'Bearer ' + key)
      assert.equal(JSON.parse(options.body).messages[0].content, 'Reply OK')
      return Response.json({ choices: [{ message: { content: 'OK' } }] })
    }
    const wizard = raveroSetup({
      directory,
      storage,
      handoff,
      status,
      setup,
      send,
      ...extra,
    })
    wizard.restore()
    return { wizard, handoff, setup }
  }
  return { open, directory }
}
test('setup persists recommended settings and restores both accounts after restart', async (t) => {
  const { open, directory } = fixture(t)
  const first = open()
  await first.wizard.connect(' ' + key + ' ')
  const second = open()
  assert.equal(second.setup.config.codexEnabled, true)
  assert.equal(second.handoff.key, key)
  const prefs = JSON.parse(readFileSync(join(directory, 'smart-switch.json')))
  assert.ok(
    prefs.enabled && prefs.dynamic && prefs.main === 'codex' && prefs.delegate,
  )
  for (const file of ['connection.json', 'smart-switch.json', 'munito.bin'])
    assert.ok(!readFileSync(join(directory, file)).includes(key))
  second.wizard.clear()
  assert.equal(open().handoff.key, '')
})
test('failed replacement preserves the working key', async (t) => {
  const { open } = fixture(t)
  await open().wizard.connect(key)
  for (const status of [401, 403, 429, 503]) {
    const next = open({ send: async () => new Response('', { status }) })
    await assert.rejects(next.wizard.connect('wrong-key'), /Munito/)
    assert.equal(open().handoff.key, key)
  }
})
test('no request before valid input, Windows encryption and isolated sign-in', async (t) => {
  const { open, directory } = fixture(t)
  const send = () => assert.fail()
  await assert.rejects(open({ send }).wizard.connect('bad'), /complete/)
  await assert.rejects(
    open({
      send,
      storage: { isEncryptionAvailable: () => false },
    }).wizard.connect(key),
    /encryption/,
  )
  await assert.rejects(
    open({ send, status: async () => ({ loggedIn: false }) }).wizard.connect(
      key,
    ),
    /Sign in/,
  )
  assert.ok(!existsSync(join(directory, 'munito.bin')))
})
