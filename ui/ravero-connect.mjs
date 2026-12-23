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
  login.onclick = async () => {
    working = true
    update()
    try {
      text('Checking your local Codex sign-in…')
      let info = await call('codexStatus')
      if (!info.isolated) {
        phase = 'codexCancelPrepare'
        update()
        text('Preparing the official Codex sign-in component…')
        const prep = await call('codexPrepare', 'direct')
        phase = ''
        if (!prep?.ok)
          throw Error(
            prep?.code === 'cancelled'
              ? 'Download cancelled.'
              : 'Codex download failed. Check your connection and try again.',
          )
        info = await call('codexStatus')
      }
      if (!info.loggedIn) {
        phase = 'codexCancelLogin'
        update()
        text(
          'Finish signing in with ChatGPT in your browser, then come back here.',
        )
        const auth = await call('codexLogin')
        phase = ''
        if (!auth?.ok) throw Error('ChatGPT sign-in did not finish. Try again.')
        info = await call('codexStatus')
      }
      if (!info.loggedIn || !info.isolated)
        throw Error('Could not confirm your Codex session. Please retry.')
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
