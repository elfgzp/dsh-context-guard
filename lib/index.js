/**
 * dsh-context-guard — proactive context compaction guard.
 *
 * Why this plugin exists:
 *   dsh's built-in compaction-basic measures pressure at `agent/pre-step`, but
 *   its default trigger (80% of the window, minus a 65k-token headroom) is
 *   conservative, and a single oversized tool result cannot be split. When an
 *   agent loop runs long, the V8 host heap can hit OOM before pressure policy
 *   pulls the context back down. Crash-recovery plugins then reopen the huge
 *   session and the cycle repeats.
 *
 * What this plugin does:
 *   It hooks the same `agent/pre-step` waterfall (prepended, so it runs before
 *   the built-in policy) and, when the session's measured pressure exceeds a
 *   configurable ratio, calls `ctx.compaction.compactIfNeeded(agent,
 *   'context-overflow', signal)` to force an aggressive, balanced reduction
 *   early — while the assistant is still healthy — instead of waiting for OOM.
 *
 *   It never throws into the loop: every failure is logged and delegated via
 *   `next()`, so the built-in policy and the turn still proceed.
 *
 * @module dsh-context-guard
 */

export const name = 'context-guard'
// Cordis scoped contexts can only reach services they declare here. Accessing
// ctx.compaction / ctx.tokenMeter without injecting them throws, which would
// make the guard silently no-op.
export const inject = ['compaction', 'tokenMeter']

const DEFAULTS = {
  enabled: true,
  // Trigger when pressureTokens / contextWindow >= ratio.
  ratio: 0.7,
  // Ignore sessions whose measured pressure is below this absolute token floor.
  minTokens: 20000,
  // Minimum gap (ms) between forced compactions for the same session.
  cooldownMs: 60000,
}

function resolveConfig(config = {}) {
  const out = { ...DEFAULTS, ...config }
  if (typeof out.ratio !== 'number' || out.ratio <= 0 || out.ratio > 1) {
    throw new Error('context-guard: ratio must be in (0, 1]')
  }
  if (!Number.isSafeInteger(out.minTokens) || out.minTokens < 0) {
    throw new Error('context-guard: minTokens must be a non-negative integer')
  }
  if (!Number.isSafeInteger(out.cooldownMs) || out.cooldownMs < 0) {
    throw new Error('context-guard: cooldownMs must be a non-negative integer')
  }
  return out
}

export function apply(ctx, config = {}) {
  const cfg = resolveConfig(config)
  const lastCompaction = new Map() // sessionId -> timestamp

  // `agent/pre-step` is a waterfall: we must call next() to delegate.
  // Prepending (returning before awaiting next's work) lets us compact before
  // the built-in pressure policy measures the same step.
  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    if (!cfg.enabled || signal?.aborted) return next()
    try {
      const session = agent?.session
      if (!session) return next()

      const meter = ctx.tokenMeter
      const compaction = ctx.compaction
      if (!meter || !compaction) return next()

      // contextPressure() is a synchronous read of the last logged pressure /
      // contextWindow; fall back to measure() when unavailable.
      let pressureTokens = 0
      let contextWindow = 0
      try {
        const p = meter.contextPressure?.(session)
        pressureTokens = p?.pressureTokens ?? 0
        contextWindow = p?.contextWindow ?? 0
      } catch {
        /* fall through to measure() */
      }
      if (!pressureTokens || !contextWindow) {
        try {
          const m = meter.measure(session)
          pressureTokens = pressureTokens || m?.totalTokens || 0
          if (!contextWindow) contextWindow = m?.contextWindow ?? 0
        } catch {
          return next()
        }
      }

      if (!contextWindow || pressureTokens < cfg.minTokens) return next()
      const ratio = pressureTokens / contextWindow
      if (ratio < cfg.ratio) return next()

      const now = Date.now()
      const last = lastCompaction.get(session.id) ?? 0
      if (now - last < cfg.cooldownMs) return next()

      // Force an aggressive balanced reduction. 'context-overflow' bypasses
      // the normal threshold/retention policy for a maximum useful reduction.
      const result = await compaction.compactIfNeeded(agent, 'context-overflow', signal)
      if (result) {
        lastCompaction.set(session.id, now)
        ctx.logger?.info?.(
          'context-guard: forced compaction on session "%s": ratio=%s pressure=%d/%d, shadowed %d nodes (~%d tokens)',
          session.id,
          ratio.toFixed(2),
          pressureTokens,
          contextWindow,
          result.shadowedSeqs?.length ?? 0,
          result.shadowedTokenCount ?? 0,
        )
      }
    } catch (error) {
      ctx.logger?.warn?.('context-guard: compaction guard failed: %o', error)
    }
    return next()
  })

  ctx.logger?.info?.(
    'context-guard: active (ratio=%s, minTokens=%d, cooldownMs=%d)',
    cfg.ratio,
    cfg.minTokens,
    cfg.cooldownMs,
  )
}
