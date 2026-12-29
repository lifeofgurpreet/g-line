// The mod-only features end to end, through the engine's own dispatch (part 2 of 8). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import { USAGE_ARGS, world, start, turn, engineBelow, step, measure, hintBelow } from './world'

test('keep-warm re-reads an idle hour-long cache at about 45 minutes, says so, and stops at its limit', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  hintBelow(on)
  const forks: string[] = []
  on('model.fork', ($, e) => {
    forks.push(e.prompt)
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(40 * 60_000)
  expect(forks.length).toBe(0)
  await w.clock.advance(9 * 60_000)
  expect(forks.length).toBe(1)
  expect(forks[0]).toMatch(/automatic keep-alive from the g-line plugin/)
  expect(w.toasts.filter(t => /^◆ cache kept warm · 100k re-read after 4\dm idle$/.test(t)).length).toBe(1)
  // The countdown starts over from the re-read: still warm well past the first hour.
  await w.clock.advance(30 * 60_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^cache warm/ })).toBeDefined()
  await ui.unmount()
  await w.clock.advance(60 * 60_000)
  expect(forks.length).toBe(2)
  // Only the first re-read of an idle stretch is said; line 2 counts the rest.
  expect(w.toasts.filter(t => t.includes('cache kept warm')).length).toBe(1)
  await w.clock.advance(120 * 60_000)
  expect(forks.length).toBe(2)
})

test('0.33.2: while keep-warm waits, it reads Claude Code\'s settings once a minute, not on every beat', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  hintBelow(on)
  const forks: string[] = []
  on('model.fork', ($, e) => {
    forks.push(e.prompt)
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(5 * 60_000)
  const before = w.settingsReads ?? 0
  // 80 beats: until 0.33.2 each read the settings (80); now one read stands a minute for keep-warm
  // and the status line check alike (20).
  await w.clock.advance(20 * 60_000)
  expect((w.settingsReads ?? 0) - before).toBeLessThanOrEqual(21)
  // Keep-warm itself is as it was: one re-read at about 45 minutes.
  expect(forks.length).toBe(0)
  await w.clock.advance(24 * 60_000)
  expect(forks.length).toBe(1)
})

test('a cache keeps the lifetime it was written with: the 5-hour window filling later does not turn it cold', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 40, 3 * 3600)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // Ten minutes on, other sessions on the account fill the window. The hour-long cache is still there.
  await w.clock.advance(10 * 60_000)
  await measure($, w, 100, 3 * 3600)
  await w.clock.advance(15_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^cache warm ~4\dm/ })).toBeDefined()
  await ui.unmount()
})

test('the guard pane says what keep-warm makes of this conversation now', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(10 * 60_000)
  await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 50 } })
  expect(await pane.find({ type: 'Text', text: /keep-warm: after 45m idle, up to 2 times, 50k\+ context, 0 so far · now: not idle long enough/ })).toBeDefined()
  await pane.unmount()
})

test('0.20: a re-read that finds no cache ends the stretch; the second time keep-warm is off for the session', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 100_000 } } } as never
  })
  await start($)
  await measure($, w, 40)
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  }
  await turnOf('t1')
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(1)
  // Once is the stretch's end, said nowhere: the next stretch tries again.
  expect(w.toasts.some(t => t.includes('keep-warm off'))).toBe(false)
  await turnOf('t2')
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(2)
  expect(w.toasts.filter(t => t === '◆ keep-warm off in this session · twice the kept cache was gone (a re-read wrote 100k of 100k)').length).toBe(1)
  await turnOf('t3')
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(2)
})

test('0.20: a re-read that gets no answer (an API error) is tried again, and keep-warm stays on', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return forks <= 2
      ? { value: { isAnswered: false, reason: 'api-error' } } as never
      : { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(3)
  expect(w.toasts.filter(t => t.includes('cache kept warm')).length).toBe(1)
  expect(w.toasts.some(t => t.includes('keep-warm off'))).toBe(false)
})

test('0.20: a guard pause leaves keep-warm running, and a reading from before the 5-hour reset counts as a full window', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  // 95% of the five hours used, resetting in 30 minutes: low now, a fresh window by the time the cache needs keeping.
  await measure($, w, 95, 30 * 60)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.command.run({ command: 'g-line', args: 'guard pause 2h' } as never)
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(1)
})
