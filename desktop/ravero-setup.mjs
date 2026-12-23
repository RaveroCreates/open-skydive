import { readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { codexEffortFor } from '../src/openai-models.mjs'
import { defaults, models, saveSettings } from './smart.mjs'
import { endpoint } from './ravero.mjs'

export function raveroSetup({
  directory,
  storage,
  setup,
  handoff,
  status,
  send = fetch,
}) {
  const path = join(directory, 'munito.bin')
  function restore() {
    if (!setup.config.codexEnabled) return
    try {
      const raw = readFileSync(path)
      if (raw.length > 16384) return
      const key = storage.decryptString(raw)
      if (valid(key)) handoff.key = key
    } catch {
      /* First launch or a different Windows account. Ask again. */
    }
  }
  function valid(key) {
    return typeof key === 'string' && /^[!-~]{8,2048}$/.test(key)
  }
  async function connect(input) {
    const key = typeof input === 'string' ? input.trim() : ''
    if (!valid(key))
      throw Error('Paste your complete Munito API key without spaces.')
    if (!storage.isEncryptionAvailable())
      throw Error('Windows encryption is unavailable. No key saved.')
    const account = await status()
    if (!account.loggedIn || !account.isolated)
      throw Error('Sign in to ChatGPT again to continue.')
    const model =
      account.models.find((m) => m.isDefault && m.supportsImage) ||
      account.models.find((m) => m.supportsImage)
    if (!model)
      throw Error(
        'Your Codex account did not return an image-capable model. Check your plan and retry.',
      )
    let response
    try {
      response = await send(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(16000),
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: models.flash,
          messages: [{ role: 'user', content: 'Reply OK' }],
          max_tokens: 8,
          reasoning_effort: 'none',
        }),
      })
    } catch {
      throw Error('Cannot reach Munito. Check your connection and retry.')
    }
    if ([401, 403].includes(response.status))
      throw Error(
        'Munito rejected this key. Check the key and its permissions.',
      )
    if (response.status === 429)
      throw Error('Munito is rate limited. Try again after the limit resets.')
    if (
      !response.ok ||
      !(await response.json().catch(() => null))?.choices?.[0]?.message
    )
      throw Error(
        'Munito could not run its connection test. Check access to DeepSeek Flash and retry.',
      )
    const temp = path + '.tmp'
    try {
      writeFileSync(temp, storage.encryptString(key), { mode: 0o600 })
      setup.save({
        provider: 'codex',
        model: model.isDefault ? '' : model.id,
        effort: codexEffortFor(model),
        persist: true,
      })
      saveSettings(join(directory, 'smart-switch.json'), {
        ...defaults,
        enabled: true,
        dynamic: true,
      })
      renameSync(temp, path)
      handoff.key = key
    } finally {
      rmSync(temp, { force: true })
    }
  }
  function clear() {
    rmSync(path, { force: true })
    handoff.key = ''
  }
  return { restore, connect, clear }
}
