// The mod-only features end to end, through the engine's own dispatch (part 3 of 4). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { NOW, ISO, HOLD, COMPACTED, SUMMARY, USAGE_ARGS, sharedRow, LEASE, shell, world, start, turn, feedServer, HINT_PROPS, GUARD, engineBelow, step, spawn, measure, hintBelow, typed, outOfRereads, resumed, line2Has, stages, holdWrites, CONFIG, movingWorld, nearlyFull, paneText, heldAt } from './world'

test('keep-warm skips a session whose model changed since the last request', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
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
  w.model = 'claude-sonnet-5-5'
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
})

// ------------------------------------------------------------ 0.8.0

test('the roster: line 2 counts the other sessions on this machine and which wait on you; a permission ask here is written at once', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  hintBelow(on)
  // The first check asks the person; once they say yes, the call's own check
  // (Claude Code 2.1.308 runs one inside tool.call) allows it.
  let asked = false
  on('tool.check', () => (asked ? { decision: 'allow' } : ((asked = true), { decision: 'ask' })) as never)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const line2 = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
    const found = await ui.find({ type: 'Text', text: /other/ })
    await ui.unmount()
    return found?.text
  }
  await start($)
  await w.clock.advance(15_000)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ state: 'idle' }))
  expect(await line2()).toBeUndefined()
  kept['s:other-1'] = { at: w.clock.now(), state: 'waiting', since: w.clock.now() - 60_000, model: 'Opus 5.5' }
  kept['s:other-2'] = { at: w.clock.now(), state: 'working', since: w.clock.now() }
  kept['s:long-gone'] = { at: w.clock.now() - 10 * 60_000, state: 'idle', since: 0 }
  await w.clock.advance(15_000)
  expect(await line2()).toBe('2 others · 1 waiting')
  // An ask on the main loop: this session waits on the person, written before the next beat.
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'tu1' } as never)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ state: 'waiting' }))
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build' } as never)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ state: 'working' }))
  // The pane lists them; the account shows only where an account_command is set.
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: 'Sessions on this machine' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^waiting on you 1m · Opus 5\.5$/ })).toBeDefined()
  await pane.unmount()
  // Turned off, line 2 says nothing of them.
  await $.command.run({ command: 'g-line', args: 'set roster off' } as never)
  expect(await line2()).toBeUndefined()
  // The session's own entry goes when it ends.
  await $.command.run({ command: 'g-line', args: 'set roster on' } as never)
  await w.clock.advance(15_000)
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-1' } as never)
  expect(kept['s:session-1']).toBeUndefined()
})

test('a generic turn error never schedules a prompt; an explicit after-reset plan goes once, shown and cancellable', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { resume: true } }
  const seen = engineBelow(on)
  hintBelow(on)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const stopped = async (id: string) => {
    const previousLease = w.links?.[LEASE('resume_machine')]
    w.usage.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + 3600) }]
    await $.turn.start({ text: 'go', turnId: id })
    await $.turn.complete({ answer: '', durationMs: 4000, isAborted: false, turnId: id, reason: 'error' } as never)
    await w.clock.advance(10)
    expect(w.links?.[LEASE('resume_machine')]).toBe(previousLease)
    await $.command.run({ command: 'g-line', args: 'guard after-reset' } as never)
  }
  await start($)
  await stopped('t1')
  expect(w.notes.some(n => /^Usage limit: g-line sends "continue" at \d\d:\d\d, after the 5-hour reset\. \/g-line guard cancel stops it\.$/.test(n.text))).toBe(true)
  expect(w.links?.[LEASE('resume_machine')]).toMatch(/^session-1-[a-z0-9-]+@\d+$/)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^resumes \d\d:\d\d$/ })).toBeDefined()
  await ui.unmount()
  // Not before the reset; once after it, within the jitter.
  await w.clock.advance(55 * 60_000)
  expect(seen.prompts).toEqual([])
  await w.clock.advance(11 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
  expect(w.links?.[LEASE('resume_machine')]).toBeUndefined()
  await w.clock.advance(60 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
  // Cancelled, nothing goes.
  await stopped('t2')
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  expect(w.toasts[w.toasts.length - 1]).toBe('g-line won\'t send anything after the reset.')
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
  // Another session on the account holds the resume: this one only says so.
  ;(w.links ??= {})[LEASE('resume_machine')] = `session-9@${w.clock.now() + 2 * 3600_000}`
  await stopped('t3')
  expect(w.toasts[w.toasts.length - 1]).toMatch(/another session here goes on after the reset/)
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
})

test('without guard.resume a limit stop is only said, with the reset on your clock; the pane shows each window\'s reset', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  const seen = engineBelow(on)
  await start($)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: ISO(NOW + 2 * 3600) }, { kind: 'seven_day', percentUsed: 40, resetsAt: ISO(NOW + 3 * 86_400) }]
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.turn.complete({ answer: '', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'error' } as never)
  await w.clock.advance(10)
  expect(w.toasts.some(t => /^◆ the 5-hour window reads full · resets ~\d\d:\d\d$/.test(t))).toBe(true)
  await w.clock.advance(3 * 3600_000)
  expect(seen.prompts).toEqual([])
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 30, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + 2 * 3600) }]
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /^5-hour 30% used, resets (?:\w{3} )?\d\d:\d\d \(in (1h 59m|2h)\) · .*by this session/ })).toBeDefined()
  await pane.unmount()
})

// 0.8.1: what a live session showed.

test('a subagent\'s own turn leaves the main turn\'s record alone: the receipt keeps the guard\'s note', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  engineBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  await start($)
  await measure($, w, 92)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  await spawn($)
  // Every hook hears the subagent's run start and end, with its agentId.
  await $.turn.start({ text: 'look', turnId: 'a1-t', agentId: 'a1' } as never)
  await $.turn.complete({ answer: 'found it', durationMs: 2000, isAborted: false, turnId: 'a1-t', agentId: 'a1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-sonnet-5-5' } } as never)
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-1' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await line.find({ type: 'Text', text: 'guard: effort medium, 1 agent on a cheaper model' })).toBeDefined()
  await line.unmount()
})

test('0.29.1: a stop lets every finished background task\'s report through, in whatever order they come; a schedule\'s wake-up stays refused', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 96)
  await $.command.run({ command: 'g-line', args: 'guard once' } as never)
  expect(await $.prompt.submit(typed('start the agent'))).toEqual({ text: 'start the agent' })
  await $.turn.start({ text: 'start the agent', turnId: 't1' })
  await $.agent.spawn({ tool_use_id: 'tu', prompt: 'p', description: 'Look into it', subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: true, fork: false } as never)
  await $.turn.complete({ answer: 'started', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // A background shell finishes first. Until 0.29.1 the stop let one notice through per agent started,
  // whoever sent it: the shell's took the exception, and the agent's own report, paid for, was refused and lost.
  const shell = { text: '<task-notification>shell exited 0</task-notification>', wait: false, origin: { kind: 'task-notification' } } as never
  expect((await $.prompt.submit(shell)).drop).toBeUndefined()
  // The agent's report arrives while the session is idle: it goes on to Claude all the same.
  const report = { text: '<task-notification>done</task-notification>', wait: false, origin: { kind: 'task-notification' } } as never
  expect((await $.prompt.submit(report)).drop).toBeUndefined()
  // A schedule waking up starts new work, and is refused as before.
  expect((await $.prompt.submit({ text: 'check CI', wait: false, origin: { kind: 'scheduled-trigger' } } as never)).drop).toBeDefined()
  expect(seen.prompts).toEqual(['start the agent', '<task-notification>shell exited 0</task-notification>', '<task-notification>done</task-notification>'])
})

test('0.29.1: what the person types into a turn already running goes on into it, stop or no stop', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 50)
  await $.turn.start({ text: 'go', turnId: 't1' })
  // The window falls past the stop while the turn runs; the person steers it.
  await measure($, w, 96)
  expect(await $.prompt.submit({ text: 'not that file, the other one', wait: false, origin: { kind: 'composer' }, turnId: 't1' } as never))
    .toEqual(expect.objectContaining({ text: 'not that file, the other one' }))
  // A new prompt, with no turn to go into, is held as before.
  expect((await $.prompt.submit(typed('and now something new'))).drop).toBeDefined()
  expect(seen.prompts).toEqual(['not that file, the other one'])
})

test('a refusal while simulating says it was simulated', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  engineBelow(on)
  await start($)
  await measure($, w, 10)
  await $.command.run({ command: 'g-line', args: 'guard simulate 5h 96' } as never)
  const refused = await $.prompt.submit(typed('go on'))
  expect(refused.drop).toMatch(/^g-line held this: 4% of the 5-hour window left \(simulated\), at or under your 5% stop\./)
  // Every toast fits the toast's three lines: its way out is never cut off.
  expect(w.toasts.filter(t => t.includes('simulat')).every(t => t.length <= 110)).toBe(true)
})

test('an account switched while idle, with the next turn on the new account, is not called cold', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com (Max)'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  engineBelow(on)
  hintBelow(on)
  const line2 = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
    const found = await ui.find({ type: 'Text', text: /^cache / })
    await ui.unmount()
    return found?.text
  }
  await start($)
  await measure($, w, 30)
  await w.clock.advance(60_000)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // Within two minutes of the turn the account is read again, confirming the account its cache was written under.
  await w.clock.advance(3 * 60_000)
  // The plan's note changes: still the same account.
  who = 'first@example.com (Max, 40% left)'
  await w.clock.advance(10 * 60_000)
  expect(await line2()).toMatch(/^cache warm/)
  // The account manager switches while idle; the next turn runs on the new account before g-line reads it.
  who = 'second@example.com (Max)'
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(5 * 60_000)
  // The cache that turn wrote is the new account's, warm. Since 0.29 the account is read as the turn
  // starts, so the switch is known before the turn's first response: the old account's cache is said
  // to be gone once, as that turn begins, and the new one is never called cold.
  expect(await line2()).toMatch(/^cache warm/)
  expect(w.toasts.filter(t => t.startsWith('◆ account changed')).length).toBeLessThanOrEqual(1)
})

test('a planned "continue" is dropped by /clear, by the session ending, and by a prompt you type first', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { resume: true } }
  const seen = engineBelow(on)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const stopped = async (id: string) => {
    w.usage.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + 3600) }]
    await $.turn.start({ text: 'go', turnId: id })
    await $.turn.complete({ answer: '', durationMs: 4000, isAborted: false, turnId: id, reason: 'error' } as never)
    await w.clock.advance(10)
    await $.command.run({ command: 'g-line', args: 'guard after-reset' } as never)
  }
  await start($)
  await stopped('t1')
  expect(w.links?.[LEASE('resume_machine')]).toBeDefined()
  await $.session.end({ reason: 'clear', sessionId: 'session-1' } as never)
  expect(w.links?.[LEASE('resume_machine')]).toBeUndefined()
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual([])
  // You come back before the reset and type: your prompt goes, g-line's doesn't.
  await stopped('t2')
  w.usage.limits = []
  expect(await $.prompt.submit(typed('carry on with the tests'))).toEqual({ text: 'carry on with the tests' })
  expect(w.toasts[w.toasts.length - 1]).toBe('g-line won\'t send its prompt after the reset: you typed one.')
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['carry on with the tests'])
  // The guard paused when the time comes: nothing is sent, and it says why.
  await stopped('t3')
  await $.command.run({ command: 'g-line', args: 'guard pause 3h' } as never)
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['carry on with the tests'])
  expect(w.toasts.some(t => t === '◆ didn\'t send "continue" · the guard is paused')).toBe(true)
})

test('the agents rule leaves an agent type alone until it knows what that type runs on', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 92)
  await $.turn.start({ text: 'go', turnId: 't1' })
  // A plugin's agent whose definition picks its own model (it may be Haiku): never moved, so never moved up.
  await spawn($, 'reviewer-plugin:quick-check')
  // Claude Code's general-purpose agent runs on its parent's model, Opus here: moved down to Sonnet.
  await spawn($, 'general-purpose')
  expect(seen.models).toEqual([undefined, 'sonnet'])
})

test('0.12.0: a paced week holds a prompt ahead of pace, says so in plain words, and /g-line guard why lists the figures', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ pace: { reserve: 10, burst: 8 } }] } }
  const seen = engineBelow(on)
  await start($)
  // Two days into the week, 60% used: 8 + 82 x 2/7 = 31% is allowed by now.
  const resetsAt = Math.floor(w.clock.now() / 1000) + 5 * 86_400
  w.usage.limits = [{ kind: 'seven_day', percentUsed: 60, resetsAt: ISO(resetsAt) }]
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
    cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(15_000)
  expect(w.toasts.some(t => t === '◆ guard · over pace: 60% of the week used, 31% allowed · effort medium · agents on sonnet · new prompts held')).toBe(true)
  const refused = await $.prompt.submit(typed('go on'))
  expect(refused.drop).toMatch(/^g-line held this: ahead of pace: 60% of the week used, 31% allowed by now\./)
  await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  expect(w.toasts.some(t => t.startsWith('g-line guard: Held: new prompts stop. The hold lifts about '))).toBe(true)
  // back on pace once the week has used little: the prompt goes through
  w.usage.limits = [{ kind: 'seven_day', percentUsed: 20, resetsAt: ISO(resetsAt) }]
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
    cost: { usd: 1 }, changed: ['rateLimits'] })
  expect(await $.prompt.submit(typed('go on now'))).toEqual({ text: 'go on now' })
  expect(seen.prompts).toEqual(['go on now'])
})

test('0.12.0: a pass for one prompt belongs to the account it was given for: after a switch it lapses', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true }] } }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 96)
  await w.clock.advance(15_000)
  await $.command.run({ command: 'g-line', args: 'guard once' } as never)
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000)
  // The new account's own reading comes with its first response; the figure from before the switch says nothing about it (0.29).
  await step($, 't-second', 0, 'high')
  await measure($, w, 96)
  expect((await $.prompt.submit(typed('use the pass'))).drop).toBeDefined()
  expect(w.toasts.some(t => t.includes('your one-prompt pass lapsed: another account or window'))).toBe(true)
  // a held prompt sent again on the new account goes, but a pass given there is its own
  expect(await $.prompt.submit(typed('use the pass'))).toEqual({ text: 'use the pass' })
  expect(seen.prompts).toEqual(['use the pass'])
})

// ------------------------------------------------------------ 0.14.0

test('sessions on the same account share usage: an idle one reads what another just spent', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 12, stop: true }] } }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 84)
  await w.clock.advance(15_000)
  expect(await $.prompt.submit(typed('at 84'))).toEqual({ text: 'at 84' })
  const resets = Math.floor(w.clock.now() / 1000) + 2 * 3600
  // Another session on the same account, and one on another account, wrote theirs.
  store['g-line-limits:v2:team@example.com:peer'] = { subject: 'team@example.com', at: w.clock.now(), limits: [{ kind: 'five_hour', percentUsed: 88, resetsAt: resets, at: Math.floor(w.clock.now() / 1000), src: 'engine' }] }
  store['g-line-limits:v2:other@example.com:peer'] = { subject: 'other@example.com', at: w.clock.now(), limits: [{ kind: 'five_hour', percentUsed: 99, resetsAt: resets }] }
  await w.clock.advance(15_000)
  // The guard reads the shared 88%: 12% left, at its stop.
  expect((await $.prompt.submit(typed('at 88'))).drop).toMatch(/12% of the 5-hour window left/)
  // This session's own lower reading doesn't take it back.
  await measure($, w, 85)
  await w.clock.advance(15_000)
  expect((sharedRow(store, 'team@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(88)
  expect((sharedRow(store, 'other@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(99)
})

// ------------------------------------------------------------ 0.15.0

test('a usage_command reading from another machine reaches the guard; only a newer observation lowers it', { timeoutMs: 180_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  const held = () => (sharedRow(store, 'team@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed
  w.config = { account_command: ['acct'], usage_command: ['usage'], guard: { rules: [{ left: 12, stop: true }] } }
  let printed = ''
  let calls = 0
  w.run = argv => {
    if (argv[0] === 'acct') return { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    if (argv[0] === 'usage') {
      calls += 1
      return { value: { exitCode: 0, stdout: printed, stderr: '' } }
    }
    return undefined
  }
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 50)
  const resetMs = w.clock.now() + 2 * 3600 * 1000
  const resets = new Date(resetMs).toISOString()
  const seen = (ms: number) => new Date(ms).toISOString()
  printed = `{"five_hour":{"used_percentage":90,"resets_at":"${resets}","observed_at":"${seen(w.clock.now() + 60_000)}"}}\n`
  await w.clock.advance(135_000)
  expect(calls).toBeGreaterThan(0)
  // Another machine spent it: 10% left, under the 12% stop.
  expect((await $.prompt.submit(typed('at 90'))).drop).toMatch(/10% of the 5-hour window left/)
  expect(held()).toBe(90)
  // A failure, junk, and a lower figure observed before the 90 change nothing.
  printed = 'oops'
  await w.clock.advance(135_000)
  expect(held()).toBe(90)
  const before = new Date(w.clock.now() - 3600 * 1000).toISOString()
  printed = `{"five_hour":{"used_percentage":20,"resets_at":"${resets}","observed_at":"${before}"}}\n`
  await w.clock.advance(135_000)
  expect(held()).toBe(90)
  // The engine's own figure with no response behind it yet doesn't take it back either.
  await measure($, w, 55, Math.round((resetMs - w.clock.now()) / 1000))
  await w.clock.advance(15_000)
  expect(held()).toBe(90)
  // A newer, lower observation does: the 90 was wrong, or the window was given back.
  printed = `{"five_hour":{"used_percentage":30,"resets_at":"${resets}","observed_at":"${seen(w.clock.now())}"}}\n`
  await w.clock.advance(135_000)
  expect(held()).toBe(30)
})

test('a usage_command does nothing without an account_command', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on, {}, {})
  w.config = { usage_command: ['usage'], guard: { rules: [{ left: 12, stop: true }] } }
  let calls = 0
  w.run = argv => {
    if (argv[0] === 'usage') calls += 1
    return undefined
  }
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 50)
  await w.clock.advance(135_000)
  expect(calls).toBe(0)
  expect(await $.prompt.submit(typed('hi'))).toEqual({ text: 'hi' })
})

test('0.23: keep warm first: while keep-warm holds the cache with re-reads left, Claude Code\'s idle compaction waits', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  // The hold file the PreCompact command reads: a second in the future.
  const held = holdWrites(w).at(-1)
  expect(/^\d+\n$/.test(held?.text ?? '') && Number(held?.text) > NOW + 49 * 60).toBe(true)
  expect(await line2Has($, /kept warm 1\/3/)).toBe(true)
  // The deferral is the PreCompact command's alone: the mod hooks no `session.compact` that a
  // plugin seated above could pass over (Claude Code would say the hook was skipped).
  await $.session.compact({ trigger: 'auto', messages: SUMMARY } as never)
  expect(run.triggers).toEqual(['auto'])
  expect(w.toasts.some(t => t.startsWith('◆ Claude Code\'s idle compaction deferred'))).toBe(false)
})

test('0.23: a deferral the PreCompact command made is said once', { timeoutMs: 180_000 }, async ($, on) => {
  const { w } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  w.files[`${HOLD}.deferred`] = `${NOW + 54 * 60}\n`
  await w.clock.advance(60_000)
  expect(w.toasts.filter(t => t === '◆ Claude Code\'s idle compaction deferred · keep-warm holds the cache (kept warm 1/3)').length).toBe(1)
  expect(w.files[`${HOLD}.deferred`]).toBeUndefined()
})

test('0.23: out of re-reads, it\'s handed to Claude Code, whose idle compaction it sees through the PostCompact note', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.23: Claude Code\'s compaction is seen by its context figure alone, when no note comes', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(54 * 60_000)
  ;(w.usage as { tokens?: number }).tokens = undefined
  await w.clock.advance(60_000)
  expect(await line2Has($, /^compacted by Claude Code/)).toBe(true)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
})

test('0.23: g-line compacts only as the fallback, after Claude Code\'s own point has passed with nothing compacted', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.23: under Claude Code\'s size, keep-warm\'s fallback needs no wait for it', { timeoutMs: 180_000 }, async ($, on) => {
  // 120k: Claude Code's idle compaction doesn't touch it, so out of re-reads keep-warm compacts at its own time.
  expect((await outOfRereads($, on, { after: '45m', max: 1 })).length).toBe(1)
})

test('0.23: with compact: false nothing is ever deferred', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 3, compact: false })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  expect(holdWrites(w)).toEqual([])
})

test('0.23: without a guard rule nothing is held, deferred, re-read or compacted', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await stages($, on, undefined)
  await w.clock.advance(50 * 60_000)
  expect(run.forks).toBe(0)
  expect(holdWrites(w)).toEqual([])
  await w.clock.advance(60 * 60_000)
  expect(run.triggers).toEqual([])
})

test('0.23: a turn lets go of the hold', { timeoutMs: 180_000 }, async ($, on) => {
  const { w } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  w.files[HOLD] = holdWrites(w).at(-1)?.text ?? ''
  await $.turn.start({ text: 'again', turnId: 't2' })
  expect(w.files[HOLD]).toBeUndefined()
})

test('0.23: line 2 shows the effort the turn runs at, not a setting changed under it between tool steps', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.23.1: a compaction mid-turn reaches that turn\'s receipt, with the size it replaced', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.23.1: a /compact the person typed is said as theirs, on line 2 and in a toast', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.23.1: a note older than the last request is no compaction of this conversation', { timeoutMs: 180_000 }, async ($, on) => {
  const { w } = await stages($, on, undefined)
  w.files[COMPACTED] = JSON.stringify({ at: NOW - 600, trigger: 'auto' })
  await w.clock.advance(60_000)
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(w.toasts.some(t => t.startsWith('◆ context compacted'))).toBe(false)
  expect(await line2Has($, /compacted/)).toBe(false)
})

test('0.25.0: on a phone the figures take more rows, and Pulse\'s row, before one loses a part; times say whose clock they are on', { timeoutMs: 180_000 }, async ($, on) => {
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

test('a notices_command: one toast per notice, a marker on line 2 while warn/urgent notices stand, none without a command', { timeoutMs: 180_000 }, async ($, on) => {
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

test('without a notices_command g-line runs nothing and shows no marker', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.29: an account switch takes the old account\'s windows off the line, out of the guard and out of the shared readings', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.31: g-line never reads the conversation: a long idle stretch, with or without hooks.json\'s notes, asks for no messages', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.29: the machine\'s zone is the system\'s, not the process\'s: a set tz that isn\'t the wall clock says whose clock it is', { timeoutMs: 180_000 }, async ($, on) => {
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

test('0.29: with no tz set, times follow the zone the system keeps its clock in, whatever TZ the session was launched with', { timeoutMs: 180_000 }, async ($, on) => {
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
