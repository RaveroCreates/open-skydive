// Ravero changes to Open Skydive 0.6.4. Only retry before a response is exposed.
import { randomUUID } from 'node:crypto'
import { dynamic } from './dynamic.mjs'
import { handoff } from './handoff.mjs'
import { parseResult } from '../src/actions.mjs'
export const endpoint = 'https://api.munito.ai/inference/v1/chat/completions'
export const fleet = [
  'deepseek-ai/deepseek-v4.1-flash-1017',
  'deepseek-ai/deepseek-v4.1-flash-1214',
]
export function retryDelay(value, now) {
  if (!value) return 30000
  const seconds = Number(value)
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now
  return Number.isFinite(ms) ? Math.max(1000, ms) : 30000
}
export function makeRouter(clock = Date.now) {
  const cooldown = new Map()
  // Opaque per-session prefix affinity. No credential or screen data in the key.
  const affinity = randomUUID()
  return async function route(
    send,
    url,
    init,
    { models = fleet, trace = () => {}, timeout = 9500 } = {},
  ) {
    if (url !== endpoint) return send(url, init)
    const source = JSON.parse(init.body)
    if (!models.includes(source.model)) return send(url, init)
    let last, error
    for (const model of new Set([source.model, ...models])) {
      init.signal?.throwIfAborted()
      const metric = ['flash', 'plus', 'mini', 'glm'][
        [
          ...fleet,
          'thinkingmachines/inkling-2-mini',
          'zai-org/glm-5.3-flash',
        ].indexOf(model)
      ]
      const key = model
      if ((cooldown.get(key) || 0) > clock()) continue
      const body = { ...source, model, prompt_cache_key: affinity }
      delete body.thinking
      if (model.startsWith('deepseek-ai/')) body.reasoning_effort = 'none'
      else delete body.reasoning_effort
      const start = clock()
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), timeout)
      let response
      try {
        response = await send(url, {
          ...init,
          redirect: 'error',
          body: JSON.stringify(body),
          signal: init.signal
            ? AbortSignal.any([init.signal, ctl.signal])
            : ctl.signal,
        })
      } catch (e) {
        init.signal?.throwIfAborted()
        if (!ctl.signal.aborted && !(e instanceof TypeError)) throw e
        cooldown.set(key, clock() + 15000)
        dynamic.headers(metric, new Headers(), cooldown.get(key))
        trace({ model, status: 'network', ms: clock() - start })
        error = e
        continue
      } finally {
        clearTimeout(timer)
      }
      dynamic.headers(metric, response.headers)
      trace({ model, status: response.status, ms: clock() - start })
      if (![408, 429, 500, 502, 503, 504].includes(response.status)) {
        await last?.body?.cancel().catch(() => {})
        return response
      }
      await last?.body?.cancel().catch(() => {})
      last = response
      let code
      if (response.status === 429)
        code = (
          await response
            .clone()
            .json()
            .catch(() => null)
        )?.error?.code
      const now = clock()
      const until =
        code === 'free_daily_limit_exceeded'
          ? (Math.floor(now / 86400000) + 1) * 86400000
          : 0
      cooldown.set(
        key,
        Math.max(
          until,
          now + retryDelay(response.headers.get('retry-after'), now),
        ),
      )
      dynamic.headers(metric, response.headers, cooldown.get(key))
    }
    if (last) return last
    throw (
      error ||
      Error(
        'All enabled Munito models are cooling down. Wait for the rate limit to reset.',
      )
    )
  }
}
export const routeMunito = makeRouter()

// Adapted from Freefall backend/server.py and app/hud.js, MIT, see ravero/Freefall-LICENSE.txt.
export function voiceStop(text) {
  const phrase = text.trim()
  return (
    phrase.split(/\s+/).length <= 12 &&
    /^(?:(?:hey )?jarvis[, ]+)?(?:please )?(?:stop|cancel|ruk jao|ruko|bas karo|रुको|रुक जाओ|बस करो|abort|freeze|never\s*mind|hold on|shut up|relax|stop there|stop spamming)[.!?]*$/i.test(
      phrase,
    )
  )
}
export class AdaptiveSpeech {
  floor = 0.004
  duration = 0
  push(samples) {
    let energy = 0
    for (const v of samples) energy += v * v
    const rms = Math.sqrt(energy / Math.max(samples.length, 1))
    if (rms >= Math.max(0.006, this.floor * 2.8))
      this.duration += samples.length / 16000
    else {
      this.duration = 0
      this.floor = this.floor * 0.96 + rms * 0.04
    }
    return this.duration >= 0.35
  }
}
export function localTarget(task) {
  if (
    !task.config?.axTree ||
    task.config.dual ||
    task.config.dryRun ||
    task.controls ||
    task.landmarks ||
    task.reviewing ||
    task.verifyingGoal ||
    task.walkthrough ||
    task.rounds !== 1 ||
    task.history?.length ||
    task.config.instructions ||
    !task.axContext?.active ||
    task.axContext.consumed
  )
    return
  const match =
    /^(show|highlight|mark|click) (?:the )?([a-z0-9][a-z0-9 -]{0,42})$/i.exec(
      task.goal?.trim(),
    )
  if (!match) return
  const click = match[1].toLowerCase() === 'click' && !task.config.guide
  if (
    click &&
    !/^(next tab|previous tab|settings|help|search|home|view|zoom in|zoom out)$/i.test(
      match[2],
    )
  )
    return
  const list = task.axContext.promptControls({ allowReadOnly: !click }) || []
  const matches = list.filter(
    (c) => c.name?.toLowerCase() === match[2].toLowerCase(),
  )
  if (matches.length !== 1) return
  try {
    return parseResult(
      JSON.stringify({
        actions: [{ name: click ? 'click' : 'mark', target: matches[0].id }],
      }),
      undefined,
      task.axContext,
    )
  } catch {
    return undefined
  }
}
export function compactImage(task, image, nativeImage) {
  if (
    !nativeImage ||
    task.rounds !== 1 ||
    task.unit ||
    task.landmarks ||
    task.controls ||
    task.reviewing ||
    task.verifyingGoal ||
    task.walkthrough ||
    task.validationFeedback ||
    /small|fine|read|ocr|detail|tiny|exact|pixel|draw|type/i.test(
      task.goal || '',
    )
  )
    return
  const frame = nativeImage.createFromDataURL(image)
  const { width, height } = frame.getSize()
  const scale = Math.min(960 / width, 640 / height)
  if (!(scale > 0 && scale < 1)) return
  const size = {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
  return {
    size,
    image:
      'data:image/jpeg;base64,' +
      frame
        .resize({ ...size, quality: 'good' })
        .toJPEG(82)
        .toString('base64'),
  }
}

// Only skip the remaining wait when a new frame has visibly changed and settled.
export async function settleAfterInput(ms, signal, delay, before, sample) {
  if (!before) return delay(ms, signal)
  const end = performance.now() + ms
  let previous
  for (let i = 0; i < 3 && performance.now() + 40 < end; i++) {
    await delay(38, signal)
    signal.throwIfAborted()
    let current
    try {
      current = await sample()
    } catch {
      signal.throwIfAborted()
      break
    }
    signal.throwIfAborted()
    if (current && current !== before && current === previous) return
    previous = current
  }
  if (performance.now() < end)
    await delay(Math.ceil(end - performance.now()), signal)
}
const appNames = new Map(
  ['notepad', 'calculator', 'paint', 'chrome'].map((name) => [name, name]),
)
appNames.set('google chrome', 'chrome')
appNames.set('chrome browser', 'chrome')
appNames.set('google chrome browser', 'chrome')
const appRequest =
  /^(?:please )?(open|launch|start) (?:the )?([a-z]+(?: [a-z]+){0,2}?)(?: please)?[.!?]*$/i

export function labelForApp(text) {
  if (typeof text !== 'string') return
  const phrase = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:hey )?jarvis[, .!]+/i, '')
  const match = appRequest.exec(phrase)
  if (match) return appNames.get(match[2].toLowerCase())
}

// Compare short vocabulary entries only. A transposition counts as one edit.
function distance(a, b) {
  let prev,
    row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      const sub = row[j - 1] + Number(a[i - 1] !== b[j - 1])
      next[j] = Math.min(sub, row[j] + 1, next[j - 1] + 1)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], prev[j - 2] + 1)
    }
    prev = row
    row = next
  }
  return row[b.length]
}
function soundKey(word) {
  return word
    .replace(/ph/g, 'f')
    .replace(/ch(?=r)|ck|c(?![eiy])/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/e$/, '')
    .replace(/[aeiouy]+/g, 'a')
    .replace(/(.)\1+/g, '$1')
}
// A weak match is usable only when followed by a complete known command.
function similarity(word, target) {
  if (word === target) return 3
  if (
    word.length < 4 ||
    target.length < 5 ||
    Math.abs(word.length - target.length) > 2
  )
    return 0
  const a = soundKey(word),
    b = soundKey(target)
  if (a[0] !== b[0]) return 0
  if (a === b || distance(word, target) <= 1) return 2
  if (
    word.length >= 5 &&
    target.length >= 6 &&
    a.slice(0, 2) === b.slice(0, 2) &&
    distance(word, target) <= 2 &&
    distance(a, b) <= 2 &&
    [...b.slice(2)].some((c) => c !== 'a' && a.slice(2).includes(c))
  )
    return 1
  return 0
}

// Require acoustic evidence in the caller. This is not a stand-alone wake gate.
export function corroboratesWake(text,keyword){
  const first=/^(?:hey[, ]+)?([a-z]+)/i.exec(text.trim())?.[1]
  return !!first && similarity(first.toLowerCase(),keyword.toLowerCase())>0
}

function repairApp(text) {
  const request = appRequest.exec(text.replace(/\s+/g, ' '))
  if (!request || labelForApp(text)) return text
  const heard = request[2].toLowerCase()
  // Only repair a single app target. Do not consume more words as arguments.
  if (
    heard.includes(' ') &&
    !appNames.has(heard.replaceAll(' ', '')) &&
    !heard.startsWith('google ')
  )
    return text
  const scores = new Map()
  for (const [name, id] of appNames) {
    if (
      heard.split(' ').length !== name.split(' ').length &&
      heard.replaceAll(' ', '') !== name
    )
      continue
    const before = heard.split(' '),
      after = name.split(' ')
    if (
      before.length > 1 &&
      after.length > 1 &&
      before.slice(0, -1).join(' ') !== after.slice(0, -1).join(' ')
    )
      continue
    const score =
      heard.replaceAll(' ', '') === name
        ? 3
        : similarity(before.at(-1), after.at(-1))
    // Short app names are often ordinary words. Preserve their vowel sounds.
    if (score < 3 && after.at(-1).length <= 5) continue
    if (score >= 2) scores.set(id, Math.max(score, scores.get(id) || 0))
  }
  const choices = [...scores].sort((a, b) => b[1] - a[1])
  if (!choices.length || choices[0][1] === choices[1]?.[1]) return text
  return request[1] + ' ' + choices[0][0]
}

// Restrict correction to a complete launch request. Never substitute arguments,
// free dictation or commands containing multiple actions.
const vocabulary = new Map()
export function setSpeechVocabulary(names) {
  vocabulary.clear()
  for (const name of names) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9 ]{3,44}$/i.test(name))
      continue
    const key = name.trim().toLowerCase()
    if (
      key.split(' ').length > 4 ||
      /\b(?:uninstall|remove|delete|reset|and|then|setup|install|admin|update)\b/.test(
        key,
      )
    )
      continue
    if (!appNames.has(key)) vocabulary.set(key, name)
    if (vocabulary.size >= 400) break
  }
}
function localTerm(name) {
  const key = name.toLowerCase()
  if (vocabulary.has(key)) return vocabulary.get(key)
  if (key.length < 6) return
  let match
  for (const [term, display] of vocabulary) {
    if (
      term.split(' ').length !== key.split(' ').length ||
      similarity(key, term) < 2
    )
      continue
    if (match) return
    match = display
  }
  return match
}
// A second acoustic pass can resolve a single ambiguous app slot. It cannot
// authorize actions or provide a verb missing from the transcription.
export function acousticLaunch(text, hint) {
  if (!hint || appNames.get(hint) !== hint) return
  const phrase = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
  if (
    !/^[a-z ]{4,48}$/.test(phrase) ||
    /\b(?:mat|nahi|nahin|never|dont|cancel|and|then|or|stop)\b/.test(phrase)
  )
    return
  const prefix = /^(?:open|launch|start) (.+)$/.exec(phrase)
  const suffix =
    /^(.+?) (?:ko )?(khol[a-z]{0,2}|khol ?(?:do|de)|open [a-z]{3,8}(?: do| de)?)$/.exec(
      phrase,
    )
  if (!prefix && !suffix) return
  if (suffix) {
    const verb = suffix[2].replaceAll(' ', '')
    if (
      ![
        'kholo',
        'kholdo',
        'kholde',
        'openkaro',
        'openkardo',
        'openkarde',
        'openkarna',
      ].some((v) => soundKey(verb) === soundKey(v))
    )
      return
  }
  const spoken = (prefix || suffix)[1]
  if (spoken.split(' ').length > 2) return
  const a = spoken.replaceAll(' ', '')
  const key = soundKey(a),
    expected = soundKey(hint)
  if (
    suffix &&
    key.length >= 3 &&
    expected.length === key.length + 1 &&
    expected.endsWith(key)
  )
    return 'open ' + hint
  if (key[0] !== expected[0] || Math.abs(a.length - hint.length) > 2) return
  if (key !== expected && distance(a, hint) > Math.floor(hint.length / 3))
    return
  return 'open ' + hint
}

// Recover a merged wake + app token only with acoustic wake evidence,
// a close wake prefix and a complete supported command after the split.
export function splitWakeLaunch(text, wakeWord) {
  const target = wakeWord.toLowerCase()
  const head = /^[a-z]+/i.exec(text)?.[0]
  if (!head) return
  for (
    let n = Math.max(4, target.length - 2);
    n <= Math.min(head.length - 3, target.length + 1);
    n++
  ) {
    if (!similarity(head.slice(0, n).toLowerCase(), target)) continue
    const body = text.slice(n)
    if (
      ![...appNames.keys()].some((name) =>
        body.toLowerCase().startsWith(name + ' '),
      )
    )
      continue
    const command = speechLaunch(body)
    if (labelForApp(command)) return command
  }
}

function speechLaunch(text) {
  const normalized = text.trim().replace(/\s+/g, ' ')
  const joined = /^(open|launch|start)([a-z]+)[.!?]*$/i.exec(normalized)
  if (joined && appNames.has(joined[2].toLowerCase()))
    return joined[1] + ' ' + joined[2]
  const hindi =
    /^([a-z][a-z0-9 ]{1,44}?) (?:ko )?(?:khol(?:o| do| de| dijiye)|open kar(?:o| do| de|na))[.!?]*$/i.exec(
      normalized,
    )
  const name = hindi?.[1]
  const input = name ? 'open ' + name : normalized
  const fixed = repairApp(input)
  if (labelForApp(fixed)) return fixed
  const request = /^(open|launch|start) ([a-z][a-z0-9 ]{3,44})[.!?]*$/i.exec(
    input,
  )
  if (
    !request ||
    /\b(?:not|never|mat|nahi|and|then|or|aur)\b/i.test(request[2])
  )
    return text
  const known = localTerm(request[2])
  return known ? request[1] + ' ' + known : text
}

export function wakeListener(clock = Date.now, allowTask = false) {
  let until = 0
  return (parsed) => {
    const pending = clock() < until
    until = 0
    if (!parsed) return
    if (parsed.addressed) {
      if (!parsed.command) until = clock() + 4500
      return parsed
    }
    // Only an explicitly enabled desktop listener accepts a free-form continuation.
    if (pending && (allowTask || labelForApp(parsed.command)))
      return { ...parsed, addressed: true }
    return parsed
  }
}

export function speechCommand(raw, wakeWord = 'Jarvis') {
  const original = raw.trim()
  const target = wakeWord.toLowerCase()
  const phrase = original.replace(/^hey[\s,.!]+/i, '')
  const prefix = /^([a-z]{1,16})(?=$|[\s,.!?:-])/i.exec(phrase)
  const candidates = []
  if (prefix && /^[a-z]{4,16}$/.test(target)) {
    const head = prefix[1]
    const add = (word, end) => {
      if (/^[.:-][a-z0-9/]/i.test(phrase.slice(end))) return
      const strength = similarity(word.toLowerCase(), target)
      if (!strength) return
      const body = phrase.slice(end).replace(/^[\s,.!?:-]+/, '')
      const command = speechLaunch(body)
      if (
        strength < 3 &&
        body &&
        !labelForApp(command) &&
        !voiceStop(command) &&
        !/^ask[,: ]+\S/i.test(command)
      )
        return
      candidates.push({ strength, command, rawName: phrase.slice(0, end) })
    }
    add(head, head.length)
    const split = /^[a-z]{2,4}[ -]+([a-z]{2,5})(?=$|[\s,.!?:-])/i.exec(phrase)
    if (
      split &&
      /^[^aeiou]/i.test(split[1]) &&
      split[0].replace(/[ -]/g, '').length <= target.length + 1
    )
      add(split[0].replace(/[ -]/g, ''), split[0].length)
  }
  const match = candidates.sort((a, b) => b.strength - a.strength)[0]
  const command = match ? match.command : speechLaunch(original)
  return {
    addressed: !!match,
    command,
    corrected: match
      ? match.rawName.toLowerCase() !== target || !original.endsWith(command)
      : command !== original,
  }
}
export function appPath(label, env, exists, join) {
  if (label === 'chrome') {
    for (const root of [
      env.ProgramW6432,
      env.ProgramFiles,
      env['ProgramFiles(x86)'],
      env.LOCALAPPDATA,
    ]) {
      if (!root) continue
      const path = join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')
      if (exists(path)) return path
    }
    return
  }
  const apps = {
    notepad: 'notepad.exe',
    calculator: 'calc.exe',
    paint: 'mspaint.exe',
  }
  if (Object.hasOwn(apps, label))
    return join(env.SystemRoot, 'System32', apps[label])
}

// External sharing requires an explicit second endpoint and separate credential.
// There is no retry once any response stream has reached the action parser.
export function withBackup(route, env) {
  let blockedUntil = 0
  return async function (send, url, init, options) {
    const target = env.RAVERO_BACKUP_URL
    if (
      !target ||
      !env.RAVERO_BACKUP_KEY ||
      !env.RAVERO_BACKUP_MODEL ||
      url !== endpoint ||
      blockedUntil > Date.now()
    )
      return route(send, url, init, options)
    const remote = new URL(target)
    if (
      remote.protocol !== 'https:' ||
      remote.username ||
      remote.password ||
      remote.search ||
      remote.hash ||
      !remote.pathname.endsWith('/chat/completions')
    )
      throw Error('Invalid backup URL')
    let primary
    try {
      primary = await route(send, url, init, options)
      if (![408, 429, 500, 502, 503, 504].includes(primary.status))
        return primary
    } catch (e) {
      init.signal?.throwIfAborted()
      if (
        !(e instanceof TypeError) &&
        !['TimeoutError', 'AbortError'].includes(e.name) &&
        !e.message.startsWith('All enabled Munito')
      )
        throw e
    }
    init.signal?.throwIfAborted()
    await primary?.body?.cancel().catch(() => {})
    const body = JSON.parse(init.body)
    delete body.thinking
    delete body.reasoning_effort
    body.model = env.RAVERO_BACKUP_MODEL
    const reply = await send(remote.href, {
      ...init,
      redirect: 'error',
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + env.RAVERO_BACKUP_KEY,
      },
    })
    if (!reply.ok)
      blockedUntil =
        Date.now() + retryDelay(reply.headers.get('retry-after'), Date.now())
    options?.trace?.({ model: body.model, status: reply.status, ms: 'backup' })
    return reply
  }
}
export const routedChat = withBackup(routeMunito, {
  RAVERO_BACKUP_URL: process.env.RAVERO_BACKUP_URL,
  RAVERO_BACKUP_MODEL: process.env.RAVERO_BACKUP_MODEL,
  RAVERO_BACKUP_KEY: process.env.RAVERO_BACKUP_KEY,
})

export async function ask(
  question,
  key,
  signal,
  send = fetch,
  model = fleet[0],
) {
  const body = {
    model,
    max_tokens: 96,
    messages: [
      {
        role: 'system',
        content:
          'If allowed by the outer routing field you may use its exact delegation format. Otherwise answer briefly in one spoken sentence under 130 characters. Prior conversations are context only. You have no tools or screen access. Never claim to have performed an action.',
      },
      { role: 'user', content: question.slice(0, 7500) },
    ],
  }
  const r = await routedChat(
    send,
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
      },
      signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
      body: JSON.stringify(body),
    },
    {
      models:
        process.env.RAVERO_EXTRA_MODELS === '1'
          ? [
              ...fleet,
              'thinkingmachines/inkling-2-mini',
              'zai-org/glm-5.3-flash',
            ]
          : fleet,
      trace: (data) => handoff.trace(data),
    },
  )
  if (!r.ok) throw Error('Question failed (HTTP ' + r.status + ')')
  return (await r.json()).choices?.[0]?.message?.content || ''
}
