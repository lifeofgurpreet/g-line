// The mod-only features end to end, through the engine's own dispatch (part 6 of 8). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { NOW, ISO, HOLD, COMPACTED, USAGE_ARGS, sharedRow, world, start, turn, feedServer, HINT_PROPS, engineBelow, step, measure, hintBelow, typed, outOfRereads, resumed, line2Has, stages, holdWrites, CONFIG, movingWorld, nearlyFull, paneText, heldAt } from './world'

test('0.23: out of re-reads, it\'s handed to Claude Code, whose idle compaction it sees through the PostCompact note', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, kept, run } = await stages($, on, { max: 1 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  // Out of re-reads: nothing held, Claude Code's own compaction may still come.
  expect(await line2Has($, /handed to Claude Code/)).toBe(true)
  // Claude Code compacts at about 54 minutes; its PostCompact command leaves a note, and the context figure drops.
  await w.clock.advance(5 * 60_000)
  w.files[COMPACTED] = JSON.stringify({ at: NOW + 54 * 60, trigger: 'auto' })
  w.usage.tokens = 14_000
  await w.clock.advance(60_000)
  expect(await line2Has($, /^compacted by Claude Code, next turn caches 14k$/)).toBe(true)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
  expect(w.toasts).toContain('◆ context compacted by Claude Code while idle · 250k → 14k')
  // And g-line never compacts it after.
  await w.clock.advance(60 * 60_000)
  expect(run.triggers).toEqual([])
})

test('0.23: Claude Code\'s compaction is seen by its context figure alone, when no note comes', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(54 * 60_000)
  ;(w.usage as { tokens?: number }).tokens = undefined
  await w.clock.advance(60_000)
  expect(await line2Has($, /^compacted by Claude Code/)).toBe(true)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
})

test('0.23: g-line compacts only as the fallback, after Claude Code\'s own point has passed with nothing compacted', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 1 })
  await w.clock.advance(57 * 60_000)
  expect(run.triggers).toEqual([])
  // Keep-warm compacts when a re-read would have been due, with the cache still warm.
  await w.clock.advance(40 * 60_000)
  expect(run.triggers.length).toBe(1)
  expect(await line2Has($, /^compacted by g-line, next turn caches 14k$/)).toBe(true)
  // Its PostCompact note is keep-warm's own compaction, not Claude Code's idle one.
  await w.clock.advance(60_000)
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(await line2Has($, /^compacted by g-line/)).toBe(true)
  expect(w.toasts.some(t => t.includes('by Claude Code while idle'))).toBe(false)
})

test('0.23: under Claude Code\'s size, keep-warm\'s fallback needs no wait for it', { timeoutMs: 300_000 }, async ($, on) => {
  // 120k: Claude Code's idle compaction doesn't touch it, so out of re-reads keep-warm compacts at its own time.
  expect((await outOfRereads($, on, { after: '45m', max: 1 })).length).toBe(1)
})

test('0.23: with compact: false nothing is ever deferred', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 3, compact: false })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  expect(holdWrites(w)).toEqual([])
})

test('0.23: without a guard rule nothing is held, deferred, re-read or compacted', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await stages($, on, undefined)
  await w.clock.advance(50 * 60_000)
  expect(run.forks).toBe(0)
  expect(holdWrites(w)).toEqual([])
  await w.clock.advance(60 * 60_000)
  expect(run.triggers).toEqual([])
})

test('0.23: a turn lets go of the hold', { timeoutMs: 300_000 }, async ($, on) => {
  const { w } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  w.files[HOLD] = holdWrites(w).at(-1)?.text ?? ''
  await $.turn.start({ text: 'again', turnId: 't2' })
  expect(w.files[HOLD]).toBeUndefined()
})

test('0.23: line 2 shows the effort the turn runs at, not a setting changed under it between tool steps', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  engineBelow(on)
  await start($)
  await measure($, w, 27)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  // Another session saved `/effort medium` mid-turn: Claude Code keeps xhigh through the tool steps.
  await step($, 't1', 1, 'medium')
  await step($, 't1', 2, 'medium')
  expect(await line2Has($, /xhigh/)).toBe(true)
  expect(await line2Has($, /medium/)).toBe(false)
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // The next turn's first request names the new level, and it stands from there.
  await $.turn.start({ text: 'again', turnId: 't2' })
  await step($, 't2', 0, 'medium')
  expect(await line2Has($, /medium/)).toBe(true)
})

// ------------------------------------------------- 0.23.1: one compaction path, the commands' notes

test('0.23.1: a compaction mid-turn reaches that turn\'s receipt, with the size it replaced', { timeoutMs: 300_000 }, async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(60_000)
  await $.turn.start({ text: 'more', turnId: 't2' })
  await step($, 't2', 0, 'high')
  // Claude Code compacts between two requests of the turn; its PostCompact command leaves the note.
  w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'auto' })
  w.usage.tokens = 14_000
  await step($, 't2', 1, 'high')
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(w.toasts).toContain('◆ context compacted · 250k → 14k')
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't2', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: 'compacted 250k → 14k' })).toBeDefined()
  await ui.unmount()
  // Mid-turn is not idle: no sighting of Claude Code's idle compaction.
  expect(kept['idle-compacts:machine']).toBeUndefined()
})

test('0.23.1: a /compact the person typed is said as theirs, on line 2 and in a toast', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(5 * 60_000)
  await $.command.run({ command: 'compact', args: '' } as never).catch(() => undefined)
  w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'manual' })
  w.usage.tokens = 14_000
  await w.clock.advance(60_000)
  expect(w.toasts).toContain('◆ context compacted by /compact · 250k → 14k')
  expect(await line2Has($, /^compacted, next turn caches 14k$/)).toBe(true)
  expect(kept['idle-compacts:machine']).toBeUndefined()
})

test('0.23.1: a note older than the last request is no compaction of this conversation', { timeoutMs: 300_000 }, async ($, on) => {
  const { w } = await stages($, on, undefined)
  w.files[COMPACTED] = JSON.stringify({ at: NOW - 600, trigger: 'auto' })
  await w.clock.advance(60_000)
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(w.toasts.some(t => t.startsWith('◆ context compacted'))).toBe(false)
  expect(await line2Has($, /compacted/)).toBe(false)
})

test('0.25.0: on a phone the figures take more rows, and Pulse\'s row, before one loses a part; times say whose clock they are on', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'ghostty' })
  // A zone this test's machine isn't in, so g-line says whose clock its times are on.
  w.config = { pulse: true, tz: 'Asia/Kathmandu', account_command: ['acct'] }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'me@example.com\n', stderr: '' } } : undefined)
  feedServer(on)
  engineBelow(on)
  await start($)
  await step($, 'observed', 0, 'high')
  const at = Math.floor(w.clock.now() / 1000)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 3, resetsAt: ISO(at + 8 * 3600 + 45 * 60 + 30) },
    { kind: 'seven_day', percentUsed: 30, resetsAt: ISO(at + 2 * 86400 + 9 * 3600 + 30) }]
  await $.session.measure({ context: { tokens: 600_000, window: 1_000_000, percent: 60 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  const hint = async (columns: number) => $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: HINT_PROPS as never, viewport: { columns, rows: 40 } })
  // 44 columns: line 2 over several rows, every figure whole, and no headline in their way.
  let ui = await hint(44)
  expect(await ui.find({ type: 'Text', text: /^5h 3% resets in 8h 45m \((\w{3} )?\d\d:\d\d UTC\+5:45\)$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^wk 30% resets in 2d 9h \(\w{3} \d\d:\d\d\)$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'me@example.com' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'ctx 60%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\b45m\b/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /(?<!8h )\b45m\b|\d+h\d+m|…/ })).toBeUndefined()
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  await ui.unmount()
  // A desktop's width: one row for the figures, and the headline is back.
  ui = await hint(200)
  expect(await ui.find({ type: 'Text', text: /^5h resets in 8h 45m \(/ })).toBeDefined()
  expect(await ui.find({ type: 'Link' })).toBeDefined()
  await ui.unmount()
})

// ---------------------------------------------------------------- notices

test('a notices_command: one toast per notice, a marker on line 2 while warn/urgent notices stand, none without a command', { timeoutMs: 300_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { notices_command: ['my-alerts-tool'], notices_interval_minutes: 5, notices_repeat_hours: 6 }
  let printed = JSON.stringify({ notices: [
    { id: 'u', level: 'urgent', text: 'A thing broke', detail: 'Details here' },
    { id: 'i', level: 'info', text: 'Only FYI' },
  ] })
  let calls = 0
  w.run = argv => {
    if (argv[0] !== 'my-alerts-tool') return undefined
    calls += 1
    return { value: { exitCode: 0, stdout: printed, stderr: '' } }
  }
  hintBelow(on)
  await start($)
  await w.clock.advance(20_000)
  expect(w.toasts.filter(t => t.includes('A thing broke'))).toHaveLength(1)
  expect(w.toasts.some(t => t.includes('Only FYI'))).toBe(false)
  const first = calls
  expect(first).toBe(1)
  // Within the interval the command isn't run again; past it, the same id isn't toasted again.
  await w.clock.advance(4 * 60_000)
  expect(calls).toBe(1)
  await w.clock.advance(2 * 60_000)
  expect(calls).toBeGreaterThan(1)
  expect(w.toasts.filter(t => t.includes('A thing broke'))).toHaveLength(1)
  // Line 2 carries the marker.
  const hint = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await hint.find({ type: 'Text', text: /⚠ 1 (· \/g-line )?notices/ })).toBeDefined()
  await hint.unmount()
  // Urgent repeats after two hours.
  await w.clock.advance(2 * 3600_000)
  expect(w.toasts.filter(t => t.includes('A thing broke')).length).toBeGreaterThanOrEqual(2)
  // A failing command keeps the last good list for two intervals, then means no notices and no marker.
  w.run = argv => (argv[0] === 'my-alerts-tool' ? { value: { exitCode: 1, stdout: printed, stderr: '' } } : undefined)
  await w.clock.advance(6 * 60_000)
  const kept = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await kept.find({ type: 'Text', text: /notices|⚠ 1/ })).toBeDefined()
  await kept.unmount()
  await w.clock.advance(12 * 60_000)
  const quiet = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await quiet.find({ type: 'Text', text: /notices|⚠ 1/ }).catch(() => undefined)).toBeUndefined()
  await quiet.unmount()
})

test('without a notices_command g-line runs nothing and shows no marker', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on, {}, {})
  let calls = 0
  w.run = argv => {
    if (argv[0] === 'my-alerts-tool') calls += 1
    return undefined
  }
  hintBelow(on)
  await start($)
  await w.clock.advance(60_000)
  expect(calls).toBe(0)
  const hint = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await hint.find({ type: 'Text', text: /notices/ }).catch(() => undefined)).toBeUndefined()
  await hint.unmount()
})

// ------------------------------------------------------------------ 0.29

test('0.29: an account switch takes the old account\'s windows off the line, out of the guard and out of the shared readings', { timeoutMs: 300_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 25, stop: true }] } }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  const seen = engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  // On the first account: 30% used, resetting in four hours, read with a response.
  await step($, 't1', 0, 'high')
  await measure($, w, 30, 4 * 3600)
  await w.clock.advance(30_000)
  expect((sharedRow(store, 'first@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(30)
  // The account manager switches accounts while the session sits idle; another session on the
  // second account has shared its window: 81% used, resetting in an hour.
  const at = Math.floor(w.clock.now() / 1000)
  store['g-line-limits:v2:second@example.com:peer'] = { subject: 'second@example.com', at: at * 1000, limits: [{ kind: 'five_hour', percentUsed: 81, resetsAt: at + 3600, at }] }
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000 + 30_000)
  // The second account's entry still says 81%: the first account's later-resetting 30% was not written over it.
  const second = (sharedRow(store, 'second@example.com') as { limits: { percentUsed: number; resetsAt: number }[] }).limits
  expect(second.map(l => l.percentUsed)).toEqual([81])
  // Line 1 reads the second account's window, and the stop rule (25% left) holds the prompt on it.
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  expect(tails[tails.length - 1]).toMatch(/5h 81%/)
  expect(tails[tails.length - 1]).not.toMatch(/5h 30%/)
  expect((await $.prompt.submit(typed('go'))).drop).toMatch(/19% of (its|the) 5-hour window left/)
  expect(seen.prompts).toEqual([])
  // The engine's own figure is still the first account's (its last response was on it): it stays out
  // until a response arrives on the second account.
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(15_000)
  expect((sharedRow(store, 'second@example.com') as { limits: { percentUsed: number }[] }).limits.map(l => l.percentUsed)).toEqual([81])
})

test('0.31: g-line never reads the conversation: a long idle stretch, with or without hooks.json\'s notes, asks for no messages', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  let reads = 0
  on('session.messages', () => {
    reads += 1
    return { value: [] } as never
  })
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(70 * 60_000)
  expect(reads).toBe(0)
})

test('0.29: the machine\'s zone is the system\'s, not the process\'s: a set tz that isn\'t the wall clock says whose clock it is', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  // The person's home zone in config; the laptop's own clock, as the system has it, is somewhere else.
  w.config = { tz: 'Asia/Kathmandu' }
  w.run = argv => (argv[0] === 'readlink' ? { value: { exitCode: 0, stdout: '/var/db/timezone/zoneinfo/Europe/Lisbon\n', stderr: '' } } : undefined)
  hintBelow(on)
  await start($)
  const at = Math.floor(w.clock.now() / 1000)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 34, resetsAt: ISO(at + 19 * 60 + 30) }]
  await $.session.measure({ context: { tokens: 600_000, window: 1_000_000, percent: 60 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^5h resets in 19m \((\w{3} )?\d\d:\d\d UTC\+5:45\)$/ })).toBeDefined()
  await ui.unmount()
})

test('0.29: with no tz set, times follow the zone the system keeps its clock in, whatever TZ the session was launched with', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.run = argv => (argv[0] === 'readlink' ? { value: { exitCode: 0, stdout: '/usr/share/zoneinfo/Asia/Kathmandu\n', stderr: '' } } : undefined)
  hintBelow(on)
  await start($)
  const at = Math.floor(w.clock.now() / 1000)
  const resets = at + 19 * 60 + 30
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 34, resetsAt: ISO(resets) }]
  await $.session.measure({ context: { tokens: 600_000, window: 1_000_000, percent: 60 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  const wall = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(resets * 1000))
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  // The wall clock's time, with nothing after it: it is this machine's own.
  expect(await ui.find({ type: 'Text', text: new RegExp(`^5h resets in 19m \\((\\w{3} )?${wall}\\)$`) })).toBeDefined()
  await ui.unmount()
})

test('0.29: a config.json that stops reading mid-session keeps its last good guard rules in force, and says so', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a config.json broken from the first read says its settings, guard rules included, are not in force', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a config.json that is JSON but not an object is said, not taken for an empty file', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  w.files[CONFIG] = '[ { "guard": { "rules": [ { "left": 10, "stop": true } ] } } ]'
  await start($)
  expect(w.toasts.some(t => t.startsWith('g-line: config.json isn\'t valid JSON (not a JSON object).'))).toBe(true)
})

test('0.29: a guard rule an edit makes unreadable mid-session is said as it happens', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: after /clear line 2 drops the old conversation\'s compaction forecast', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: after /resume in the same process, g-line reads and writes the resumed conversation\'s files, not the old one\'s', { timeoutMs: 300_000 }, async ($, on) => {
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

test('an account_command added to config.json while the session is open is read on the next beat, and one taken out leaves no account behind', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'you@example.com\n', stderr: '' } } : undefined)
  w.config = {}
  await start($)
  await turn($, w, 1)
  expect(await line2Has($, /you@example\.com/)).toBe(false)
  w.config = { account_command: ['acct'] }
  mtime = 2
  await w.clock.advance(30_000)
  expect(await line2Has($, /you@example\.com/)).toBe(true)
  w.config = {}
  mtime = 3
  await w.clock.advance(15_000)
  expect(await line2Has($, /you@example\.com/)).toBe(false)
})
