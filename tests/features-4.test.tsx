// The mod-only features end to end, through the engine's own dispatch (part 4 of 4). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import { ROSTER_PREFIX } from '../hooks/roster'
import { NOW, ISO, USAGE_ARGS, sharedRow, LEASE, world, start, turn, HINT_PROPS, engineBelow, step, measure, hintBelow, typed, resumed, line2Has, holdWrites, CONFIG, movingWorld, nearlyFull, paneText, heldAt, idleUnder, stepWith, boxBelow, oneTurn, READ_BACK, otherProfileCounted, lastLoadSaved, barrier } from './world'

test('0.29: a config.json that stops reading mid-session keeps its last good guard rules in force, and says so', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  await start($)
  expect(await heldAt($, w, 95)).toMatch(/5% of the 5-hour window left/)
  // A save with a trailing comma.
  w.files[CONFIG] = '{ "guard": { "rules": [ { "left": 10, "stop": true } ] }, }'
  mtime = 2
  await w.clock.advance(15_000)
  expect(w.toasts.filter(t => /^g-line: config\.json isn't valid JSON \(.+\)\. Its last good settings stay in force until it is fixed\.$/.test(t))).toHaveLength(1)
  // The stop still refuses: the guard didn't go quiet over a comma.
  expect(await heldAt($, w, 96, 'another')).toMatch(/4% of the 5-hour window left/)
  // Said once, not on every beat while it stays broken.
  await w.clock.advance(60_000)
  expect(w.toasts.filter(t => t.includes('isn\'t valid JSON'))).toHaveLength(1)
  expect((await paneText($)).some(row => /^config\.json isn't valid JSON .*: its last good settings stay in force$/.test(row))).toBe(true)
  await $.command.run({ command: 'g-line', args: 'guard' } as never)
  expect(w.toasts.at(-1)).toMatch(/config\.json isn't valid JSON .*: its last good settings stand\./)
  // Fixed: said, and the pane row goes.
  delete w.files[CONFIG]
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  mtime = 3
  await w.clock.advance(15_000)
  expect(w.toasts).toContain('g-line: your config reads again; its settings are in force.')
  expect((await paneText($)).some(row => row.includes('isn\'t valid JSON'))).toBe(false)
})

test('0.29: a config.json broken from the first read says its settings, guard rules included, are not in force', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.files[CONFIG] = '{ "guard": { "rules": [ { "left": 10, "stop": true } ] }, }'
  await start($)
  expect(w.toasts.filter(t => /^g-line: config\.json isn't valid JSON \(.+\)\. Its settings are NOT in force, guard rules included, until it is fixed\.$/.test(t))).toHaveLength(1)
  // Nothing to fall back on: the prompt goes, and the person was told why.
  expect(await heldAt($, w, 97)).toBeUndefined()
  expect((await paneText($)).some(row => /^config\.json isn't valid JSON .*: its settings are not in force, guard rules included$/.test(row))).toBe(true)
  // Fixed: the rules act from the next beat, and that is said.
  delete w.files[CONFIG]
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  mtime = 2
  await w.clock.advance(15_000)
  expect(w.toasts).toContain('g-line: your config reads again; its settings are in force.')
  expect(await heldAt($, w, 97, 'again')).toMatch(/3% of the 5-hour window left/)
})

test('0.29: a config.json that is JSON but not an object is said, not taken for an empty file', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  w.files[CONFIG] = '[ { "guard": { "rules": [ { "left": 10, "stop": true } ] } } ]'
  await start($)
  expect(w.toasts.some(t => t.startsWith('g-line: config.json isn\'t valid JSON (not a JSON object).'))).toBe(true)
})

test('0.29: a guard rule an edit makes unreadable mid-session is said as it happens', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  await start($)
  const before = w.toasts.length
  w.config = { guard: { rules: [{ left: 'ten', stop: true }] } }
  mtime = 2
  await w.clock.advance(15_000)
  expect(w.toasts.slice(before).filter(t => t.startsWith('g-line guard left out what it couldn\'t read:'))).toHaveLength(1)
  await w.clock.advance(60_000)
  expect(w.toasts.slice(before).filter(t => t.startsWith('g-line guard left out'))).toHaveLength(1)
})

test('0.29: after /clear line 2 drops the old conversation\'s compaction forecast', { timeoutMs: 180_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  nearlyFull(on)
  hintBelow(on)
  await start($)
  w.usage.tokens = 700_000
  for (let i = 1; i <= 4; i++) await turn($, w, i, { grow: 40_000 })
  await w.clock.advance(1000)
  expect(await line2Has($, /^compacts in ~\d+ turns$/)).toBe(true)
  await $.session.end({ reason: 'clear', sessionId: 'session-1', resume: {} } as never)
  ids.now = 'session-2'
  w.usage.tokens = 20_000
  w.usage.percent = 2
  await w.clock.advance(1000)
  expect(await line2Has($, /compact/)).toBe(false)
  // The new conversation's files go under its own id.
  await w.clock.advance(15_000)
  expect(w.writes.at(-1)?.path).toBe('/home/someone/.cache/glanceline/live/session-2')
})

test('0.29: after /resume in the same process, g-line reads and writes the resumed conversation\'s files, not the old one\'s', { timeoutMs: 180_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  w.config = { export_state: true }
  hintBelow(on)
  await start($)
  await w.clock.advance(15_000)
  await $.session.end({ reason: 'resume', sessionId: 'session-1', resume: {} } as never)
  ids.now = 'session-2'
  // hooks.json's SessionStart command left the resumed conversation's figures under its id.
  w.files['/home/someone/.cache/g-line/resume/session-2.json'] = JSON.stringify({ at: NOW + 15, since: 600, context: 180_000, expired: false })
  const n = w.writes.length
  await w.clock.advance(30_000)
  const paths = new Set(w.writes.slice(n).map(x => x.path))
  expect(paths.has('/home/someone/.cache/glanceline/live/session-2')).toBe(true)
  expect(paths.has('/home/someone/.cache/g-line/state/session-2.json')).toBe(true)
  expect([...paths].some(p => p.includes('session-1'))).toBe(false)
  expect(w.files['/home/someone/.cache/g-line/resume/session-2.json']).toBeUndefined()
  expect(await line2Has($, /^cache warm/)).toBe(true)
  // A compaction of the resumed conversation is noted under its id, and read.
  w.files['/home/someone/.cache/g-line/compacted/session-2.json'] = JSON.stringify({ at: NOW + 60, trigger: 'manual' })
  await w.clock.advance(15_000)
  expect(w.files['/home/someone/.cache/g-line/compacted/session-2.json']).toBeUndefined()
})

test('0.29: another conversation under the process that no event announced is found by its id on the next beat', { timeoutMs: 180_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  nearlyFull(on)
  hintBelow(on)
  await start($)
  w.usage.tokens = 700_000
  for (let i = 1; i <= 4; i++) await turn($, w, i, { grow: 40_000 })
  await w.clock.advance(1000)
  expect(await line2Has($, /^compacts in ~\d+ turns$/)).toBe(true)
  ids.now = 'session-3'
  w.usage.tokens = 20_000
  await w.clock.advance(15_000)
  expect(await line2Has($, /compact/)).toBe(false)
  await w.clock.advance(15_000)
  expect(w.writes.at(-1)?.path).toBe('/home/someone/.cache/glanceline/live/session-3')
})

test('0.29: after /model the cache reads cold, with what the next turn rebuilds; switching back reads warm again', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  expect(await line2Has($, /^cache warm/)).toBe(true)
  w.model = 'claude-sonnet-5-5'
  await w.clock.advance(15_000)
  expect(await line2Has($, /^Sonnet/)).toBe(true)
  expect(await line2Has($, /^cache cold \(model changed\), next turn rebuilds 100k$/)).toBe(true)
  expect(await line2Has($, /^cache warm/)).toBe(false)
  w.model = undefined
  await w.clock.advance(15_000)
  expect(await line2Has($, /^cache warm/)).toBe(true)
})

test('0.29: with a rule naming an account, the account is read once every two minutes, never twice in a beat', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true, accounts: ['team@example.com'] }] } }
  const at: number[] = []
  w.run = argv => {
    if (argv[0] !== 'acct') return undefined
    at.push(Math.round(w.clock.now() / 1000 - NOW))
    return { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
  }
  engineBelow(on)
  await start($)
  const first = at.length
  await w.clock.advance(20 * 60_000)
  const runs = at.slice(first)
  expect(runs).toHaveLength(10)
  expect(new Set(runs).size).toBe(runs.length)
})

test('0.29: idle sessions on one account don\'t rewrite the shared usage readings every beat', { timeoutMs: 180_000 }, async ($, on) => {
  const raw: Record<string, unknown> = {}
  let writes = 0
  const kept = new Proxy(raw, {
    set(target, key, value) {
      if (String(key).startsWith('g-line-limits:v2:team@example.com:')) writes += 1
      return Reflect.set(target, key, value)
    },
  })
  const w = world(on, {}, kept)
  w.config = { account_command: ['acct'] }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await measure($, w, 40)
  await w.clock.advance(15_000)
  writes = 0
  await w.clock.advance(20 * 15_000)
  expect(writes).toBeLessThanOrEqual(1)
  expect((sharedRow(raw, 'team@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(40)
})

test('0.29: an account_command that keeps failing is said once, listed in the pane, and the row goes when it answers again', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let failing = true
  w.run = argv => (argv[0] === 'acct'
    ? { value: failing ? { exitCode: 127, stdout: '', stderr: 'acct: not found' } : { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : undefined)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await w.clock.advance(5 * 60_000)
  const said = w.toasts.filter(t => t.startsWith('g-line: account_command failed 3 times (exit 127)'))
  expect(said).toHaveLength(1)
  expect((await paneText($)).some(row => /^not working: account_command · exit 127 · \d+ times running/.test(row))).toBe(true)
  failing = false
  await w.clock.advance(2 * 60_000)
  expect((await paneText($)).some(row => row.startsWith('not working: account_command'))).toBe(false)
  expect(w.toasts.filter(t => t.startsWith('g-line: account_command failed'))).toHaveLength(1)
})

test('0.29: a usage_command that keeps failing is said once and listed in the pane', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], usage_command: ['use'] }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'use' ? { value: { exitCode: 2, stdout: '', stderr: 'offline' } } : undefined)
  engineBelow(on)
  await start($)
  await w.clock.advance(8 * 60_000)
  expect(w.toasts.filter(t => t.startsWith('g-line: usage_command failed 3 times (exit 2)'))).toHaveLength(1)
  expect((await paneText($)).some(row => row.startsWith('not working: usage_command · exit 2'))).toBe(true)
})

test('0.29: a store read that throws for one key leaves line 2, the other sessions and keep-warm going', { timeoutMs: 180_000 }, async ($, on) => {
  const raw: Record<string, unknown> = { 's:broken': { at: NOW * 1000, state: 'idle', since: NOW * 1000 } }
  const kept = new Proxy(raw, {
    get(target, key) {
      if (key === 's:broken') throw new Error('store busy')
      return Reflect.get(target, key)
    },
  })
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  hintBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(15_000)
  expect(raw['s:session-1']).toBeDefined()
  expect(await line2Has($, /^Opus 5\.5/)).toBe(true)
  await w.clock.advance(49 * 60_000)
  expect(forks).toBe(1)
  // Another session on this machine waits on its person: one entry that can't be read hides only itself.
  raw['s:other'] = { at: w.clock.now(), state: 'waiting', since: w.clock.now() }
  await w.clock.advance(15_000)
  expect(await line2Has($, /waiting/)).toBe(true)
})

test('0.29: a window reset is said once when session.measure and the beat both look in the same moment', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  await start($)
  // 92% of the 5-hour window, resetting in 20 seconds.
  await measure($, w, 92, 20)
  await w.clock.advance(15_000)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 1, resetsAt: ISO(NOW + 5 * 3600) }]
  const look = () => $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await Promise.all([w.clock.advance(15_000), look(), look(), look(), look(), look()])
  await w.clock.advance(30_000)
  expect(w.notes.filter(n => n.title === 'Usage window reset')).toHaveLength(1)
})

test('0.30.1: a re-read past its two-minute deadline still runs and is paid for: nothing goes beside it until it settles', { timeoutMs: 180_000 }, async ($, on) => {
  let calls = 0
  let answer: ((v: unknown) => void) | undefined
  const { w, run } = await idleUnder($, on, { keep_warm: { after: '45m', max: 2, min_context: '50k' } }, {
    fork: () => (++calls === 1 ? new Promise(resolve => { answer = resolve }) : undefined),
  })
  for (let i = 0; i < 300 && run.forks.length === 0; i++) await w.clock.advance(15_000)
  expect(run.forks).toHaveLength(1)
  // Past the deadline and well beyond: until 0.30.1 a second re-read went out here, beside the first.
  await w.clock.advance(5 * 60_000)
  expect(run.forks).toHaveLength(1)
  // It answers late; its lease is given back, and a later re-read may go.
  answer?.(READ_BACK)
  await w.clock.advance(15_000)
  expect(w.links?.[LEASE('warm_machine')]).toBeUndefined()
})

test('0.29: the re-read asks for haste in words, and names an effort only when the guard ran the turn lower', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { keep_warm: { after: '45m', max: 2, min_context: '50k' } })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.forks[0]?.prompt).toMatch(/without thinking it over/)
  expect('effort' in (run.forks[0] ?? {})).toBe(false)
})

test('0.29: under a guard effort rule the re-read is sent at the effort the turn ran at, so it reads the cache that turn wrote', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { rules: [{ left: 70, effort: 'high' }], keep_warm: { after: '45m', max: 2, min_context: '50k' } }, { effort: 'xhigh', percent: 40 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.forks[0]?.effort).toBe('high')
})

test('0.29: close to its compaction point a conversation gets no re-read and no hold, and g-line compacts it while warm', { timeoutMs: 180_000 }, async ($, on) => {
  // Claude Code was seen letting a big idle conversation lapse uncompacted here: its idle compaction isn't counted on.
  const { w, run } = await idleUnder($, on, { keep_warm: true }, { read: 865_000, tokens: 875_000, stored: { 'idle-compacts:machine': 0 } })
  await w.clock.advance(50 * 60_000)
  expect(run.forks).toHaveLength(0)
  expect(holdWrites(w)).toHaveLength(0)
  expect(run.triggers).toHaveLength(1)
  expect(w.toasts.some(t => t.startsWith('◆ idle conversation compacted before its cache lapsed') && t.endsWith('close to compacting anyway'))).toBe(true)
})

test('0.29: while the guard is paused, keep-warm re-reads a conversation on an account the rules hold', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { rules: [{ left: 50, stop: true }], keep_warm: { after: '45m', max: 2, min_context: '50k' } }, { percent: 60, resetsIn: 4.75 * 3600 })
  await $.command.run({ command: 'g-line', args: 'guard pause 3h' } as never)
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.triggers).toHaveLength(0)
})

test('0.29: the cache counts down from the lifetime the response reported for its write, and keeps it while later responses report none', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  const split = { value: { ephemeral_5m_input_tokens: 4000, ephemeral_1h_input_tokens: 0 } as Record<string, number> | undefined }
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 4000, model: 'claude-opus-5-5', ...(split.value ?? {}) } }
  } as never)
  await start($)
  // A subscription within its limits: Claude Code's own rule would say an hour.
  await measure($, w, 40)
  await stepWith($, 't1', 0)
  expect(await line2Has($, /^cache warm ~[45]m/)).toBe(true)
  split.value = { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 4000 }
  await stepWith($, 't2', 0)
  expect(await line2Has($, /^cache warm ~(59m|1h)/)).toBe(true)
  split.value = undefined
  await w.clock.advance(10 * 60_000)
  await stepWith($, 't3', 0)
  expect(await line2Has($, /^cache warm ~(59m|1h)/)).toBe(true)
})

test('0.29: a pause that runs out while a rule is in force says so once; ending it by hand isn\'t said twice', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  // Line 2 is drawn on every beat, as in a terminal.
  const minutes = async (n: number) => {
    for (let i = 0; i < n * 4; i++) {
      await w.clock.advance(15_000)
      await line2Has($, /./)
    }
  }
  await $.command.run({ command: 'g-line', args: 'guard pause 10m' } as never)
  await minutes(12)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · pause over'))).toHaveLength(1)
  await $.command.run({ command: 'g-line', args: 'guard pause 10m' } as never)
  await minutes(1)
  await $.command.run({ command: 'g-line', args: 'guard resume' } as never)
  await minutes(12)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · pause over'))).toHaveLength(1)
})

test('0.29: an account in none of the groups, under a rule for "other", is said once on this machine', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { account_command: ['acct'], guard: { groups: { team: ['team@'] }, rules: [{ groups: ['other'], left: 10, stop: true }] } }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'solo@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  await start($)
  await w.clock.advance(25 * 60_000)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · solo@example.com is in none of your groups'))).toHaveLength(1)
  expect(kept['ungrouped:solo@example.com']).toBeDefined()
})

test('0.29: during a turn on a newly switched account, the new account\'s readings are not shared as the old account\'s', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  engineBelow(on)
  await start($)
  await step($, 't0', 0, 'high')
  await measure($, w, 30, 4 * 3600)
  await w.clock.advance(30_000)
  expect((sharedRow(store, 'first@example.com') as { limits: { percentUsed: number }[] }).limits.map(l => l.percentUsed)).toEqual([30])
  // Switched while idle; the person's next turn runs on the second account for a few minutes.
  who = 'second@example.com'
  await w.clock.advance(5 * 60_000)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await measure($, w, 81, 3600)
  await w.clock.advance(60_000)
  // The first account's shared entry must not carry the second account's 81%: sessions still on the first would take it up.
  const first = (sharedRow(store, 'first@example.com') as { limits: { percentUsed: number }[] } | undefined)?.limits ?? []
  expect(first.map(l => l.percentUsed)).not.toContain(81)
})

test('0.29: an idle compaction no note reports is still found, by the engine\'s own count of the context', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // Claude Code compacts the idle conversation at about 54 minutes; its context figure doesn't move.
  await w.clock.advance(54 * 60_000)
  w.usage.counted = 9_000
  await w.clock.advance(3 * 60_000)
  expect(w.toasts.some(t => t.startsWith('◆ context compacted by Claude Code while idle'))).toBe(true)
})

test('0.29: a prompt held for later is not sent into another conversation that took over the process unannounced', { timeoutMs: 180_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const sent: string[] = []
  on('prompt.submit', ($, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: '' } }) as never)
  hintBelow(on)
  await start($)
  await measure($, w, 95)
  expect((await $.prompt.submit(typed('the old conversation\'s next step'))).drop).toBeDefined()
  sent.length = 0
  // Another conversation takes the process over with no session.end; then the window resets.
  ids.now = 'session-2'
  await w.clock.advance(15_000)
  await measure($, w, 1, 5 * 3600)
  await w.clock.advance(30_000)
  expect(sent).toEqual([])
})

test('0.30: a held prompt goes as the person\'s own words once the guard lets go, and their own copy stays theirs', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: { text: string; origin: unknown }[] = []
  on('prompt.submit', ($, e) => {
    subs.push({ text: e.text, origin: e.origin })
    return { text: e.text }
  })
  const box = boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  box.text = 'finish the report'
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(subs.map(x => x.text)).toEqual(['finish the report'])
  expect(subs[0]?.origin).toMatchObject({ kind: 'plugin', asUser: true })
  // The person's copy is theirs to clear: emptying the box could take an edit made a moment before.
  expect(box.text).toBe('finish the report')
  expect(w.toasts).toContain('◆ sent the prompt g-line was holding · your copy is still in the prompt box')
})

test('0.30: a held prompt Claude Code won\'t take is never lost: it goes back into an empty prompt box, said', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  let tries = 0
  on('prompt.submit', ($, e) => {
    if (e.origin?.kind !== 'plugin') return { text: e.text }
    tries += 1
    return { drop: 'the session is busy' }
  })
  const box = boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(tries).toBe(1)
  expect(box.text).toBe('finish the report')
  expect(w.toasts).toContain('◆ didn\'t send the held prompt · the session is busy · it\'s in your prompt box')
  await w.clock.advance(60_000)
  expect(tries).toBe(1)
})

test('0.30: a prompt with an image isn\'t queued, since a plugin can only send text; it says so', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  const r = await $.prompt.submit({ text: 'what is wrong in this screenshot', wait: false, origin: { kind: 'composer' },
    attachments: [{ type: 'image', mediaType: 'image/png' }] } as never)
  expect(r.drop).toBeDefined()
  expect(w.toasts).toContain('◆ not held for later · g-line can send text only, not an attachment or @file; send it when the hold lifts')
  // An @file mention isn't expanded for a plugin's prompt either; an email address is just text.
  await w.clock.advance(5000)
  expect((await $.prompt.submit(typed('review @src/report.ts please'))).drop).toBeDefined()
  expect(w.toasts.filter(t => t.startsWith('◆ not held for later')).length).toBe(2)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
})

test('0.30.1: a new prompt that can\'t be queued disarms the held one, which goes to the clipboard rather than being sent behind your back', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  const box = boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  box.text = 'what is wrong here'
  await w.clock.advance(5000)
  expect((await $.prompt.submit({ text: 'what is wrong here', wait: false, origin: { kind: 'composer' },
    attachments: [{ type: 'image', mediaType: 'image/png' }] } as never)).drop).toBeDefined()
  expect(w.copied).toContain('finish the report')
  expect(w.toasts).toContain('◆ didn\'t send the held prompt · you sent another · copied to your clipboard')
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
})

test('0.30.1: the held prompt is kept, exactly as typed, until a prompt you type is taken; one refused below leaves it queued', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  let refuseYours = true
  on('prompt.submit', ($, e) => {
    if (e.origin?.kind !== 'plugin' && refuseYours) return { drop: 'another plugin refused it' }
    subs.push(e.text)
    return { text: e.text }
  })
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('  indented line\n'))).drop).toBeDefined()
  // Paused, so yours would go; a hook below refuses it. The held one stays queued.
  await $.command.run({ command: 'g-line', args: 'guard pause 1m' } as never)
  expect((await $.prompt.submit(typed('something else'))).drop).toBe('another plugin refused it')
  refuseYours = false
  await w.clock.advance(15_000)
  expect(subs).toEqual(['  indented line\n'])
})

test('0.30: an email address is text: a prompt naming one is queued as usual', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('write to me@example.com'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual(['write to me@example.com'])
})

test('0.30: an expired lease is taken over only through its break lock: a fresh one waits, a stale one is cleared and the next beat takes it', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  const links = (w.links ??= {})
  // A session that died holding the lease, and another taking it over right now.
  links[LEASE('warm_machine')] = `session-8@${w.clock.now() - 1000}`
  links[`${LEASE('warm_machine')}.break`] = `session-9@${w.clock.now() + 60 * 60_000}`
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  // That takeover died too: its break lock runs out, is cleared, and the lease is taken on a later beat.
  links[`${LEASE('warm_machine')}.break`] = `session-9@${w.clock.now() - 1}`
  await w.clock.advance(60_000)
  expect(forks).toBe(1)
  expect(links[`${LEASE('warm_machine')}.break`]).toBeUndefined()
  expect(links[LEASE('warm_machine')]).toBeUndefined()
})

test('0.30: a lock file that something unreadable stands in for is said as such, not as another session re-reading', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  // A plain file where the lock should be: readlink fails, yet something is there.
  w.files[LEASE('warm_machine')] = 'not a link'
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  expect(w.toasts.concat(w.notes.map(n => n.text)).join('\n')).not.toMatch(/another session on this account is re-reading/)
})

test('0.30: when the stop a prompt was held by lifts while another still holds, the prompt waits on and goes when the guard lets go', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }, { left: 10, window: 'week', stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  await start($)
  const limits = async (five: number, week: number) => {
    const at = Math.floor(w.clock.now() / 1000)
    w.usage.limits = [{ kind: 'five_hour', percentUsed: five, resetsAt: ISO(at + 2 * 3600) },
      { kind: 'seven_day', percentUsed: week, resetsAt: ISO(at + 3 * 86_400) }]
    await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
      cost: { usd: 1 }, changed: ['rateLimits'] })
  }
  await limits(95, 50)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  // The 5-hour stop lifts; the week's holds now.
  await limits(95, 95)
  await w.clock.advance(15_000)
  await limits(3, 95)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
  expect(w.toasts.some(t => /dropped|didn't send/.test(t))).toBe(false)
  await limits(3, 20)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual(['finish the report'])
})

test('0.30: one re-read per account at a time, by a lock file: another session\'s lease waits it out, an expired one is taken and given back', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  ;(w.links ??= {})[LEASE('warm_machine')] = `session-9@${w.clock.now() + 52 * 60_000}`
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  await w.clock.advance(4 * 60_000)
  expect(forks).toBe(1)
  // Given back once the re-read is done.
  expect(w.links[LEASE('warm_machine')]).toBeUndefined()
})

test('0.30: a lease that can\'t be read is held: no re-read goes out when nobody knows who else would make one', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  w.run = argv => (argv[0] === 'readlink' && String(argv[1]).includes('/lease/') ? { deny: 'not allowed' } : undefined)
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(56 * 60_000)
  expect(forks).toBe(0)
})

test('0.30: a re-read that found the cache gone was still spent: the hour counts it and the day\'s ledger has it', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  on('model.fork', () => ({ value: { isAnswered: true, text: 'ok',
    usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 100_000 } } }) as never)
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(50 * 60_000)
  const hours = Object.keys(kept).filter(key => key.startsWith('warm:machine:'))
  expect(hours.map(key => kept[key])).toEqual([1])
  const day = Object.entries(kept).find(([key]) => key.startsWith('d:'))?.[1] as { warms?: number } | undefined
  expect(day?.warms).toBe(1)
})

// ------------------------------------------------------------ 0.31.0

test('0.31: an account switch that passes through an unreadable account reading still drops the old account\'s windows', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  await step($, 't1', 0, 'high')
  await measure($, w, 30, 4 * 3600)
  await w.clock.advance(30_000)
  // The command names no account for a while (signed out between two accounts), then the second one.
  who = ''
  await w.clock.advance(10 * 60_000 + 30_000)
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000 + 30_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  // Until 0.31 the empty reading hid the switch: the first account's 30% read as the second's, and was shared under its name.
  expect(tails[tails.length - 1]).not.toMatch(/5h 30%/)
  expect(sharedRow(store, 'second@example.com')).toBeUndefined()
})

test('0.31: readings say where they came from: a usage_command\'s old figure reads as old on line 1, and the pane names its source', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on, {}, {})
  w.config = { account_command: ['acct'], usage_command: ['usage'] }
  const resets = new Date(w.clock.now() + 3 * 3600_000).toISOString()
  const observed = new Date(w.clock.now() - 50 * 60_000).toISOString()
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? { value: { exitCode: 0, stdout: `{"five_hour":{"used_percentage":64,"resets_at":"${resets}","observed_at":"${observed}"}}\n`, stderr: '' } }
    : undefined)
  engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  await w.clock.advance(135_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  expect(tails[tails.length - 1]).toMatch(/5h last 64% · command 5\dm old/)
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160 } as never, viewport: { columns: 180, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /^5-hour 64% used, .* · read 5\dm ago \(\d\d:\d\d\) by your usage_command, so the figure may be behind$/ })).toBeDefined()
  await pane.unmount()
})

test('0.33.1: a re-read is also counted in the 0.32 link, so a session still on 0.32 sees it against the same hourly limit', { timeoutMs: 180_000 }, async ($, on) => {
  const { forks, counted, legacy, hour } = await otherProfileCounted($, on, 1)
  expect(forks).toBe(1)
  expect(counted).toBe('2')
  expect(legacy).toBe(`h${hour}@2`)
})

test('0.31: profiles with homes of their own share one hourly count per account: another\'s full hour holds this one\'s re-read', { timeoutMs: 180_000 }, async ($, on) => {
  expect((await otherProfileCounted($, on, 2)).forks).toBe(0)
})

test('0.31: a re-read under another profile\'s count adds to it, beside the lock file in the user\'s own home', { timeoutMs: 180_000 }, async ($, on) => {
  const { forks, counted } = await otherProfileCounted($, on, 1)
  expect(forks).toBe(1)
  expect(counted).toBe('2')
})

test('0.31: a held prompt survives a reload of the mod, and goes once the guard lets go', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  boxBelow(on)
  lastLoadSaved(on, { session: 'session-1', held: { text: 'finish the report', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect(subs).toEqual([])
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(subs).toEqual(['finish the report'])
})

test('0.31: a held prompt being sent when the mod reloaded isn\'t sent again: it goes back to the person, said', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  const box = boxBelow(on)
  lastLoadSaved(on, { session: 'session-1', sendingHeld: true, held: { text: 'finish the report', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(subs).toEqual([])
  expect(box.text).toBe('finish the report')
  expect(w.toasts.some(t => t.startsWith('◆ didn\'t send the held prompt · g-line reloaded while sending it, so it may have gone'))).toBe(true)
})

test('0.31: what another conversation was promised is not restored into this one', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  const box = boxBelow(on)
  lastLoadSaved(on, { session: 'session-0', held: { text: 'not yours', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(subs).toEqual([])
  expect(box.text).toBe('')
})

test('0.31: a turn\'s closing line says how far the account\'s plan windows moved while it ran, and nothing when another session worked too', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  engineBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  await start($)
  const resets = Math.floor(w.clock.now() / 1000) + 2 * 3600
  const at = (percentUsed: number) => [{ kind: 'five_hour', percentUsed, resetsAt: ISO(resets) }]
  // The turn before leaves this session's own reading: 34%.
  await $.turn.start({ text: 'go', turnId: 't1' })
  w.usage.limits = at(34)
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(20_000)
  // This turn starts from that reading, twenty seconds old, and its response reads 36%.
  await $.turn.start({ text: 'go on', turnId: 't2' })
  await w.clock.advance(5_000)
  w.usage.limits = at(36)
  await step($, 't2', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: 'acct Δ 5h ~+2%' })).toBeDefined()
  await ui.unmount()
  // Another session on the machine was working during the next turn: its spend is in the same figures, so no number.
  await w.clock.advance(20_000)
  await $.turn.start({ text: 'more', turnId: 't3' })
  store[`${ROSTER_PREFIX}other-session`] = { at: w.clock.now(), state: 'working', since: w.clock.now() }
  await w.clock.advance(15_000)
  w.usage.limits = at(39)
  await step($, 't3', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 30_000, isAborted: false, turnId: 't3', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: 'line-3' } as never)
  const shared = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-3',
    props: { word: 'Baked', durationMs: 30_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await shared.find({ type: 'Text', text: /acct Δ/ })).toBeUndefined()
  await shared.unmount()
})

test('0.33: a confirmed plan survives a reload with its original text and lease', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { resume: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  const due = NOW * 1000 + 90_000
  w.links = { [LEASE('resume_machine')]: 'session-1-original@' + (due + 900_000) }
  lastLoadSaved(on, { session: 'session-1', resume: { id: 'plan-1', at: due, reset: due, expiresAt: due + 900_000, window: '5h', key: 'machine', conversation: 'session-1', leaseToken: 'session-1-original', text: 'original instruction' } })
  await start($)
  await w.clock.advance(60_000)
  expect(subs).toEqual([])
  await w.clock.advance(60_000)
  expect(subs).toEqual(['original instruction'])
})

test('0.31: a "continue" being sent when the mod reloaded is only said, never sent again', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { resume: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  lastLoadSaved(on, { session: 'session-1', sendingResume: true, resume: { at: NOW * 1000 - 5_000, window: '5h', key: 'machine' } })
  await start($)
  await w.clock.advance(120_000)
  expect(subs).toEqual([])
  expect(w.toasts.some(t => t.includes('after the reset may have gone: g-line reloaded while sending it'))).toBe(true)
})

test('0.31: a prompt another conversation held is put on the clipboard, said, never into this one', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  lastLoadSaved(on, { session: 'session-0', held: { text: 'not yours', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  expect(w.copied).toEqual(['not yours'])
  expect(w.toasts.some(t => t.startsWith('◆ a prompt held in the previous conversation wasn\'t carried over'))).toBe(true)
})

test('0.31: /g-line audit lists what g-line did: the re-read it made, and the commands it ran by purpose', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  on('model.fork', () => READ_BACK as never)
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(50 * 60_000)
  await $.command.run({ command: 'g-line', args: 'audit' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160 } as never, viewport: { columns: 180, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /^\d\d:\d\d {2}keep-warm re-read · kept warm, / })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^your account_command · \d+× · last \d\d:\d\d$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^keep-warm lock files · \d+×/ })).toBeDefined()
  await pane.unmount()
})

test('0.32: with usage_shared, sessions on one account share one run of the usage_command; an old one is run again and published', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], usage_command: ['usage'], usage_shared: true }
  const resets = new Date(w.clock.now() + 3 * 3600_000).toISOString()
  const line = (pct: number) => `{"five_hour":{"used_percentage":${pct},"resets_at":"${resets}","observed_at":"${new Date(NOW * 1000).toISOString()}"}}`
  let runs = 0
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? (runs += 1, { value: { exitCode: 0, stdout: `${line(61)}\n`, stderr: '' } }) : undefined)
  engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  // Another session on the account ran it a moment ago.
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: w.clock.now(), command: 'usage', line: line(44) }
  await start($)
  await w.clock.advance(15_000)
  expect(runs).toBe(0)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  expect(tails[tails.length - 1]).toMatch(/5h 44%/)
  // Its run grows old: this session runs the command and publishes its own line for the others.
  await w.clock.advance(135_000)
  expect(runs).toBe(1)
  expect((store['usage-run:v2:team@example.com'] as { line: string }).line).toBe(line(61))
})

test('0.32: without usage_shared, each session runs its own usage_command', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], usage_command: ['usage'] }
  let runs = 0
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? (runs += 1, { value: { exitCode: 0, stdout: '{}\n', stderr: '' } }) : undefined)
  engineBelow(on)
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: w.clock.now(), command: 'usage', line: '{}' }
  await start($)
  await w.clock.advance(15_000)
  expect(runs).toBe(1)
  expect(store['usage-run:v2:team@example.com']).toEqual({ subject: 'team@example.com', at: NOW * 1000, command: 'usage', line: '{}' })
})

test('0.32: a shared usage run is used only when it is the same command and account, not from the future, and well formed', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], usage_command: ['usage', '--fast'], usage_shared: true }
  let runs = 0
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? (runs += 1, { value: { exitCode: 0, stdout: '{}\n', stderr: '' } }) : undefined)
  engineBelow(on)
  const now = w.clock.now()
  // Another command's run, another account's, one dated ahead, and a malformed copy: none stands in for this session's run.
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: now, command: 'usage', line: '{}' }
  store['usage-run:v2:other@example.com'] = { subject: 'other@example.com', at: now, command: 'usage\u0000--fast', line: '{}' }
  await start($)
  await w.clock.advance(15_000)
  expect(runs).toBe(1)
  expect(store['usage-run:v2:team@example.com']).toEqual(expect.objectContaining({ command: 'usage\u0000--fast', line: '{}' }))
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: w.clock.now() + 10 * 60_000, command: 'usage\u0000--fast', line: '{}' }
  await w.clock.advance(135_000)
  expect(runs).toBe(2)
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: 'soon', command: 'usage\u0000--fast', line: 7 }
  await w.clock.advance(135_000)
  expect(runs).toBe(3)
})

test('0.32: the audit lists a held prompt sent for you, in its own words, never the prompt or what refused it', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  on('prompt.submit', ($, e) => (e.origin?.kind === 'plugin' ? { drop: 'refused: secret plan for /home/me/project' } : { text: e.text }) as never)
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('the secret plan'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  await $.command.run({ command: 'g-line', args: 'audit' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160 } as never, viewport: { columns: 180, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /sent the prompt it held for you · Claude Code didn't take it; it went back to you$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /secret|\/home\/me/ })).toBeUndefined()
  await pane.unmount()
})

test('0.33: cancelling while the final held dispatch save is suspended wins', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  const gate = barrier()
  let paused = false
  on('state.set', async ($, e, next) => {
    if (!paused && e.key === 'outbox' && (e.value as { sendingHeld?: boolean }).sendingHeld) { paused = true; await gate.wait() }
    return next(e)
  })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  const beat = w.clock.advance(15_000)
  await gate.reached
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  gate.release()
  await beat
  expect(seen.prompts).toEqual([])
})

test('0.33: a failed held dispatch save admits no SDK submission', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  let fail = true
  on('state.set', ($, e, next) => {
    if (fail && e.key === 'outbox' && (e.value as { sendingHeld?: boolean }).sendingHeld) {
      fail = false
      return { value: { isSet: false, version: 0 } } as never
    }
    return next(e)
  })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual([])
  // The durable pending ID may be retried, but the denied claim never sent.
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual(['finish the report'])
})

test('0.33: a suspended share cannot put account A windows on account B', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true }] } }
  let who = 'a@example.com'
  w.run = argv => argv[0] === 'acct' ? { value: { exitCode: 0, stdout: who, stderr: '' } } : undefined
  const seen = engineBelow(on)
  const gate = barrier()
  let armed = false
  w.beforeStoreRead = async key => {
    if (armed && key.startsWith('g-line-limits:')) {
      armed = false
      await gate.wait()
    }
  }
  await start($)
  store['g-line-limits:v2:a@example.com:peer'] = { subject: 'a@example.com', limits: [{ kind: 'five_hour', percentUsed: 98, resetsAt: NOW + 3600, at: NOW }] }
  armed = true
  const beat = w.clock.advance(15_000)
  await gate.reached
  who = 'b@example.com'
  await $.command.run({ command: 'g-line', args: 'dashboard' } as never)
  gate.release()
  await beat
  expect((await $.prompt.submit(typed('new account task'))).drop).toBeUndefined()
  expect(seen.prompts).toContain('new account task')
})

test('0.33: a fork settling between timeout and cleanup is counted', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { after: '45m', max: 1, min_context: '50k', per_hour: 1 } } }
  engineBelow(on)
  const fork = barrier()
  const audit = barrier()
  on('model.fork', async () => { await fork.wait(); return READ_BACK as never })
  on('state.set', async ($, e, next) => {
    if (e.key === 'audit' && JSON.stringify(e.value).includes('no answer within two minutes')) await audit.wait()
    return next(e)
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  const beat = w.clock.advance(54 * 60_000)
  await fork.reached
  await audit.reached
  fork.release()
  // Let the real fork settle before releasing the deadline's audit.
  // A sequence of host round trips lets fork settlement reach the plugin
  // before the paused audit completes.
  for (let i = 0; i < 5; i++) await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  audit.release()
  await beat
  await w.clock.advance(15_000)
  const day = Object.entries(kept).find(([key]) => key.startsWith('d:'))?.[1] as { warms?: number } | undefined
  expect(day?.warms).toBe(1)
})

test('0.33: cancel after SDK admission says the send is already in progress', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const admitted = barrier()
  const submissions: string[] = []
  boxBelow(on)
  on('prompt.submit', async ($, e) => {
    if (e.origin?.kind === 'plugin') {
      submissions.push(e.text)
      await admitted.wait()
    }
    return { text: e.text }
  })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  const beat = w.clock.advance(15_000)
  await admitted.reached
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  expect(w.toasts.some(t => t.includes('already handing the prompt'))).toBe(true)
  admitted.release()
  await beat
  await w.clock.advance(30_000)
  expect(submissions).toEqual(['finish the report'])
})

test('0.33: a resumed callback must own its exact lease, not a successor lease', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { resume: true } }
  const seen = engineBelow(on)
  const due = NOW * 1000 + 90_000
  w.links = { [LEASE('resume_machine')]: 'session-2-successor@' + (due + 900_000) }
  lastLoadSaved(on, { session: 'session-1', resume: { id: 'plan-1', at: due, reset: due, expiresAt: due + 900_000,
    window: '5h', key: 'machine', conversation: 'session-1', leaseToken: 'session-1-original', text: 'original instruction' } })
  await start($)
  await w.clock.advance(120_000)
  expect(seen.prompts).toEqual([])
  expect(w.links[LEASE('resume_machine')]).toBe('session-2-successor@' + (due + 900_000))
})

test('0.33: an unreadable canonical home never falls back to the profile home for a paid fork', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', min_context: '50k' } } }
  w.userHome = undefined
  engineBelow(on)
  let forks = 0
  on('model.fork', () => { forks++; return READ_BACK as never })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(54 * 60_000)
  expect(forks).toBe(0)
  expect(Object.keys(w.links ?? {})).toEqual([])
})

test('0.33: two loads sharing one host outbox cannot both claim the held ID', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  const host = lastLoadSaved(on, { session: 'session-1', held: { id: 'intent-1', text: 'finish the report',
    at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  // An old load still has its pending ID. It wins the host CAS before
  // this load observes the lifted hold.
  expect(host.otherClaim('intent-1')).toBe(true)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
  expect(host.read().box.sendingHeld).toBe(true)
  expect(host.otherClaim('intent-1')).toBe(false)
})

test('0.33: an answer arriving after an observed account switch cannot qualify its old windows', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true }] } }
  let who = 'a@example.com'
  w.run = argv => argv[0] === 'acct' ? { value: { exitCode: 0, stdout: who, stderr: '' } } : undefined
  on('prompt.submit', ($, e) => ({ text: e.text }))
  const request = barrier()
  on('turn.step', async function* ($, e) {
    await request.wait()
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { ...USAGE_ARGS, model: e.model } }
  })
  await start($)
  const answer = step($, 'old-account-request', 0, 'high')
  await request.reached
  who = 'b@example.com'
  await $.command.run({ command: 'g-line', args: 'dashboard' } as never)
  request.release()
  await answer
  await measure($, w, 98)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('new account task'))).drop).toBeUndefined()
})
