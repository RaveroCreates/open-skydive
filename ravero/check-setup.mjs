// Run only on the disposable Windows runner. Exercise the installed application,
// then substitute provider responses in the test install only. Restore before restart.
import { _electron } from 'playwright-core'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'win32')
  throw Error('Windows CI only')
const dir = join(process.env.RUNNER_TEMP, 'RaveroInstall')
const profile = mkdtempSync(join(tmpdir(), 'rv-profile-'))
const executablePath = join(dir, 'Ravero.exe')
const main = join(dir, 'resources', 'app', 'desktop', 'main.mjs')
const original = readFileSync(main, 'utf8')
const key = 'offline-test-only-123'
assert.ok(!existsSync(join(dir, 'Start-Auto.cmd')))
async function run(check) {
  const app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, '--disable-gpu'],
    timeout: 30000,
  })
  try {
    const page = await app.firstWindow({ timeout: 20000 })
    page.on('pageerror', (e) => console.error(e.message))
    await page.waitForSelector('body[data-ready=yes]', { timeout: 15000 })
    await check(page)
  } finally {
    await app.close()
  }
}
await run(async (page) => {
  await page.locator('#rvSetup').waitFor({ timeout: 5000 })
  assert.ok(await page.locator('#rvSave').isDisabled())
  assert.equal(await page.locator('#rvKey').getAttribute('type'), 'password')
  console.log('Installed EXE shows first-run setup')
})
const status =
  'async()=>({loggedIn:true,isolated:true,models:[{isDefault:true,supportsImage:true}]})'
try {
  writeFileSync(
    main,
    original
      .replace(
        'status:readCodexStatus}',
        'status:' +
          status +
          ",send:async()=>Response.json({choices:[{message:{content:'OK'}}]})}",
      )
      .replace(
        'return await readCodexStatus()',
        'return await (' + status + ')()',
      ),
  )
  await run(async (page) => {
    await page.locator('#rvLogin').click({ timeout: 6000 })
    await page.waitForFunction(
      () =>
        document.querySelector('#rvLogin').textContent.includes('Connected'),
      null,
      { timeout: 6000 },
    )
    await page.locator('#rvKey').fill(key)
    await page.locator('#rvSave').click({ timeout: 6000 })
    await page.waitForFunction(
      () =>
        !document.querySelector('#rvSetup').open &&
        localStorage.getItem('brain') === 'single' &&
        localStorage.getItem('askPolicy') === 'always',
      null,
      { timeout: 15000 },
    )
    console.log('Setup saved using mock accounts')
  })
} finally {
  writeFileSync(main, original)
}
assert.equal(readFileSync(join(profile, 'munito.bin')).includes(key), false)
await run(async (page) => {
  assert.equal(await page.locator('#rvSetup').isVisible(), false)
  const info = await page.evaluate(() => window.sky.call('smartRead'))
  assert.ok(
    info.available &&
      info.settings.enabled &&
      info.settings.dynamic &&
      info.settings.main === 'codex',
  )
  assert.equal(
    await page.evaluate(() => localStorage.getItem('ttsEnabled')),
    'on',
  )
  console.log(
    'Installed restart restored encrypted accounts, voice and dynamic routing',
  )
})
