import test from 'node:test'
import assert from 'node:assert/strict'

// We test config validation by importing apply in a throwaway context and
// checking that invalid values are rejected at load time.
const { apply, name, inject } = await import('../lib/index.js')

test('exports name and declares service injections', () => {
  assert.equal(name, 'context-guard')
  assert.deepEqual(inject, ['compaction', 'tokenMeter'])
})

test('apply accepts a valid config', () => {
  const ctx = { on() {}, logger: { info() {}, warn() {} } }
  assert.doesNotThrow(() => apply(ctx, { ratio: 0.6, minTokens: 1000, cooldownMs: 0 }))
})

test('apply rejects out-of-range ratio', () => {
  const ctx = { on() {}, logger: { info() {}, warn() {} } }
  assert.throws(() => apply(ctx, { ratio: 1.5 }), /ratio/)
  assert.throws(() => apply(ctx, { ratio: 0 }), /ratio/)
})

test('apply rejects negative minTokens', () => {
  const ctx = { on() {}, logger: { info() {}, warn() {} } }
  assert.throws(() => apply(ctx, { minTokens: -1 }), /minTokens/)
})
