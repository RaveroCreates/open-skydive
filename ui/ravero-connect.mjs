import { formatCodexProgress } from './launch.mjs'
export function mountRavero(call, state, finish) {
  const el = (id) => document.getElementById(id)
  const panel = el('rvSetup'),
    login = el('rvLogin'),
    save = el('rvSave'),
    key = el('rvKey'),
    message = el('rvStatus'),
    manage = el('rvManage'),
    later = el('rvLater')
  const text = (s, error = false) => {
    message.textContent = s
    message.dataset.error = String(error)
  }
  let connected = false,
    working = false,
    phase = ''
  function update() {
    login.disabled = working || connected
    save.disabled = working || !connected || !key.value.trim()
    key.disabled = working
    later.disabled = working && !phase
    later.textContent = phase
      ? 'Cancel'
      : state.ready
        ? 'Close'
        : 'Set up later'
  }
  function open() {
    key.value = ''
    connected = false
    login.textContent = state.ready
      ? 'Confirm ChatGPT account'
      : 'Sign in with ChatGPT'
    el('rvAccount').textContent = state.ready
      ? 'Confirm your account to replace the key.'
      : 'Use your ChatGPT plan through Codex.'
    text('')
    update()
    panel.showModal()
  }
  function close() {
    if (working) {
      if (phase) call(phase).catch(() => {})
      return
    }
    key.value = ''
    panel.close()
  }
  panel.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  panel.onkeydown = (e) => e.stopPropagation()
  manage.hidden = false
  manage.onclick = open
  later.onclick = close
  const signIn = createSignIn(call, state.bundled, (next, status) => {
    phase = next
    update()
    text(status)
  })
  login.onclick = async () => {
    working = true
    update()
    try {
      const info = await signIn()
      connected = true
      login.textContent = '✓ Connected'
      el('rvAccount').textContent =
        'Using your signed-in Codex account' +
        (info.planType ? ' · ' + info.planType : '')
      text(
        key.value
          ? 'Ready to check your key.'
          : 'Paste your Munito key to finish.',
      )
    } catch (e) {
      text(e.message, true)
    } finally {
      working = false
      phase = ''
      update()
      if (connected) key.focus()
    }
  }
  key.oninput = update
  key.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Enter' && !save.disabled) save.click()
  }
  save.onclick = async () => {
    working = true
    update()
    text('Checking Munito and saving your settings…')
    try {
      const result = await call('raveroConnect', key.value.trim())
      key.value = ''
      if (!result?.ravero?.ready)
        throw Error('Setup was interrupted. Try again.')
      localStorage.setItem('brain', 'single')
      localStorage.setItem('askPolicy', 'always')
      localStorage.setItem('ttsEnabled', 'on')
      localStorage.setItem('speechPack', 'zh-en')
      localStorage.setItem('speechLanguage', 'en')
      localStorage.setItem('language', 'en')
      text('Connected. Opening Ravero…')
      await finish()
      panel.close()
    } catch (e) {
      text(e.message, true)
    } finally {
      working = false
      update()
    }
  }
  if (!state.ready) open()
  return (progress) => {
    if (phase === 'codexCancelPrepare')
      text(formatCodexProgress(progress, true) || 'Preparing Codex…')
  }
}

function statusError(code) {
  const messages = {
    cancelled: 'Sign-in cancelled. Click Sign in with ChatGPT to resume.',
    busy: 'A sign-in is already open. Finish it in your browser or cancel it first.',
    timeout: 'Codex timed out. Check the browser window and retry.',
    codexAccountUnavailable:
      'Codex could not use this account. Check your ChatGPT plan and workspace access.',
    codexUnauthenticated:
      'ChatGPT did not confirm sign-in. Complete the browser prompt, then retry.',
    codexIsolation:
      'Codex failed its read-only configuration check. Check your Codex profile and provider settings.',
    codexMissing:
      'Windows could not start Codex. Check whether Windows blocked the app or reinstall Ravero.',
    codexQuota: 'Codex reported a usage limit. Try again after it resets.',
    invalid: 'Codex returned an invalid login link. No browser was opened.',
    network:
      'Codex could not start or connect. Check your internet connection and whether Windows blocked Codex.',
    service: 'Codex is temporarily unavailable. Please try again later.',
    selfCheckFailed: 'The downloaded component did not pass its startup check.',
    checksumMismatch: 'The downloaded file did not match the verified release.',
  }
  return Error(
    Object.hasOwn(messages, code)
      ? messages[code]
      : 'Unable to prepare Codex. Check your connection and try again.',
  )
}
export function createSignIn(call, bundled, progress) {
  let prepared = !!bundled
  return async () => {
    progress('', 'Checking your local Codex sign-in…')
    let info = await call('codexStatus')
    if (!prepared && info.installed === false && info.code === 'codexMissing') {
      progress(
        'codexCancelPrepare',
        'Preparing the official Codex sign-in component…',
      )
      const prep = await call('codexPrepare', 'direct')
      if (!prep?.ok) throw statusError(prep?.code)
      prepared = true
      progress('', 'Starting Codex…')
      info = await call('codexStatus')
    }
    if (!info.isolated) throw statusError(info.code)
    if (info.loggedIn) return info
    progress(
      'codexCancelLogin',
      'Finish signing in with ChatGPT in your browser, then come back here.',
    )
    const auth = await call('codexLogin')
    progress('', 'Confirming your ChatGPT account…')
    if (auth?.code === 'cancelled') throw statusError(auth.code)
    info = await call('codexStatus')
    if (info.isolated && info.loggedIn) return info
    throw statusError(auth?.ok ? info.code : auth?.code)
  }
}

// The launcher accepts one utterance per click. Desktop capture still requires
// the existing explicit launch button, even after a voice request.
export function mountCommands({ call, openMic, endMic, device, launch }) {
  const el = (id) => document.getElementById(id)
  const input = el('quickCommand'),
    talk = el('rvTalk'),
    run = el('rvRun'),
    bar = el('rvBar'),
    meter = el('rvLevel')
  let listening = false,
    timer,
    levelAt = 0,
    levelTimer,
    serial = 0,
    heardSound = false
  let correction = ''
  const message = (value) => {
    if (!el('launch').hidden && !bar.hidden) {
      el('rvMessage').textContent = correction
        ? correction + ' · ' + value
        : value
      return
    }
    if (!document.body.classList.contains('desktop')) return
    const badge = el('raveroRoute')
    clearTimeout(badge.routeTimer)
    badge.hidden = false
    badge.textContent = value
    badge.routeTimer = setTimeout(() => {
      badge.textContent = badge.dataset.info || ''
      badge.hidden = !badge.textContent
    }, 6500)
  }
  function end() {
    clearTimeout(levelTimer)
    el('mic').style.removeProperty('--rv-volume')
    if (!listening) return
    listening = false
    ++serial
    clearTimeout(timer)
    endMic()
    talk.textContent = 'Speak'
    talk.setAttribute('aria-pressed', 'false')
    meter.value = 0
    input.readOnly = false
    run.disabled = el('rvChrome').disabled = false
  }
  function cancel(reason) {
    if (!listening) return
    end()
    call('mic', false).catch(() => {})
    message(reason)
  }
  function level(samples, desktop = false) {
    let peak = 0
    for (const v of samples) peak = Math.max(peak, Math.abs(v))
    if (peak > 0.015) heardSound = true
    const now = performance.now()
    if (now - levelAt < 45) return
    levelAt = now
    const strength = Math.min(1, Math.sqrt(peak * 3))
    if (!desktop) meter.value = strength
    else {
      const mic = el('mic')
      mic.style.setProperty('--rv-volume', Math.round(strength * 100) + '%')
      clearTimeout(levelTimer)
      levelTimer = setTimeout(
        () => mic.style.removeProperty('--rv-volume'),
        200,
      )
    }
  }
  async function execute(spoken=false) {
    if (listening || run.disabled || input.disabled || bar.hidden) return
    const text = input.value.trim()
    if (!text) {
      message('Type a command or click Speak.')
      input.focus()
      return
    }
    run.disabled = true
    message('Received “' + text + '”')
    try {
      if (await call('rvCommand', text)) {
        if (input.value.trim() === text) input.value = ''
      } else {
        const scope=launch.scope()
        message('Desktop action ready. Review screen access.')
        const dialog=el('rvConsent')
        el('rvScope').textContent='Allow control of '+scope+'?'
        el('rvGoal').value=text
        el('rvContinue').checked=spoken
        dialog.returnValue=''
        dialog.showModal()
        await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
        if(dialog.returnValue!=='allow'||bar.hidden||scope!==launch.scope()){
          message('Cancelled. No screen access granted.')
          return
        }
        const task=el('rvGoal').value.trim()
        if(!task)return message('Empty request. Nothing was sent.')
        await launch.runTask(task,el('rvContinue').checked)
      }
    } catch (e) {
      message(e.message)
    } finally {
      run.disabled = false
    }
  }
  input.addEventListener('keydown', (e) => {
    if (bar.hidden || e.isComposing || e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) void execute()
  })
  input.addEventListener('input', () => {
    correction = ''
    input.title = ''
  })
  run.onclick = () => void execute()
  el('rvChrome').onclick = () => {
    correction = ''
    input.value = 'Open Chrome'
    void execute()
  }
  talk.onclick = async () => {
    if (listening) return cancel('Mic off')
    if (input.disabled || el('launch').hidden) return
    correction = ''
    const id = ++serial
    listening = true
    heardSound = false
    talk.textContent = 'Stop mic'
    talk.setAttribute('aria-pressed', 'true')
    run.disabled = el('rvChrome').disabled = input.readOnly = true
    message('Starting microphone…')
    timer = setTimeout(
      () =>
        cancel(
          heardSound
            ? 'Mic off · No clear words. Try again.'
            : 'Mic off · No audio detected. Check your Windows input device.',
        ),
      35000,
    )
    try {
      const rate = await call('mic', 'launcher')
      if (id !== serial) return
      if (!rate) throw Error('Microphone unavailable.')
      const opened = await openMic(rate, {
        deviceId: device(),
        onSamples(data) {
          if (id !== serial) return
          level(data)
          window.sky.audio(data)
        },
        onEnded: () => cancel('Microphone disconnected.'),
      })
      if (id !== serial) return
      if (!opened) return cancel('Microphone could not start.')
      message('Listening · Say “open Chrome”')
    } catch (e) {
      if (id === serial)
        cancel(
          e.name === 'NotAllowedError'
            ? 'Allow desktop apps under Windows Settings → Privacy & security → Microphone.'
            : e.message,
        )
    }
  }
  document.addEventListener(
    'click',
    (e) => {
      if (listening && !bar.contains(e.target)) cancel('Mic off')
    },
    true,
  )
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel('Mic off')
  })
  document.addEventListener('keydown', (e) => {
    if (listening && e.key === 'Escape') cancel('Mic off')
  })
  return {
    message,
    level,
    end,
    ready(pack) {
      if (listening) message(pack==='india'?'Hinglish · Listening for your task':'Listening · Say “open Chrome”')
    },
    heard({ text, final, original }) {
      if (!listening || bar.hidden || el('launch').hidden) return
      input.value = text
      if (!final) {
        message('Hearing “' + text + '”')
        return
      }
      end()
      correction = original ? '“' + original + '” → “' + text + '”' : ''
      input.title = correction
      void execute(true)
    },
  }
}
