// The mod-only features end to end, through the engine's own dispatch (part 2 of 4). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import { NOW, COMPACTED, USAGE_ARGS, world, start, turn, GUARD, engineBelow, step, measure, hintBelow, typed, outOfRereads, bigIdle, shrunkIdle, cacheShown, RESUMED, resumed, line2Has, stages, holdWrites } from './world'

test('0.21: out of re-reads, keep-warm compacts the idle conversation once, while its cache is still warm', { timeoutMs: 180_000 }, async ($, on) => {
  expect((await outOfRereads($, on, { after: '45m', max: 1 })).length).toBe(1)
})

test('0.21: with compact: false keep-warm lets the cache lapse as before', { timeoutMs: 180_000 }, async ($, on) => {
  expect((await outOfRereads($, on, { after: '45m', max: 1, compact: false })).length).toBe(0)
})

test('with compact: false keep-warm stands aside where Claude Code compacts an idle conversation itself', { timeoutMs: 180_000 }, async ($, on) => {
  // A session on this account was seen compacting while idle an hour ago.
  expect(await bigIdle($, on, { 'idle-compacts:machine': (NOW - 3600) * 1000 }, undefined, { compact: false })).toBe(0)
})

test('0.21: keep-warm holds a big conversation where Claude Code compacts idle ones, and stands that compaction down', { timeoutMs: 180_000 }, async ($, on) => {
  const { w, run } = await stages($, on, true, { 'idle-compacts:machine': (NOW - 3600) * 1000 })
  await w.clock.advance(55 * 60_000)
  expect(run.forks).toBe(1)
  // Claude Code's idle compaction comes about 54 minutes in: keep-warm re-read at 45, so the hold
  // file the PreCompact command reads names a second still to come.
  expect(Number(holdWrites(w).at(-1)?.text) > NOW + 55 * 60).toBe(true)
})

test('0.19.3: a sighting on another account leaves this account\'s big conversations to keep-warm', { timeoutMs: 180_000 }, async ($, on) => {
  // One machine, many accounts: Claude Code turns idle compaction on per account.
  expect(await bigIdle($, on, { 'idle-compacts:other@example.com': (NOW - 3600) * 1000 }, 'me@example.com')).toBe(1)
})

test('0.19.3: a sighting on this account still counts when the account is read', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compacts:me@example.com': (NOW - 3600) * 1000 }, 'me@example.com', { compact: false })).toBe(0)
})

test('0.19.3: the old machine-wide sighting no longer counts', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compaction-seen': (NOW - 3600) * 1000 })).toBe(1)
})

test('0.20: a sighting from before 0.20 (it may have been a /clear) no longer counts', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compaction-seen:machine': (NOW - 3600) * 1000 })).toBe(1)
})

test('0.20: a conversation that shrank to a summary with nobody typing is an idle compaction', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 1)).toEqual(['idle-compacts:machine'])
})

test('0.20: /clear is no idle compaction', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 0, 'clear')).toEqual([])
})

test('0.20: an emptied conversation is no idle compaction, even unseen', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 0)).toEqual([])
})

test('0.20: /compact and /rewind while idle are the person\'s, not idle compaction', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 1, 'compact')).toEqual([])
})

test('0.20: /rewind while idle is no idle compaction', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 3, 'rewind')).toEqual([])
})

test('0.18.0: until an idle compaction is seen on this machine, keep-warm keeps a big conversation warm', { timeoutMs: 180_000 }, async ($, on) => {
  // Claude Code switches idle compaction on per account, out of sight: none seen, none counted on.
  expect(await bigIdle($, on)).toBe(1)
})

test('0.18.0: an idle compaction seen counts from then on, and an old sighting does not', { timeoutMs: 180_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compacts:machine': (NOW - 30 * 86_400) * 1000 })).toBe(1)
})

test('0.18.0: a compaction with no turn running records that Claude Code compacts idle conversations here', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  engineBelow(on)
  const compacts = async (trigger: string) => {
    w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger })
    await w.clock.advance(60_000)
  }
  const done = (turnId: string) => $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId, reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  // Mid-turn: Claude Code's, but not idle.
  await compacts('auto')
  expect(w.toasts).toContain('◆ context compacted')
  expect(kept['idle-compacts:machine']).toBeUndefined()
  await step($, 't1', 1, 'high')
  await done('t1')
  // The person's own /compact.
  await compacts('manual')
  expect(w.toasts).toContain('◆ context compacted by /compact')
  expect(kept['idle-compacts:machine']).toBeUndefined()
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'high')
  await done('t2')
  await compacts('auto')
  expect(typeof kept['idle-compacts:machine']).toBe('number')
})

test('0.19.3: a big conversation that lapses uncompacted after an idle hour clears the sighting', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = { 'idle-compacts:machine': (NOW - 3600) * 1000 }
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { compact: false } } }
  let lapsed = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    const usage = lapsed
      ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 250_000, model: 'claude-opus-5-5' }
      : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  } as never)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 250_000, cache_creation_input_tokens: 0 } } } as never
  })
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  }
  await start($)
  await measure($, w, 40)
  await turnOf('t1')
  // Keep-warm stands aside for the compaction the sighting promises; none comes.
  await w.clock.advance(65 * 60_000)
  expect(forks).toBe(0)
  lapsed = true
  await turnOf('t2')
  expect(kept['idle-compacts:machine']).toBe(0)
  expect(w.toasts.filter(t => t === '◆ big conversations here are kept warm again · no idle compaction came').length).toBe(1)
  // From now on the account's big conversations are kept warm.
  lapsed = false
  await turnOf('t3')
  await w.clock.advance(55 * 60_000)
  expect(forks).toBe(1)
})

test('0.19.3: a cache that lapses within the hour leaves the sighting alone', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = { 'idle-compacts:machine': (NOW - 3600) * 1000 }
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { compact: false } } }
  let lapsed = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    const usage = lapsed
      ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 250_000, model: 'claude-opus-5-5' }
      : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  } as never)
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  }
  await start($)
  await measure($, w, 40)
  await turnOf('t1')
  await w.clock.advance(20 * 60_000)
  lapsed = true
  await turnOf('t2')
  await w.clock.advance(60_000)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
  expect(kept['idle-compacts:machine']).not.toBe(0)
})

test('0.18.0: a resumed conversation shows its cache before its first request, from Claude Code\'s own figures', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 600, 180_000, false)
  await start($)
  await measure($, w, 40)
  expect(await line2Has($, /^cache warm ~50m \(180k\)$/)).toBe(true)
  // Read once: the file is gone.
  expect(w.files[RESUMED]).toBeUndefined()
})

test('0.18.0: a conversation resumed after the cache lapsed reads cold, with what the next turn rebuilds', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 5 * 3600, 150_000, true)
  await start($)
  await measure($, w, 40)
  expect(await line2Has($, /^cache cold, next turn rebuilds 150k$/)).toBe(true)
})

test('0.18.0: Claude Code\'s verdict sets the lifetime: expired after 10 minutes means a five-minute cache', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 600, 90_000, true)
  await start($)
  await measure($, w, 40)
  expect(await line2Has($, /^cache cold/)).toBe(true)
})

test('0.18.0: figures the command leaves a little after the session starts are read on the beat', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  await start($)
  await measure($, w, 40)
  expect(await cacheShown($)).toBe(false)
  resumed(w, 120, 120_000, false)
  await w.clock.advance(16_000)
  expect(await line2Has($, /^cache warm ~5[78]m \(120k\)$/)).toBe(true)
})

test('0.18.0: a fresh start restores nothing, and neither does a file left from an earlier start', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 60, 90_000, false, NOW - 3600)
  await start($)
  await measure($, w, 40)
  expect(await cacheShown($)).toBe(false)
})

test('0.18.0: keep-warm leaves a resumed conversation alone until its first request, then keeps it', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  resumed(w, 60, 100_000, false)
  await start($)
  await measure($, w, 40)
  await w.clock.advance(55 * 60_000)
  // Claude Code would answer `nothing-to-fork`: no re-read tried, and keep-warm still on.
  expect(forks).toBe(0)
  expect(w.toasts.some(t => t.startsWith('Keep-warm stopped'))).toBe(false)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(1)
})

// ------------------------------------------------------------ 0.7.1

test('an account change counts the cache cold: line 2 says so, the next turn\'s receipt says it rebuilt after the change', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  let rebuild = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: rebuild
        ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 101_000, model: 'claude-opus-5-5' }
        : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' } }
  } as never)
  hintBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word}`}</Text>
  })
  const line2 = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
    const found = await ui.find({ type: 'Text', text: /^cache / })
    await ui.unmount()
    return found?.text
  }
  await start($)
  await measure($, w, 30)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  expect(await line2()).toMatch(/^cache warm/)
  // The account manager switches accounts; the next reading (ten minutes on) sees it.
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000)
  expect(await line2()).toBe('cache cold (account changed), next turn rebuilds 100k')
  expect(w.toasts.filter(t => t === '◆ account changed · the next turn starts a new cache').length).toBe(1)
  // The next turn writes the whole conversation again; its receipt says what it followed.
  rebuild = true
  await $.turn.start({ text: 'go', turnId: 't2' })
  const stream = $.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 4000 }, viewport: { columns: 160, rows: 40 } })
  expect(await line.find({ type: 'Text', text: 'cache cold after account change · rebuilt 101k' })).toBeDefined()
  await line.unmount()
  // The new account's cache is warm again.
  expect(await line2()).toMatch(/^cache warm/)
})

test('/g-line guard simulate tries the rules with no quota spent, and a headless run is told the guard has no readings', { timeoutMs: 180_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  engineBelow(on)
  hintBelow(on)
  const logs: string[] = []
  on('ui.log', ($, e) => {
    logs.push((e as unknown as { text: string }).text)
    return { value: undefined } as never
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: false })
  expect(await $.prompt.submit({ text: 'run it', wait: false, origin: { kind: 'sdk' } } as never)).toEqual({ text: 'run it' })
  expect(await $.prompt.submit({ text: 'again', wait: false, origin: { kind: 'sdk' } } as never)).toEqual({ text: 'again' })
  expect(logs).toEqual(['g-line guard: no usage readings in this session yet, so its rules cannot act on this prompt.'])
  await $.command.run({ command: 'g-line', args: 'guard simulate 5h 96' } as never)
  expect(w.toasts.some(t => t.startsWith('◆ guard · held: 4% of 5h left') && t.endsWith(' · simulated'))).toBe(true)
  expect((await $.prompt.submit(typed('try it'))).drop).toMatch(/^g-line held this: 4% of the 5-hour window left/)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^guard: held, 4% 5h left till \d\d:\d\d \(sim\)$/ })).toBeDefined()
  await ui.unmount()
  // It ends by itself after 15 minutes.
  await w.clock.advance(16 * 60_000)
  expect(await $.prompt.submit(typed('after'))).toEqual({ text: 'after' })
  expect(w.toasts.some(t => t === '◆ guard · simulation over, real readings again')).toBe(true)
})

test('keep-warm keeps only the session typed in last on its account, and shows what its re-reads cost', { timeoutMs: 180_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  hintBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    w.usage.cost += 0.04
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.prompt.submit(typed('go'))
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  expect(kept['touched:machine']).toEqual({ session: 'session-1', at: expect.any(Number) })
  // The person types in another session on the same account: this one isn't kept.
  kept['touched:machine'] = { session: 'session-2', at: 0 }
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  // Back here: the next idle stretch is kept, and line 2 and the pane say what it cost.
  await $.prompt.submit(typed('back'))
  await $.turn.start({ text: 'back', turnId: 't2' })
  await step($, 't2', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(49 * 60_000)
  expect(forks).toBe(1)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^kept warm 1\/\d · \$0\.04, compaction on hold$/ })).toBeDefined()
  await ui.unmount()
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 60 } })
  expect(await pane.find({ type: 'Text', text: /kept warm 1× \(\$0\.04\)/ })).toBeDefined()
  await pane.unmount()
})
