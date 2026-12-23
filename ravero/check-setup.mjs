// Run only on the disposable Windows runner. Exercise the installed application,
// then substitute provider responses in the test install only. Restore before restart.
import {execFileSync} from 'node:child_process'
import { _electron } from 'playwright-core'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'win32')
  throw Error('Windows CI only')
const quick = process.env.RAVERO_INPUT_TEST === '1'
const dir = quick
  ? join(process.cwd(), 'portable')
  : join(process.env.RUNNER_TEMP, 'RaveroInstall')
const profile = mkdtempSync(join(tmpdir(), 'rv-profile-'))
process.env.CODEX_HOME = join(process.cwd(), 'out', 'Clean Login Test')
const { mkdirSync } = await import('node:fs')
mkdirSync(process.env.CODEX_HOME, { recursive: true })
const executablePath = join(dir, 'Ravero.exe')
const main = join(dir, 'resources', 'app', 'desktop', 'main.mjs')
const original = readFileSync(main, 'utf8')
const key = 'offline-test-only-123'
if (!quick) assert.ok(!existsSync(join(dir, 'Start-Auto.cmd')))
// Only close browser windows started by this test on the disposable Windows runner.
function chromePids(){
 return execFileSync('powershell.exe',['-NoProfile','-Command','@(Get-Process -Name chrome -ErrorAction SilentlyContinue).Id | ForEach-Object { if ($_){ Write-Output $_ } }; exit 0'],{encoding:'utf8'}).trim().split(/\s+/).filter(x=>/^\d+$/.test(x))
}
const originalChrome=quick?new Set(chromePids()):null
const watchdog = setTimeout(() => {
  console.error('Setup test exceeded its time limit')
  process.exit(2)
}, process.env.RAVERO_AGENT_TEST ? 210000 : 90000)
let runs = 0
async function run(check,wave='sample.wav') {
  console.log('Opening window', ++runs)
  const app = await _electron.launch({
    executablePath,
    args: [
      '--user-data-dir=' + profile,
      '--disable-gpu',
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-audio-capture=' + join(process.cwd(),wave),
    ],
    timeout: 30000,
  })
  try {
    const page = await app.firstWindow({ timeout: 20000 })
    page.setDefaultTimeout(6500)
    page.on('pageerror', (e) => console.error(e.message))
    await page.waitForSelector('body[data-ready=yes]', { timeout: 15000 })
    console.log('Window ready', runs)
    await check(page)
  } catch (e) {
    console.error(String(e))
    throw e
  } finally {
    if(quick && runs===3){
      const launched=chromePids().filter(id=>!originalChrome.has(id))
      console.log('New Chrome processes on test runner',launched.length)
      for(const pid of launched){
        try{process.kill(Number(pid))}catch{}
      }
      assert.ok(launched.length>0)
    }
    console.log('Closing', runs)
    app.process().on('exit',code=>console.log('Electron process exit',code))
    await Promise.race([
      app.close(),
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error('Electron close timeout')),
          12000,
        ).unref(),
      ),
    ])
  }
}
await run(async (page) => {
  await page.locator('#rvSetup').waitFor({ timeout: 5000 })
  assert.ok(await page.locator('#rvSave').isDisabled())
  assert.equal(await page.locator('#rvKey').getAttribute('type'), 'password')
  for (let attempt = 0; !quick && attempt < 2; attempt++) {
    const status = await page.evaluate(() => window.sky.call('codexStatus'))
    console.log(
      'Installed Codex check',
      status.code,
      status.cliVersion,
      status.binarySource,
    )
    assert.equal(status.code, 'codexUnauthenticated')
    assert.equal(status.cliVersion, '0.179.0')
    assert.equal(status.binarySource, 'env')
    assert.equal(status.isolated, true)
  }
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
        'return globalThis.rvRetried ? (' +
          status +
          ")() : {installed:true,isolated:true,loggedIn:false,code:'codexUnauthenticated'}",
      )
      .replace(
        "case 'codexPrepare':",
        "case 'codexPrepare': throw Error('Unexpected download'); case 'unusedPrepare':",
      )
      .replace(
        "case 'codexLogin':",
        "case 'codexLogin': if(!globalThis.rvCancelled){globalThis.rvCancelled=true;return {ok:false,code:'cancelled'}} globalThis.rvRetried=true;return {ok:true}; case 'unusedLogin':",
      ),
  )
  await run(async (page) => {
    await page.locator('#rvLogin').click({ timeout: 6000 })
    await page.waitForFunction(
      () =>
        document.querySelector('#rvStatus').textContent.includes('cancelled'),
      null,
      { timeout: 6000 },
    )
    await page.locator('#rvLogin').click({ timeout: 6000 })
    console.log('Retried cancelled login without downloading')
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
const agentTest=quick && process.env.RAVERO_AGENT_TEST==='1'
const trace=join(profile,'planner.jsonl')
if(agentTest){
  const marker='const nativePlanner = (slot, provider) => createNativePlanner(slot, provider, screenshotSize)'
  assert.ok(original.includes(marker))
  const instrumented=original.replaceAll("\r\n","\n").replace("onError() {\n      if (run !== voiceRun) return\n      if(active.pack==='india')indiaEnabled=false",
    "onError(reason) {\n      if (run !== voiceRun) return\n      if(active.pack==='india'){send('rvFeedback',String(reason?.stack || reason).slice(0,600));indiaEnabled=false}")
  assert.notEqual(instrumented,original)
  writeFileSync(main,instrumented.replace(marker, `const nativePlanner = () => async(task,frame)=>{
    const fs=await import('node:fs')
    fs.appendFileSync(${JSON.stringify(trace)},JSON.stringify({goal:task.goal,frame:!!frame,history:task.history.length,memory:task.memory,preferences:task.config.instructions})+'\\n')
    return task.history.length?[{name:'done',text:'Observed the desktop twice'}]:[{name:'wait',ms:250}]
  }`))
}
try{
await run(async (page) => {

  assert.equal(await page.locator('#rvSetup').isVisible(), false)
  const info = await page.evaluate(() => window.sky.call('smartRead'))
  if (quick) {
    const command = page.locator('#quickCommand')
    await command.waitFor({ timeout: 5000 })
    console.log('Typing Chrome command')
    await command.fill('open chrome')
    await command.press('Enter')
    const feedback = () => page.locator('#rvMessage').textContent()
    await page
      .waitForFunction(
        () =>
          document
            .querySelector('#rvMessage')
            .textContent.includes('Opening Chrome'),
        null,
        { timeout: 5000 },
      )
      .catch(async () => {
        throw Error('Enter failed ' + (await feedback()))
      })
    console.log('Typed Enter launched Chrome')
    await page.waitForTimeout(1800)
    await page.bringToFront()
    await page.evaluate(() => {
      window.inputTrace = []
      const msg = document.querySelector('#rvMessage')
      new MutationObserver(() =>
        window.inputTrace.push(msg.textContent),
      ).observe(msg, { childList: true, subtree: true })
      const level = document.querySelector('#rvLevel')
      new MutationObserver(() => {
        if (level.value > 0.05) window.gotAudio = true
      }).observe(level, { attributes: true })
    })
    console.log('Testing voice')
    await page.locator('#rvTalk').click({ timeout: 4000 })
    await page
      .waitForFunction(
        () => window.inputTrace.some((s) => s.includes('Opening Chrome')),
        null,
        { timeout: 19000 },
      )
      .catch(async () => {
        throw Error(
          'Voice check ' +
            JSON.stringify(
              await page.evaluate(() => [
                window.gotAudio,
                window.inputTrace,
                document.querySelector('#quickCommand').value,
              ]),
            ),
        )
      })
    if(process.env.RAVERO_INDIA_TEST==='1'){
      assert.ok(await page.evaluate(()=>window.inputTrace.some(t=>t.includes('Hinglish'))),'India worker did not activate')
    }
    assert.ok(await page.evaluate(() => window.gotAudio))
    assert.equal(
      await page.locator('#rvTalk').getAttribute('aria-pressed'),
      'false',
    )
    console.log(
      'Synthesized microphone input launched Chrome, meter active and mic released',
    )
    await command.fill('open chrome and send a message')
    await page.locator('#rvRun').click()
    await page.waitForFunction(
      () =>
        document
          .querySelector('#rvMessage')
          .textContent.includes('Desktop action ready'),
      null,
      { timeout: 3000 },
    )
    console.log('Compound request held for desktop consent')
    if(agentTest){
      await page.locator('#rvConsent button[value=cancel]').click()
      assert.ok(!existsSync(trace))
      assert.equal(await command.inputValue(),'open chrome and send a message')

    }
  }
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

if(agentTest)for(const wave of ['task.wav','out/voice-test/801.wav','out/voice-test/803.wav'])await run(async page=>{
      writeFileSync(trace,'')
      const continuous=wave==='task.wav'
      await page.locator('#rvTalk').click()
      await page.locator('#rvAllow').waitFor({timeout:22000}).catch(async err=>{
        console.log('Microphone status',await page.locator('#rvMessage').textContent())
        throw err
      })
      const goal=await page.locator('#rvGoal').inputValue()
      console.log('Windows synthesized Hinglish through offline ASR:',goal)
      if(continuous){
        assert.match(goal,/screen/i)
        assert.match(goal,/desktop|report/i)
      }else{
        assert.ok(goal.split(/\s+/).length>=4)
        assert.match(goal,wave.includes('801')?/music|youtube|search/i:/world|save|likho/i)
      }
      assert.ok(await page.locator('#rvContinue').isChecked())
      if(!continuous)await page.locator('#rvContinue').uncheck()
      await page.locator('#rvAllow').click()
      if(continuous)await page.waitForSelector('#mic[aria-pressed=true]',{state:'attached',timeout:9000})
      const rows=()=>existsSync(trace)&&readFileSync(trace,'utf8').trim()?readFileSync(trace,'utf8').trim().split('\n').map(s=>JSON.parse(s)):[]
      async function waitFor(check){
        for(let i=0;i<80;i++){
          if(check(rows()))return
          await page.waitForTimeout(200)
        }
        throw Error(JSON.stringify([rows(),(await page.locator('body').innerText()).slice(-700)]))
      }
      await waitFor(r=>r.some(t=>t.history>0))
      assert.ok(rows().every(t=>t.frame && t.goal===goal && t.preferences.includes('Hinglish')))
      await page.waitForTimeout(1500)
      const next='Ab isi ko dobara dekho'
      await page.evaluate(text=>window.sky.call('submit',text),next)
      await waitFor(r=>r.some(t=>t.goal===next && t.memory.some(m=>m.goal===goal)))
      console.log('PASS Hinglish audio -> consent -> capture -> wait -> re-observe -> follow-up memory (simulated planner)')
},wave)
}finally{if(agentTest)writeFileSync(main,original)}
clearTimeout(watchdog)
