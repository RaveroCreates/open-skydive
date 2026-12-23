import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  makeRouter,
  withBackup,
  endpoint,
  fleet,
  AdaptiveSpeech,
  voiceStop,
  labelForApp,
  compactImage,
  localTarget,
  settleAfterInput,
} from '../desktop/ravero.mjs'
import { planChatVision } from '../desktop/chat-vision.mjs'
import { createAxContext, isAxClick } from '../src/actions.mjs'
import { loadConfig, selectModel } from '../desktop/config.mjs'
const init = {
  headers: { Authorization: 'Bearer alpha' },
  body: JSON.stringify({ model: fleet[0], messages: [] }),
}
const mock = (status) =>
  Response.json({ error: { code: 'free_daily_limit_exceeded' } }, { status })
test('midnight UTC restores daily model, successful fallback stays active until then', async () => {
  let now = 10
  const route = makeRouter(() => now),
    calls = []
  const send = async (url, opt) => {
    calls.push(JSON.parse(opt.body).model)
    return mock(calls.length === 1 ? 429 : 200)
  }
  await route(send, endpoint, init)
  await route(send, endpoint, init)
  now = 86400001
  await route(send, endpoint, init)
  assert.deepEqual(calls, [fleet[0], fleet[1], fleet[1], fleet[0]])
})
test('invalid authentication and invalid input never fan out', async () => {
  for (const status of [400, 401, 403]) {
    let n = 0
    await makeRouter()(
      async () => {
        n++
        return mock(status)
      },
      endpoint,
      init,
    )
    assert.equal(n, 1)
  }
})
test('429 honors retry-after, ordinary endpoints untouched', async () => {
  let now = 0
  const r = makeRouter(() => now),
    seen = []
  const send = async (url, i) => {
    seen.push(JSON.parse(i.body).model)
    return seen.length === 1
      ? new Response('{}', { status: 429, headers: { 'Retry-After': '20' } })
      : mock(200)
  }
  await r(send, endpoint, init)
  now = 19000
  await r(send, endpoint, init)
  now = 21000
  await r(send, endpoint, init)
  assert.deepEqual(seen, [fleet[0], fleet[1], fleet[1], fleet[0]])
  await r(
    async (url, o) => {
      assert.equal(o, init)
      return mock(401)
    },
    'https://example.org',
    init,
  )
})
test('cancel never starts a fallback', async () => {
  const ctl = new AbortController()
  let n = 0
  await assert.rejects(
    makeRouter()(
      async () => {
        n++
        ctl.abort()
        throw new TypeError()
      },
      endpoint,
      { ...init, signal: ctl.signal },
    ),
  )
  assert.equal(n, 1)
})
test('backup has separate credentials', async () => {
  const urls = []
  const fn = withBackup(makeRouter(), {
    RAVERO_BACKUP_KEY: 'beta',
    RAVERO_BACKUP_MODEL: 'vision',
    RAVERO_BACKUP_URL: 'https://example.org/v1/chat/completions',
  })
  await fn(
    async (url, i) => {
      urls.push(url)
      if (url === endpoint) return mock(503)
      assert.equal(i.headers.Authorization, 'Bearer beta')
      assert.equal(JSON.parse(i.body).model, 'vision')
      return mock(200)
    },
    endpoint,
    init,
  )
  assert.equal(urls.length, 3)
})
test('Freefall adaptive onset and short voice interrupt commands', () => {
  const a = new AdaptiveSpeech()
  for (let i = 0; i < 50; i++)
    assert.equal(a.push(new Float32Array(160)), false)
  for (let i = 0; i < 36; i++) a.push(new Float32Array(160).fill(0.1))
  assert.ok(a.duration >= 0.35)
  assert.ok(voiceStop('Jarvis, freeze!'))
  assert.ok(!voiceStop('click Stop'))
  assert.ok(!voiceStop('never stop typing'))
  assert.equal(labelForApp('Open Calculator'), 'calculator')
  assert.equal(labelForApp('open calculator & cmd'), undefined)
})
test('low resolution first frame only, retain details', () => {
  const fake = {
    createFromDataURL: () => ({
      getSize: () => ({ width: 1440, height: 810 }),
      resize: () => ({ toJPEG: () => Buffer.from('ok') }),
    }),
  }
  assert.equal(
    compactImage({ rounds: 1, goal: 'navigate' }, '', fake).size.width,
    960,
  )
  assert.equal(compactImage({ rounds: 2 }, '', fake), undefined)
  assert.equal(
    compactImage({ rounds: 1, goal: 'read text' }, '', fake),
    undefined,
  )
})
test('exact accessibility match retains the original action binding', () => {
  const axContext = createAxContext({
    observationId: 'o',
    windowId: 'w',
    candidates: [
      {
        name: 'Settings',
        id: 'c1',
        x: 200,
        y: 300,
        width: 40,
        height: 40,
        role: 'button',
      },
    ],
    bindings: {
      c1: {
        id: 'c1',
        windowId: 'w',
        rawRect: { x: 1, y: 1, width: 40, height: 40 },
      },
    },
  })
  const task = {
    goal: 'click Settings',
    rounds: 1,
    config: { axTree: true },
    axContext,
  }
  assert.equal(localTarget({ ...task, goal: 'click send' }), undefined)
  assert.ok(isAxClick(localTarget(task)?.[0]))
})
test('changed then stable frames end settling early', async () => {
  let reads = 0
  await settleAfterInput(
    220,
    new AbortController().signal,
    async () => {},
    'old',
    async () => {
      reads++
      return 'new'
    },
  )
  assert.equal(reads, 2)
})
test('actual chat planner retries 503 once then returns one validated action', async () => {
  const cfg = loadConfig('unused.env', {
    CHAT_BASE_URL: 'https://api.munito.ai/inference/v1',
    CHAT_MODEL: fleet[0],
    CHAT_API_KEY: 'dummy',
  })
  const requests = []
  const result = await planChatVision(
    selectModel(cfg, 'chat'),
    {
      config: { desktop: true },
      goal: 'highlight settings',
      rounds: 1,
      history: [],
      memory: [],
    },
    'data:image/jpeg;base64,AAAA',
    new AbortController().signal,
    async (url, opt) => {
      assert.equal(url, endpoint)
      const req = JSON.parse(opt.body)
      requests.push(req.model)
      assert.equal(req.reasoning_effort, 'none')
      if (requests.length === 1) return mock(503)
      return Response.json({
        choices: [
          {
            message: {
              content: '{"actions":[{"name":"click","x":420,"y":700}]}',
            },
            finish_reason: 'stop',
          },
        ],
      })
    },
  )
  assert.deepEqual(requests, fleet)
  assert.equal(result.length, 1)
})
test('speech-only question sends no screen and never executes actions', async () => {
  const { ask } = await import('../desktop/ravero.mjs')
  const reply = await ask(
    'what is TCP?',
    'fake',
    new AbortController().signal,
    async (url, opt) => {
      assert.equal(url, endpoint)
      assert.ok(!opt.body.includes('image_url'))
      assert.equal(JSON.parse(opt.body).max_tokens, 96)
      return Response.json({
        choices: [{ message: { content: 'A transport protocol.' } }],
      })
    },
  )
  assert.equal(reply, 'A transport protocol.')
})

import { Memory, Repetitions } from '../desktop/ravero-memory.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('private session, opt-in persistence, provider separation, recall and erasure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ravero-test-'))
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s),
    decryptString: (b) => b.toString(),
  }
  try {
    const open = (id = 'codex') => new Memory(dir, storage, id)
    const m = open()
    m.add('What is TCP?', 'A transport protocol.')
    assert.ok(m.prompt('what layer?').includes('transport'))
    assert.equal(open().turns.length, 0)
    m.control('Memory on')
    m.control('remember that I prefer Java')
    assert.match(open().prompt('language?'), /Java/)
    assert.equal(open('other').facts.length, 0)
    m.control('forget everything')
    assert.equal(open().turns.length, 0)
    assert.equal(open().facts.length, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('memory refuses plaintext fallback', () => {
  const m = new Memory('.', { isEncryptionAvailable: () => false }, 'a')
  assert.throws(() => m.control('memory on'))
  assert.equal(m.enabled, false)
})
test('learn twice, propose once, exclude protected steps', () => {
  const r = new Repetitions()
  const example = {
    scope: 'desktop',
    appHint: 'Demo',
    steps: [
      { name: 'click', target: 'Settings', x: 50, y: 50 },
      { name: 'click', target: 'Theme', x: 10, y: 10 },
    ],
  }
  assert.equal(r.observe(example), false)
  assert.equal(r.observe(example), false)
  assert.equal(r.observe(structuredClone(example)), true)
  assert.equal(r.observe(structuredClone(example)), false)
  const sensitive = {
    ...example,
    steps: [
      ...example.steps,
      { name: 'type', sensitiveFocused: true, text: 'omitted' },
    ],
  }
  const filtered = new Repetitions()
  assert.equal(filtered.observe(sensitive), false)
  assert.equal(filtered.observe(structuredClone(sensitive)), false)
})
import { Handoff } from '../desktop/handoff.mjs'
const quota = () => {
  throw Object.assign(Error('limit'), { code: 'codexQuota' })
}
test('Codex quota hands off, no repeated primary during cooldown, automatically returns at reset', async () => {
  let t = 1000,
    calls = 0
  const h = new Handoff('key', () => t)
  h.limits({
    primary: { usedPercent: 100, resetsAt: 100 },
    secondary: { usedPercent: 5 },
  })
  const run = () =>
    h.run(
      () => (++calls === 1 ? quota() : 'primary'),
      (key) => key,
    )
  assert.equal(await run(), 'key')
  t = 99999
  assert.equal(await run(), 'key')
  assert.equal(calls, 1)
  t = 100000
  assert.equal(await run(), 'primary')
  assert.equal(h.until, 0)
})
test('quota only, opt in only, cancellation wins', async () => {
  let count = 0
  const h = new Handoff('key')
  const b = () => count++
  await assert.rejects(new Handoff().run(quota, b))
  await assert.rejects(
    h.run(() => {
      throw Object.assign(Error(), { code: 'codexUnauthenticated' })
    }, b),
  )
  const c = new AbortController()
  await assert.rejects(
    h.run(
      () => {
        c.abort()
        quota()
      },
      b,
      c.signal,
    ),
  )
  assert.equal(count, 0)
})
test('one real retry in flight and exponential cooldown without reset information', async () => {
  let t = 0
  const h = new Handoff('key', () => t)
  await h.run(quota, () => true)
  assert.equal(h.until, 60000)
  t = h.until
  let resolve
  const pending = h.run(
    () => new Promise((r) => (resolve = r)),
    () => false,
  )
  assert.equal(
    await h.run(
      () => true,
      () => false,
    ),
    false,
  )
  resolve(true)
  assert.equal(await pending, true)
  await h.run(quota, () => true)
  t = h.until
  await h.run(quota, () => true)
  assert.equal(h.until - t, 120000)
})
test('Munito cache key is opaque, stable across requests, unique per router', async () => {
  const keys = []
  const send = async (_, o) => {
    keys.push(JSON.parse(o.body).prompt_cache_key)
    return mock(200)
  }
  const r = makeRouter()
  await r(send, endpoint, init)
  await r(send, endpoint, init)
  await makeRouter()(send, endpoint, init)
  assert.ok(keys[0])
  assert.equal(keys[0], keys[1])
  assert.notEqual(keys[0], keys[2])
  assert.ok(!keys[0].includes('alpha'))
})
test('fallback passes the pending step once and reports both changes', async () => {
  const h = new Handoff('key', () => 100)
  const notes = []
  h.notify = (e) => notes.push(e.note)
  let steps = 0
  await h.run(quota, async () => {
    steps++
    h.trace({ model: fleet[0], status: 200 })
  })
  assert.equal(steps, 1)
  assert.match(notes.join(' '), /switching to Munito.*Switched to deepseek/)
  h.now = () => 999999
  await h.run(
    () => true,
    () => {
      steps++
    },
  )
  assert.equal(steps, 1)
  assert.equal(notes.at(-1), 'Back on Codex')
})
