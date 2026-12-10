// What an idle session's beat asks Claude Code for, counted. Claude Code checks every file a
// mod writes, stats or reads, and every settings read, before it answers (its managed security
// plugin runs beneath every mod), so a beat that rewrote unchanged files cost every idle
// session a share of a CPU: on a loaded 18-core box in December 2026, 15% of a CPU per idle
// session, 85% of it g-line's. These tests hold the idle rate down; raise a ceiling only with
// a measurement that says the new call is worth it on every idle session of every machine.
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { accountIdentity, accountKey } from '../hooks/guard'
import type { Snap } from '../types'

const NOW = 1_760_000_000
const LIVE = '/home/someone/.cache/glanceline/live/session-1'
const STATE = '/home/someone/.cache/g-line/state/session-1.json'

type Calls = { writes: string[]; stats: number; reads: number; sets: string[]; gets: string[]; keys: number; snapshots: number; settings: number; runs: string[] }

/** Claude Code beneath the mod, counting what the mod asks of it. Nothing changes unless the test changes it. */
function idleWorld(on: On, opts: { statusLine?: boolean; config?: unknown; snapshot?: boolean } = {}) {
  const clock = mock.clock(on, { now: NOW * 1000 })
  mock.env(on, { HOME: '/home/someone' })
  const kept: Record<string, unknown> = {}
  const calls: Calls = { writes: [], stats: 0, reads: 0, sets: [], gets: [], keys: 0, snapshots: 0, settings: 0, runs: [] }
  on('store.get', ($, e) => {
    calls.gets.push(e.key)
    return { value: kept[e.key] } as never
  })
  on('store.set', ($, e) => {
    calls.sets.push(e.key)
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  on('store.delete', ($, e) => {
    delete kept[(e as unknown as { key: string }).key]
    return { value: undefined } as never
  })
  on('store.keys', () => {
    calls.keys += 1
    return { value: Object.keys(kept) } as never
  })
  on('session.usage', () => ({
    value: { startedAt: (NOW - 3600) * 1000, context: { tokens: 40_000, window: 200_000, percent: 20 }, rateLimits: [], cost: { usd: 0 } },
  }) as never)
  on('session.id', () => ({ value: 'session-1' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.measure', ($, e) => ({ changed: e.changed }))
  on('settings.read', () => {
    calls.settings += 1
    return { value: opts.statusLine ? { statusLine: { type: 'command', command: 'my-status-line' } } : {} }
  })
  on('process.run', ($, e) => {
    calls.runs.push(String(e.argv[0]))
    return { value: { exitCode: 0, stdout: '## main\n', stderr: '' } } as never
  })
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: undefined }) as never)
  on('fs.stat', () => {
    calls.stats += 1
    return { value: { kind: 'file', size: 10, mtimeMs: 1, isLink: false } } as never
  })
  on('fs.read', ($, e) => {
    calls.reads += 1
    if (opts.snapshot && /^\/home\/someone\/\.claude\/plugins\/store\/[^/]+\.json$/.test(e.path)) {
      calls.snapshots += 1
      return { value: JSON.stringify(kept) } as never
    }
    return (opts.config !== undefined && /\/g-line\/config\.json$/.test(e.path)
      ? { value: JSON.stringify(opts.config) } : { deny: 'no such file' }) as never
  })
  on('fs.write', ($, e) => {
    calls.writes.push(e.path)
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: false, reason: 'no-channel' } }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  return { clock, calls, kept }
}

async function start($: Engine) {
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
}

/** What the mod asked for in the next `ms`, from a session left alone. */
async function over(clock: ReturnType<typeof mock.clock>, calls: Calls, ms: number) {
  const before = { writes: calls.writes.length, stats: calls.stats, reads: calls.reads, sets: calls.sets.length, settings: calls.settings, runs: calls.runs.length }
  await clock.advance(ms)
  return {
    writes: calls.writes.slice(before.writes), stats: calls.stats - before.stats, reads: calls.reads - before.reads,
    sets: calls.sets.slice(before.sets), settings: calls.settings - before.settings, runs: calls.runs.length - before.runs,
  }
}

test('0.33.2: with no status line command set, nothing reads the live marker, and it is not written', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, calls } = idleWorld(on)
  await start($)
  await clock.advance(2 * 60_000)
  expect(calls.writes.filter(path => path === LIVE)).toEqual([])
})

test('0.33.2: with a status line command set, the live marker stays under a minute old, every beat as before', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, calls } = idleWorld(on, { statusLine: true })
  await start($)
  const idle = await over(clock, calls, 2 * 60_000)
  expect(idle.writes.filter(path => path === LIVE).length).toBe(8)
  expect(idle.sets.filter(key => key === 's:session-1').length).toBe(2)
})

test('the roster stays fresh when an idle session switches to minute checks', { timeoutMs: 30_000 }, async ($, on) => {
  const options = { statusLine: true }
  const { clock, kept } = idleWorld(on, options)
  await start($)
  await clock.advance(75_000)
  expect(kept['s:session-1']).toMatchObject({ at: NOW * 1000 + 75_000 })
  options.statusLine = false
  // The last fast check renews the row before the heartbeat moves to minute checks.
  await clock.advance(30_000)
  expect(kept['s:session-1']).toMatchObject({ at: NOW * 1000 + 105_000 })
  await clock.advance(75_000)
  expect(kept['s:session-1']).toMatchObject({ at: NOW * 1000 + 180_000 })
})

test('0.33.2: export_state writes when a figure changes, and an unchanged file again only after five minutes', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, calls } = idleWorld(on, { config: { export_state: true } })
  await start($)
  await clock.advance(15_000)
  const written = () => calls.writes.filter(path => path === STATE).length
  expect(written()).toBe(1)
  // Nothing moves for four minutes: the file stands.
  await clock.advance(4 * 60_000)
  expect(written()).toBe(1)
  // A figure moves: written on the next beat.
  await $.session.measure({ startedAt: (NOW - 3600) * 1000, context: { tokens: 90_000, window: 200_000, percent: 45 },
    rateLimits: [], cost: { usd: 0 }, changed: ['context'] } as never)
  await clock.advance(45_000)
  expect(written()).toBe(2)
  // Then still again, until five minutes have passed since that write.
  await clock.advance(4 * 60_000 + 30_000)
  expect(written()).toBe(2)
  await clock.advance(30_000)
  expect(written()).toBe(3)
})

test('a settled idle session refreshes the roster each minute and unchanged state every five minutes', { timeoutMs: 30_000 }, async ($, on) => {
  // A common setup: the state file exported, the roster on, no status line command.
  const { clock, calls } = idleWorld(on, { config: { export_state: true } })
  await start($)
  await clock.advance(120_000)
  const idle = await over(clock, calls, 10 * 60_000)
  // Until 0.33.2 each 15-second beat wrote the live marker and the state file: 80 writes. Now the
  // unchanged state file, every five minutes.
  expect(idle.writes.length).toBeLessThanOrEqual(2)
  expect(idle.sets.filter(key => key.startsWith('s:')).length).toBe(10)
  expect(idle.sets.length).toBeLessThanOrEqual(11)
  // Three config files checked on each of the ten idle beats.
  expect(idle.stats).toBeLessThanOrEqual(33)
  // Claude Code's settings (is a status line command set?), at most once a minute.
  expect(idle.settings).toBeLessThanOrEqual(11)
})

test('one heartbeat reads a busy store once, then looks up its rows in memory', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, calls, kept } = idleWorld(on, { snapshot: true, config: { account_command: ['acct'] } })
  let limits: Snap['rateLimits']
  on('state.set', ($, e, next) => {
    if (e.plugin === 'g-line' && e.key === 'snap') limits = (e.value as Snap).rateLimits
    return next(e)
  })
  for (let i = 0; i < 300; i++) {
    kept[`s:peer-${i}`] = { at: NOW * 1000, state: 'idle', since: NOW * 1000 - 3_600_000 }
    kept[`g-line-limits:v2:${accountKey('## main')}:peer-${i}:w${i}`] = {
      subject: accountIdentity('## main').toLowerCase(), at: NOW * 1000,
      limits: [{ kind: 'five_hour', percentUsed: 42, at: NOW, resetsAt: NOW + 3600, src: 'engine' }],
    }
  }
  await start($)
  const before = { gets: calls.gets.length, keys: calls.keys, snapshots: calls.snapshots }
  await clock.advance(15_000)
  expect(calls.snapshots - before.snapshots).toBe(1)
  expect(calls.keys - before.keys).toBe(0)
  expect(calls.gets.slice(before.gets)).toEqual([])
  expect(limits?.[0]?.percentUsed).toBe(42)
})

test('maintenance removes ended sessions outside the dashboard history and its timezone margin', async ($, on) => {
  const { kept } = idleWorld(on)
  kept['d:2025-09-23:ended'] = { cost: 1 }
  kept['d:2025-09-24:ended'] = { cost: 2 }
  await start($)
  expect(kept['d:2025-09-23:ended']).toBeUndefined()
  expect(kept['d:2025-09-24:ended']).toEqual({ cost: 2 })
})

test('a settled idle session samples the store once a minute and wakes on a turn', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, calls } = idleWorld(on, { snapshot: true })
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  await start($)
  await clock.advance(120_000)
  const beforeIdle = calls.snapshots
  await clock.advance(60_000)
  expect(calls.snapshots - beforeIdle).toBe(1)

  await $.turn.start({ text: 'go', turnId: 'active-turn' })
  const beforeTurn = calls.snapshots
  await clock.advance(30_000)
  expect(calls.snapshots - beforeTurn).toBe(2)
})

test('a failed receipt read still lets the finished turn return to the idle cadence', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, calls, kept } = idleWorld(on, { snapshot: true })
  let failReceiptRead = false
  on('state.get', ($, e, next) => {
    if (failReceiptRead && e.plugin === 'g-line' && e.key === 'receipts') return { deny: 'receipt history unavailable' } as never
    return next(e)
  })
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
  await start($)
  await $.turn.start({ text: 'go', turnId: 'active-turn' })
  expect(kept['s:session-1']).toMatchObject({ state: 'working' })

  failReceiptRead = true
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 'active-turn', reason: 'answer' })
  await clock.advance(120_000)
  expect(kept['s:session-1']).toMatchObject({ state: 'idle' })
  const beforeIdle = calls.snapshots
  await clock.advance(60_000)
  expect(calls.snapshots - beforeIdle).toBe(1)
})
