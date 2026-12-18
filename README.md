# dsh-context-guard

Proactive context compaction guard for DeepSeek Harness (dsh). Prevents the V8 host from hitting `FATAL ERROR: JavaScript heap out of memory` on long agent sessions by forcing an early, aggressive compaction before the context window fills.

## Why

dsh's built-in `dsh-compaction-basic` measures pressure at `agent/pre-step`, but its default trigger (80% of window minus 65k headroom) is conservative, and a single oversized tool result cannot be split. On a long-running subagent loop, the host heap can hit OOM before pressure policy pulls the context down. Crash-recovery plugins then reopen the huge session and the cycle repeats (recover → OOM → restart → recover).

## How

Prepends a listener on the `agent/pre-step` waterfall. When `ctx.tokenMeter` reports pressure above `ratio`, it calls `ctx.compaction.compactIfNeeded(agent, 'context-overflow', signal)` to force a maximum balanced reduction while the assistant is still healthy. All failures are logged and delegated via `next()` — the plugin never throws into the loop.

## Install

```
dsh plugin --profile desktop add github:elfgzp/dsh-context-guard
```

## Config

Edit `cordis.patch.yml` (or your profile patch):

```yaml
- id: context-guard
  name: dsh-context-guard
  config:
    enabled: true
    ratio: 0.7          # pressureTokens / contextWindow threshold
    minTokens: 20000    # ignore small sessions
    cooldownMs: 60000   # min gap between forced compactions per session
```

## Test

```
npm test
```
