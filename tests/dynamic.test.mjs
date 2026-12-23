import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Dynamic } from '../desktop/dynamic.mjs'
import { answer, defaults } from '../desktop/smart.mjs'
const opts = (invoke, more = {}) => ({
  goal: 'Explain TCP',
  kind: 'ask',
  main: 'codex',
  signal: new AbortController().signal,
  h: { percent: 81, until: 0 },
  invoke,
  ...more,
})
test('model chooses executor and helper using actual stats, no deterministic role override', async () => {
  const r = new Dynamic()
  r.record('flash', 200)
  r.record('flash', 400)
  r.headers(
    'flash',
    new Headers({
      'x-ratelimit-limit-requests': '100',
      'x-ratelimit-remaining-requests': '25',
    }),
  )
  const d = await r.pick(
    opts(async (id, input) => {
      assert.equal(id, 'codex')
      const { options } = JSON.parse(input)
      const row = options.find((x) => x.id === 'flash')
      assert.equal(row.quota, 25)
      assert.equal(row.ms, 270)
      assert.ok(row.cost > options.find((x) => x.id === 'mini').cost)
      assert.equal(options[0].quota, 81)
      return 'ROUTE glm 4 flash quality'
    }),
  )
  const seen = []
  const reply = await answer({
    question: 'Explain TCP',
    context: 'Explain TCP',
    decision: d,
    settings: defaults,
    signal: new AbortController().signal,
    invoke: async (id, prompt, phase) => {
      seen.push(id)
      return phase === 'helper'
        ? 'note'
        : phase === 'final answer'
          ? 'finished'
          : 'DELEGATE: example'
    },
  })
  assert.deepEqual(seen, ['glm', 'flash', 'glm'])
  assert.equal(reply, 'finished')
})
test('cached choice invalidated by availability and expires', async () => {
  let now = 0,
    n = 0
  const r = new Dynamic(() => now)
  const input = opts(() => {
    n++
    return 'ROUTE mini 1 flash cost'
  })
  await r.pick(input)
  await r.pick(input)
  assert.equal(n, 1)
  r.headers('mini', new Headers(), 70000)
  assert.notEqual((await r.pick(input)).id, 'mini')
  assert.equal(n, 2)
  now = 71000
  assert.equal((await r.pick(input)).id, 'mini')
})
test('quota feedback changes available planner and cache', async () => {
  const r = new Dynamic()
  const h = { until: Date.now() + 60000 }
  const d = await r.pick(
    opts(
      (id, prompt) => {
        assert.notEqual(id, 'codex')
        assert.ok(!JSON.parse(prompt).options.some((x) => x.id === 'codex'))
        return 'ROUTE codex 5 flash quality'
      },
      { h },
    ),
  )
  assert.notEqual(d.id, 'codex')
})
test('no calls after cancellation or unconstrained route text', async () => {
  const r = new Dynamic()
  await assert.rejects(
    r.pick(opts(() => assert.fail(), { signal: AbortSignal.abort() })),
  )
  const d = await r.pick(opts(() => 'ROUTE external 9 unknown speed'))
  assert.equal(d.reason, 'local fallback')
})
test('stale capacity stays unknown and stale latency expires', () => {
  let now = 0
  const r = new Dynamic(() => now)
  r.headers(
    'mini',
    new Headers({
      'x-ratelimit-limit-tokens': '100',
      'x-ratelimit-remaining-tokens': '10',
    }),
  )
  r.record('mini', 450)
  now = 601000
  const v = r.snapshot({}, 100, 100).find((x) => x.id === 'mini')
  assert.equal(v.ms, null)
  assert.equal(v.quota, null)
})
test('role, new failure and complexity change helper decisions', async () => {
  const r = new Dynamic()
  let n = 0
  const fn = () => {
    n++
    return 'ROUTE flash 2 mini speed'
  }
  await r.pick(opts(fn))
  await r.pick(opts(fn, { kind: 'desktop' }))
  await r.pick(opts(fn, { kind: 'desktop', retry: true }))
  assert.equal(n, 3)
})
