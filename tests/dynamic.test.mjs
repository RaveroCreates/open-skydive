import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Dynamic } from '../desktop/dynamic.mjs'
import { answer, defaults, models } from '../desktop/smart.mjs'
import { planChatVision } from '../desktop/chat-vision.mjs'
const opts = { main: 'codex', h: { percent: 81 }, modelNames: models }
function ask(invoke, options = {}) {
  return answer({
    question: 'Explain TCP',
    context: 'Explain TCP',
    settings: defaults,
    signal: new AbortController().signal,
    decision: new Dynamic().turn(opts),
    invoke,
    ...options,
  })
}
test('direct answer takes exactly one inference including live stats', async () => {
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
  let n = 0
  assert.equal(
    await ask(
      (id, input) => {
        n++
        assert.equal(id, 'codex')
        const { routing, request } = JSON.parse(input)
        assert.equal(request, 'Explain TCP')
        assert.match(routing, /flash\/270\/\d+\/25/)
        assert.match(routing, /codex\/\?\/plan\/81/)
        return 'A protocol.'
      },
      { decision: r.turn(opts) },
    ),
    'A protocol.',
  )
  assert.equal(n, 1)
})
test('one handoff goes straight to final answer', async () => {
  const seen = []
  assert.equal(
    await ask((id, input) => {
      seen.push(id)
      if (id === 'codex') return 'PASS mini'
      assert.equal(input, 'Explain TCP')
      return 'Done'
    }),
    'Done',
  )
  assert.deepEqual(seen, ['codex', 'mini'])
})
test('bounded inline help shares only subtask', async () => {
  const seen = []
  await ask((id, input, phase) => {
    seen.push(id)
    if (phase === 'helper') {
      assert.equal(input, 'one')
      return 'note'
    }
    return phase === 'final answer' ? 'ok' : 'HELP glm: one || two'
  })
  assert.deepEqual(seen, ['codex', 'glm', 'codex'])
})
test('delegation off removes extra prompt', async () => {
  await ask(
    (_, input) => {
      assert.equal(input, 'Explain TCP')
      return 'yes'
    },
    { settings: { ...defaults, delegate: false } },
  )
})
test('aborted request never dispatched and invalid targets never called', async () => {
  await assert.rejects(
    ask(() => assert.fail(), { signal: AbortSignal.abort() }),
    { name: 'AbortError' },
  )
  for (const id of ['external', 'codex']) {
    let n = 0
    await assert.rejects(
      ask(() => {
        n++
        return 'PASS ' + id
      }),
      /unavailable/,
    )
    assert.equal(n, 1)
  }
})
test('cooldowns checked again before handoff and main recovers', async () => {
  let now = 0
  const r = new Dynamic(() => now)
  const h = { until: 100 }
  assert.notEqual(r.turn({ ...opts, h }).id, 'codex')
  now = 110
  const decision = r.turn({ ...opts, h })
  assert.equal(decision.id, 'codex')
  r.headers('mini', new Headers(), 150)
  assert.equal(decision.allow('mini'), false)
})
test('one desktop inference returns valid actions plus next choice', async () => {
  const prepare = new Dynamic().desktopSession()
  const task = {
    goal: 'find settings',
    rounds: 1,
    config: { desktop: true, speed: 'fast' },
  }
  const d = prepare(task, opts)
  let count = 0
  const actions = await planChatVision(
    { model: 'test', chatUrl: 'http://localhost/v1/chat/completions' },
    { ...task, inlineRoute: d.route },
    'data:image/jpeg;base64,AAAA',
    new AbortController().signal,
    async (_, init) => {
      count++
      assert.match(JSON.parse(init.body).messages[0].content, /NEXT id/)
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                actions: [{ name: 'click', x: 100, y: 100 }],
                note: 'NEXT flash',
              }),
            },
            finish_reason: 'stop',
          },
        ],
      })
    },
  )
  assert.equal(actions.length, 1)
  assert.equal(count, 1)
  assert.equal(d.commit(), 'flash')
  assert.equal(prepare(task, opts).id, 'flash')
  assert.equal(prepare(task, opts).id, 'codex')
})
test('desktop hint expires, respects cooldown and stays within goal', () => {
  let now = 0
  const r = new Dynamic(() => now)
  const prepare = r.desktopSession()
  const task = { goal: 'a' }
  function hint() {
    const d = prepare(task, opts)
    d.route.read('{"note":"NEXT glm"}')
    d.commit()
  }
  hint()
  assert.equal(prepare({ goal: 'b' }, opts).id, 'codex')
  hint()
  now += 46000
  assert.equal(prepare(task, opts).id, 'codex')
  hint()
  r.headers('glm', new Headers(), 60000)
  assert.equal(prepare(task, opts).id, 'codex')
})
test('stale speed and capacity expire', () => {
  let now = 0
  const r = new Dynamic(() => now)
  r.record('mini', 400)
  r.headers(
    'mini',
    new Headers({
      'x-ratelimit-limit-tokens': '100',
      'x-ratelimit-remaining-tokens': '10',
    }),
  )
  now += 601000
  const row = r.snapshot({}, 10, 100).find((x) => x.id === 'mini')
  assert.equal(row.ms, null)
  assert.equal(row.quota, null)
})
test('fresh planners share a hint only within the same activity', () => {
  const r = new Dynamic()
  const activity = {}
  const task = { goal: 'find settings' }
  const d = r.desktopSession(activity)(task, opts)
  d.route.read('{"note":"NEXT mini"}')
  d.commit()
  assert.equal(r.desktopSession({})(task, opts).id, 'codex')
  assert.equal(r.desktopSession(activity)(task, opts).id, 'mini')
})
