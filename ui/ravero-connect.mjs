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
