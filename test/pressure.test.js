import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../lib/index.js'

for (const [label, pressure, total, expected] of [
  ['retain known window when only pressureTokens missing', { contextWindow: 100000 }, 80000, 1],
  ['no known window', {}, 80000, 0],
  ['preserve known low measurement', { contextWindow: 100000, pressureTokens: 30000 }, 90000, 0],
  ['high reported pressure', { contextWindow: 100000, pressureTokens: 80000 }, 5000, 1],
  ['below floor', { contextWindow: 10000 }, 9000, 0],
])
  test(label, async () => {
    let callback,
      calls = 0,
      next = 0
    apply(
      {
        on: (event, cb) => {
          assert.equal(event, 'agent/pre-step')
          callback = cb
        },
        tokenMeter: { contextPressure: () => pressure, measure: () => ({ totalTokens: total }) },
        get: (name) =>
          name === 'compaction'
            ? {
                compactIfNeeded: async () => {
                  calls++
                  return {}
                },
              }
            : undefined,
      },
      { enabled: true, ratio: 0.7, minTokens: 20000, cooldownMs: 0 },
    )
    await callback({ agent: { session: { id: 'test' } } }, () => {
      next++
    })
    assert.equal(next, 1)
    assert.equal(calls, expected)
  })

test('lookup follows the active preset for each agent and avoids undeclared properties', async () => {
  let handler,
    next = 0
  const hits = [],
    called = []
  const ctx = {
    on: (name, fn) => {
      assert.equal(name, 'agent/pre-step')
      handler = fn
    },
    tokenMeter: { contextPressure: () => ({ pressureTokens: 80000, contextWindow: 100000 }) },
    get(name) {
      if (name === 'agentPresets')
        return {
          serviceFor(agent, service) {
            assert.equal(service, 'compaction')
            hits.push(agent.session.id)
            if (agent.session.id !== 'none')
              return {
                compactIfNeeded: async (a, t, s) => {
                  called.push([a === agent, t, s === signal, a.session.id])
                  return {}
                },
              }
          },
        }
    },
    get compaction() {
      throw Error('undeclared access')
    },
  }
  const signal = new AbortController().signal
  apply(ctx, { cooldownMs: 0 })
  for (const id of ['a', 'b', 'none'])
    await handler({ agent: { session: { id } }, signal }, () => {
      next++
    })
  assert.equal(next, 3)
  assert.deepEqual(hits, ['a', 'b', 'none'])
  assert.deepEqual(called, [
    [true, 'context-overflow', true, 'a'],
    [true, 'context-overflow', true, 'b'],
  ])
})
