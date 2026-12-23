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
      const metric=['flash','plus','mini','glm'][[...fleet,'thinkingmachines/inkling-2-mini','zai-org/glm-5.3-flash'].indexOf(model)]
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
        dynamic.headers(metric,new Headers(),cooldown.get(key))
        trace({ model, status: 'network', ms: clock() - start })
        error = e
        continue
      } finally {
        clearTimeout(timer)
      }
      dynamic.headers(metric,response.headers)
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
      dynamic.headers(metric,response.headers,cooldown.get(key))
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
    /^(?:(?:hey )?jarvis[, ]+)?(?:please )?(?:stop|cancel|abort|freeze|never\s*mind|hold on|shut up|relax|stop there|stop spamming)[.!?]*$/i.test(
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
export function labelForApp(text) {
  if (typeof text!=='string') return
  const app=/^(?:(?:hey )?jarvis[, .!]+)?(?:please )?(?:open|launch|start) (?:the )?(notepad|calculator|paint|(?:google )?chrome(?: browser)?)(?: please)?[.!?]*$/i.exec(text.trim().replace(/\s+/g,' '))?.[1]?.toLowerCase()
  return app?.includes('chrome') ? 'chrome' : app
}

export function appPath(label,env,exists,join) {
  if(label==='chrome'){
    for(const root of [env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA]){
      if(!root)continue
      const path=join(root,'Google','Chrome','Application','chrome.exe')
      if(exists(path))return path
    }
    return
  }
  const apps={notepad:'notepad.exe',calculator:'calc.exe',paint:'mspaint.exe'}
  if(Object.hasOwn(apps,label))return join(env.SystemRoot,'System32',apps[label])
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

export async function ask(question, key, signal, send = fetch, model = fleet[0]) {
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
  const r = await routedChat(send, endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    body: JSON.stringify(body),
  }, {models: process.env.RAVERO_EXTRA_MODELS==='1'?[...fleet,'thinkingmachines/inkling-2-mini','zai-org/glm-5.3-flash']:fleet,trace: data=>handoff.trace(data)})
  if (!r.ok) throw Error('Question failed (HTTP ' + r.status + ')')
  return (await r.json()).choices?.[0]?.message?.content || ''
}
