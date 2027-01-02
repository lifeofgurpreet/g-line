// The mod-only features end to end, through the engine's own dispatch (part 3 of 8). The runner runs files side
// by side and stops any one of them at 600 s, so these are kept in parts of about equal length.
import { expect, test } from 'claude-code/testing'
import { NOW, USAGE_ARGS, world, start, turn, step, measure, outOfRereads, bigIdle, stages, holdWrites, hintBelow, line2Has, paneText } from './world'

test('0.20: a cold rebuild says on its receipt why keep-warm did not keep the cache, and the day counts it', { timeoutMs: 300_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { after: '45m', max: 1 } } }
  let lapsed = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    const usage = lapsed
      ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 120_000, model: 'claude-opus-5-5' }
      : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 110_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  } as never)
  on('model.fork', () => ({ value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 120_000, cache_creation_input_tokens: 0 } } }) as never)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word}`}</Text>
  })
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
    await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
      origin: { kind: 'engine' }, uuid: `line-${id}` } as never)
  }
  await start($)
  await measure($, w, 40)
  await turnOf('t1')
  // One re-read allowed: the second hour has none left, so the cache lapses.
  await w.clock.advance(150 * 60_000)
  lapsed = true
  await turnOf('t2')
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-t2',
    props: { word: 'Baked', durationMs: 4000 }, viewport: { columns: 200, rows: 40 } })
  expect(await line.find({ type: 'Text', text: /cache cold · rebuilt 12\dk · out of re-reads/ })).toBeDefined()
  await line.unmount()
  // In a narrow terminal the reason goes, and the cold cache stays.
  const narrow = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-t2',
    props: { word: 'Baked', durationMs: 4000 }, viewport: { columns: 60, rows: 40 } })
  expect(await narrow.find({ type: 'Text', text: /^cache cold( · rebuilt 12\dk)?$/ })).toBeDefined()
  await narrow.unmount()
  await w.clock.advance(1000)
  const day = Object.entries(kept).find(([key]) => key.startsWith('d:'))?.[1] as { coldWhy?: Record<string, number> } | undefined
  expect(day?.coldWhy).toEqual({ 'out of re-reads': 1 })
})

test('0.21: out of re-reads, keep-warm compacts the idle conversation once, while its cache is still warm', { timeoutMs: 300_000 }, async ($, on) => {
  expect((await outOfRereads($, on, { after: '45m', max: 1 })).length).toBe(1)
})

test('0.21: with compact: false keep-warm lets the cache lapse as before', { timeoutMs: 300_000 }, async ($, on) => {
  expect((await outOfRereads($, on, { after: '45m', max: 1, compact: false })).length).toBe(0)
})

test('with compact: false keep-warm stands aside where Claude Code compacts an idle conversation itself', { timeoutMs: 300_000 }, async ($, on) => {
  // A session on this account was seen compacting while idle an hour ago.
  expect(await bigIdle($, on, { 'idle-compacts:machine': (NOW - 3600) * 1000 }, undefined, { compact: false })).toBe(0)
})

test('0.21: keep-warm holds a big conversation where Claude Code compacts idle ones, and stands that compaction down', { timeoutMs: 300_000 }, async ($, on) => {
  const { w, run } = await stages($, on, true, { 'idle-compacts:machine': (NOW - 3600) * 1000 })
  await w.clock.advance(55 * 60_000)
  expect(run.forks).toBe(1)
  // Claude Code's idle compaction comes about 54 minutes in: keep-warm re-read at 45, so the hold
  // file the PreCompact command reads names a second still to come.
  expect(Number(holdWrites(w).at(-1)?.text) > NOW + 55 * 60).toBe(true)
})

test('0.19.3: a sighting on another account leaves this account\'s big conversations to keep-warm', { timeoutMs: 300_000 }, async ($, on) => {
  // One machine, many accounts: Claude Code turns idle compaction on per account.
  expect(await bigIdle($, on, { 'idle-compacts:other@example.com': (NOW - 3600) * 1000 }, 'me@example.com')).toBe(1)
})

test('0.19.3: a sighting on this account still counts when the account is read', { timeoutMs: 300_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compacts:me@example.com': (NOW - 3600) * 1000 }, 'me@example.com', { compact: false })).toBe(0)
})

test('the pane shows the branch once it is opened, the lines only with `git` on, and no git runs until then', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  let gits = 0
  w.run = argv => {
    if (argv[0] === 'git') gits += 1
    return undefined
  }
  const line = () => line2Has($, /secret-branch/)
  const branch = async () => {
    await $.command.run({ command: 'g-line', args: '' } as never)
    const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
      props: { bodyColumns: 60 } as never, viewport: { columns: 140, rows: 50 } })
    const found = (await pane.find({ type: 'Text', text: /secret-branch/ }))?.text
    await pane.unmount()
    return found
  }
  hintBelow(on)
  await start($)
  await turn($, w, 1)
  expect(await line()).toBe(false)
  expect(gits).toBe(0)
  // Opening the pane reads it once, and it stays off the lines.
  expect(await branch()).toContain('feat/secret-branch')
  expect(gits).toBe(1)
  expect(await line()).toBe(false)
  await $.command.run({ command: 'g-line', args: 'set git on' } as never)
  await w.clock.advance(60_000)
  expect(await line()).toBe(true)
  await $.command.run({ command: 'g-line', args: 'set git off' } as never)
  expect(await line()).toBe(false)
})

test('what background agents spend once their turn has ended is in today\'s total, and nothing is in it twice', { timeoutMs: 300_000 }, async ($, on) => {
  const w = world(on)
  on('agent.spawn', () => ({ agentId: 'a1', model: 'claude-opus-5-5' }) as never)
  await start($)
  const agent = { id: 'a1', description: 'Audit the README', type: 'Explore' }
  await $.agent.spawn({ tool_use_id: 'tu1', prompt: 'p', description: agent.description, subagentType: agent.type,
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: true, fork: false } as never)
  w.agents = [{ ...agent, status: 'running' }]
  await turn($, w, 1)
  // The turn is over, and the agent goes on: $0.50 that no receipt has.
  w.usage.cost += 0.5
  w.agents = [{ ...agent, status: 'completed' }]
  await w.clock.advance(15_000)
  expect((await paneText($)).join('\n')).toMatch(/today \$0\.88 at API prices · 1 turn · 1 session/)
  // A /compact between turns, say: the next turn finds it.
  w.usage.cost += 0.1
  await turn($, w, 2)
  expect((await paneText($)).join('\n')).toMatch(/today \$1\.36 at API prices · 2 turns · 1 session/)
})
