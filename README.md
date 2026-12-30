# dsh-context-guard

Proactive context compaction guard for DeepSeek Harness (dsh). Prevents the V8 host from hitting `FATAL ERROR: JavaScript heap out of memory` on long agent sessions by forcing an early, aggressive compaction before the context window fills.

## Why

dsh's built-in `dsh-compaction-basic` measures pressure at `agent/pre-step`, but its default trigger (80% of window minus 65k headroom) is conservative, and a single oversized tool result cannot be split. On a long-running subagent loop, the host heap can hit OOM before pressure policy pulls the context down. Crash-recovery plugins then reopen the huge session and the cycle repeats (recover → OOM → restart → recover).

## How

At each `agent/pre-step`, the guard reads pressure from the host token meter. It looks up the current agent’s compaction engine using `agentPresets.serviceFor(agent, 'compaction')`. Profiles without a preset can supply a host engine. If neither is available, the guard continues the turn. When pressure crosses the configured threshold the guard requests compaction using the `context-overflow` trigger.

## Install

Use this source in the Desktop plugin manager for the DSH 0.4 release candidates.

```
github:elfgzp/dsh-context-guard#dsh-fix/0.4.0-rc.2-86445abe219106b7
```

## Config

The bundle inserts the guard. Override its settings in the profile patch with the following entry.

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
