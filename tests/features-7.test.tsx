// The mod-only features end to end, through the engine's own dispatch (part 7 of 8). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import { NOW, ISO, USAGE_ARGS, sharedRow, LEASE, world, start, turn, engineBelow, step, measure, hintBelow, typed, line2Has, holdWrites, movingWorld, nearlyFull, paneText, idleUnder, stepWith, boxBelow, oneTurn, READ_BACK } from './world'

test('0.29: another conversation under the process that no event announced is found by its id on the next beat', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: after /model the cache reads cold, with what the next turn rebuilds; switching back reads warm again', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: with a rule naming an account, the account is read once every two minutes, never twice in a beat', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: idle sessions on one account don\'t rewrite the shared usage readings every beat', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: an account_command that keeps failing is said once, listed in the pane, and the row goes when it answers again', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a usage_command that keeps failing is said once and listed in the pane', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a store read that throws for one key leaves line 2, the other sessions and keep-warm going', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a window reset is said once when session.measure and the beat both look in the same moment', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30.1: a re-read past its two-minute deadline still runs and is paid for: nothing goes beside it until it settles', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: the re-read asks for haste in words, and names an effort only when the guard ran the turn lower', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { keep_warm: { after: '45m', max: 2, min_context: '50k' } })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.forks[0]?.prompt).toMatch(/without thinking it over/)
  expect('effort' in (run.forks[0] ?? {})).toBe(false)
})

test('0.29: under a guard effort rule the re-read is sent at the effort the turn ran at, so it reads the cache that turn wrote', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { rules: [{ left: 70, effort: 'high' }], keep_warm: { after: '45m', max: 2, min_context: '50k' } }, { effort: 'xhigh', percent: 40 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.forks[0]?.effort).toBe('high')
})

test('0.29: close to its compaction point a conversation gets no re-read and no hold, and g-line compacts it while warm', { timeoutMs: 300_000 }, async ($, on) => {
  // Claude Code was seen letting a big idle conversation lapse uncompacted here: its idle compaction isn't counted on.
  const { w, run } = await idleUnder($, on, { keep_warm: true }, { read: 865_000, tokens: 875_000, stored: { 'idle-compacts:machine': 0 } })
  await w.clock.advance(50 * 60_000)
  expect(run.forks).toHaveLength(0)
  expect(holdWrites(w)).toHaveLength(0)
  expect(run.triggers).toHaveLength(1)
  expect(w.toasts.some(t => t.startsWith('◆ idle conversation compacted before its cache lapsed') && t.endsWith('close to compacting anyway'))).toBe(true)
})

test('0.29: while the guard is paused, keep-warm re-reads a conversation on an account the rules hold', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { rules: [{ left: 50, stop: true }], keep_warm: { after: '45m', max: 2, min_context: '50k' } }, { percent: 60, resetsIn: 4.75 * 3600 })
  await $.command.run({ command: 'g-line', args: 'guard pause 3h' } as never)
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.triggers).toHaveLength(0)
})

test('0.29: the cache counts down from the lifetime the response reported for its write, and keeps it while later responses report none', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a pause that runs out while a rule is in force says so once; ending it by hand isn\'t said twice', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: an account in none of the groups, under a rule for "other", is said once on this machine', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: during a turn on a newly switched account, the new account\'s readings are not shared as the old account\'s', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: an idle compaction no note reports is still found, by the engine\'s own count of the context', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.29: a prompt held for later is not sent into another conversation that took over the process unannounced', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: a held prompt goes as the person\'s own words once the guard lets go, and their own copy stays theirs', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: a held prompt Claude Code won\'t take is never lost: it goes back into an empty prompt box, said', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: a prompt with an image isn\'t queued, since a plugin can only send text; it says so', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30.1: a new prompt that can\'t be queued disarms the held one, which goes to the clipboard rather than being sent behind your back', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30.1: the held prompt is kept, exactly as typed, until a prompt you type is taken; one refused below leaves it queued', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: an email address is text: a prompt naming one is queued as usual', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: an expired lease is taken over only through its break lock: a fresh one waits, a stale one is cleared and the next beat takes it', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: a lock file that something unreadable stands in for is said as such, not as another session re-reading', { timeoutMs: 300_000 }, async ($, on) => {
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
