// The mod-only features end to end, through the engine's own dispatch (part 8 of 8). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import { ROSTER_PREFIX } from '../hooks/roster'
import { NOW, ISO, USAGE_ARGS, sharedRow, LEASE, world, start, turn, HINT_PROPS, engineBelow, step, measure, typed, resumed, boxBelow, oneTurn, READ_BACK, otherProfileCounted, lastLoadSaved, barrier } from './world'

test('0.30: when the stop a prompt was held by lifts while another still holds, the prompt waits on and goes when the guard lets go', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: one re-read per account at a time, by a lock file: another session\'s lease waits it out, an expired one is taken and given back', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: a lease that can\'t be read is held: no re-read goes out when nobody knows who else would make one', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.30: a re-read that found the cache gone was still spent: the hour counts it and the day\'s ledger has it', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: an account switch that passes through an unreadable account reading still drops the old account\'s windows', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: readings say where they came from: a usage_command\'s old figure reads as old on line 1, and the pane names its source', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33.1: a re-read is also counted in the 0.32 link, so a session still on 0.32 sees it against the same hourly limit', { timeoutMs: 300_000 }, async ($, on) => {
  const { forks, counted, legacy, hour } = await otherProfileCounted($, on, 1)
  expect(forks).toBe(1)
  expect(counted).toBe('2')
  expect(legacy).toBe(`h${hour}@2`)
})

test('0.31: profiles with homes of their own share one hourly count per account: another\'s full hour holds this one\'s re-read', { timeoutMs: 300_000 }, async ($, on) => {
  expect((await otherProfileCounted($, on, 2)).forks).toBe(0)
})

test('0.31: a re-read under another profile\'s count adds to it, beside the lock file in the user\'s own home', { timeoutMs: 300_000 }, async ($, on) => {
  const { forks, counted } = await otherProfileCounted($, on, 1)
  expect(forks).toBe(1)
  expect(counted).toBe('2')
})

test('0.31: a held prompt survives a reload of the mod, and goes once the guard lets go', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: a held prompt being sent when the mod reloaded isn\'t sent again: it goes back to the person, said', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: what another conversation was promised is not restored into this one', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: a turn\'s closing line says how far the account\'s plan windows moved while it ran, and nothing when another session worked too', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: a confirmed plan survives a reload with its original text and lease', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: a "continue" being sent when the mod reloaded is only said, never sent again', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.31: a prompt another conversation held is put on the clipboard, said, never into this one', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  lastLoadSaved(on, { session: 'session-0', held: { text: 'not yours', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  expect(w.copied).toEqual(['not yours'])
  expect(w.toasts.some(t => t.startsWith('◆ a prompt held in the previous conversation wasn\'t carried over'))).toBe(true)
})

test('0.31: /g-line audit lists what g-line did: the re-read it made, and the commands it ran by purpose', { timeoutMs: 300_000 }, async ($, on) => {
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
  // What ran while the session started carries the time it ran: until 0.34 it read "Thu 00:00", from 1970.
  expect(await pane.find({ type: 'Text', text: /^terminal check \(uname\) · \d+× · last \d\d:\d\d$/ })).toBeDefined()
  await pane.unmount()
})

test('0.32: with usage_shared, sessions on one account share one run of the usage_command; an old one is run again and published', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.32: without usage_shared, each session runs its own usage_command', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.32: a shared usage run is used only when it is the same command and account, not from the future, and well formed', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.32: the audit lists a held prompt sent for you, in its own words, never the prompt or what refused it', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: cancelling while the final held dispatch save is suspended wins', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: a failed held dispatch save admits no SDK submission', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: a suspended share cannot put account A windows on account B', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: a fork settling between timeout and cleanup is counted', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: cancel after SDK admission says the send is already in progress', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: a resumed callback must own its exact lease, not a successor lease', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: an unreadable canonical home never falls back to the profile home for a paid fork', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: two loads sharing one host outbox cannot both claim the held ID', { timeoutMs: 300_000 }, async ($, on) => {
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

test('0.33: an answer arriving after an observed account switch cannot qualify its old windows', { timeoutMs: 300_000 }, async ($, on) => {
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
