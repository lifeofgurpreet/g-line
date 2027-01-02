import { expect, test } from 'claude-code/testing'

import { joined } from '../hooks/inline'
import { deck, nextRoom, nextRows } from '../hooks/deck'
import { alerts } from '../hooks/core'
import { STATUS_DESCRIPTION, statusJson } from '../hooks/glance'
import { clean, parseFeed, tickerText, xLead } from '../hooks/pulse'
import type { Payload } from '../hooks/core'

const NOW = 1_760_000_000
const P: Payload = {
  model: { display_name: 'Opus 5.5' }, effort: { level: 'high' },
  context_window: { used_percentage: 4, context_window_size: 1_000_000, total_input_tokens: 42_000 },
  rate_limits: { five_hour: { used_percentage: 1, resets_at: NOW + 3 * 3600 + 48 * 60 },
    seven_day: { used_percentage: 79, resets_at: NOW + 2 * 86400 } },
  prompt_cache: { warm: true, caching_observed: true, ttl: '1h', expires_at: NOW + 59 * 60 + 30, recache_tokens_if_cold: 120_000 },
}
const O = { now: NOW, utcOffsetMinutes: 0 }

test('the deck: gauges on line 1, the model with its effort, the cache and the timing on line 2', async () => {
  const d = deck(P, O, {})
  expect(joined(d.now)).toBe('ctx 4% · 5h 1% · wk 79%!')
  // Each window says how long and, on the person's clock, when.
  expect(joined(d.next)).toBe('Opus 5.5 high · cache warm ~59m (120k) · 5h resets in 3h 48m (12:41) · wk full in ~1d 8h, back Sat 08:53')
  expect(d.more).toEqual([])
  expect(d.next.find(part => part.key === 'cache')?.tone).toBe('ok')
  expect(d.next.find(part => part.key === 'seven_day_next')?.tone).toBe('warn')
})

test('what line 2 has no room for goes to the end of line 1, the most important first, and nothing of line 1 moves for it', async () => {
  const extras = [{ key: 'agents', priority: 68, forms: ['agents 3 running', 'agents 3', 'ag 3'] }, { key: 'git', priority: 40, forms: ['a-long-branch-name'] }]
  const at = (now: number, next: number) => { const d = deck(P, O, { now, next, rows: 1 }, extras); return [d.now, d.next].map(joined) }
  const own = 'ctx 4% · 5h 1% · wk 79%!'
  const [above, below = ''] = at(80, 200)
  expect(above).toBe(own)
  expect(below).toMatch(/ · agents 3 running · a-long-branch-name$/)
  const full = below.replace(/ · agents.*$/, '')
  // Line 2 holds neither: line 1 takes both, or the agents alone, or in fewer letters, or nothing.
  expect(at(80, full.length)).toEqual([`${own} · agents 3 running · a-long-branch-name`, full])
  expect(at(own.length + 19, full.length)[0]).toBe(`${own} · agents 3 running`)
  expect(at(own.length + 11, full.length)[0]).toBe(`${own} · agents 3`)
  expect(at(own.length, full.length)[0]).toBe(own)
  // One of line 1's own figures had to go down: nothing comes up.
  expect(at(20, full.length)[0]).not.toMatch(/agents|branch/)
})

test('narrow: line 2 takes another row before a needed figure loses a part; on one row only, the warning keeps its projection', async () => {
  const d = deck(P, O, { now: 30, next: nextRoom(80), rows: nextRows(80) }, [{ key: 'today', priority: 50, forms: ['today $4.63'] }])
  expect(joined(d.now)).toBe('ctx 4% · 5h 1% · wk 79%!')
  expect([d.next, ...d.more].map(joined)).toEqual([
    'Opus 5.5 high · cache warm ~59m (120k) · 5h resets in 3h 48m (12:41)',
    'wk full in ~1d 8h, back Sat 08:53 · today $4.63',
  ])
  const phone = deck(P, O, { next: 42, rows: nextRows(47) })
  expect([phone.next, ...phone.more].map(joined)).toEqual(['Opus 5.5 high · cache warm ~59m (120k)', '5h resets in 3h 48m (12:41)', 'wk full in ~1d 8h, back Sat 08:53'])
  // Held to one row, the least important needed figure goes last, after every form has narrowed.
  const tight = deck(P, O, { next: 42 })
  expect(joined(tight.next)).toBe('Opus high · cache ~59m · wk full ~1d 8h')
})

test('the cache goes amber in its last minutes and says what a cold one costs', async () => {
  const soon = deck({ ...P, prompt_cache: { ...P.prompt_cache, expires_at: NOW + 4 * 60 } }, O, {})
  expect(soon.next.find(part => part.key === 'cache')).toEqual({ key: 'cache', text: 'cache warm ~4m (120k)', tone: 'warn' })
  const cold = deck({ ...P, prompt_cache: { ...P.prompt_cache, warm: false, expires_at: NOW - 10 } }, O, {})
  expect(cold.next.find(part => part.key === 'cache')?.text).toBe('cache cold, next turn rebuilds 120k')
})

test('after a compaction the cache says what the next turn writes, not a rebuild of the old conversation', async () => {
  const compacted = { ...P, prompt_cache: { ...P.prompt_cache, warm: false, compacted: true, recache_tokens_if_cold: 31_000 } }
  expect(deck(compacted, O, {}).next.find(part => part.key === 'cache')).toEqual({ key: 'cache', text: 'compacted, next turn caches 31k' })
  expect(alerts(compacted, O).filter(a => a.id.startsWith('cache'))).toEqual([])
  expect(JSON.parse(statusJson({ p: compacted, now: NOW, section: 'cache' })).cache)
    .toEqual(expect.objectContaining({ state: 'compacted', rebuild_tokens_if_cold: 31_000 }))
})

test('the cold-cache heads-up says Claude Code compacts first when idle compaction covers it', async () => {
  const soon = { ...P, prompt_cache: { ...P.prompt_cache, expires_at: NOW + 4 * 60 } }
  expect(alerts(soon, O)[0]?.text).toBe('Prompt cache (120k) goes cold in 4m. Reply before then, or the next turn rebuilds it.')
  const idle = { ...soon, prompt_cache: { ...soon.prompt_cache, idle_compacts: true } }
  expect(alerts(idle, O)[0]?.text).toBe('Prompt cache (120k) goes cold in 4m. Reply before then, or Claude Code compacts the conversation.')
  // Claude Code's toast holds three lines of about 37 columns, and cuts what's past them.
  for (const text of [alerts(soon, O)[0]?.text ?? '', alerts(idle, O)[0]?.text ?? '']) {
    const rows = text.split(' ').reduce<string[]>((out, word) => {
      const last = out[out.length - 1]
      if (last !== undefined && last.length + 1 + word.length <= 37) out[out.length - 1] = last + ' ' + word
      else out.push(word)
      return out
    }, [])
    expect(rows.length).toBeLessThanOrEqual(3)
  }
})

test('the status tool: a JSON snapshot with scope and basis; unknown stays null, never advice', async () => {
  const body = JSON.parse(statusJson({ p: P, now: NOW, lastRequestAt: NOW - 30, compactAt: 967_000, compactOn: true }))
  expect(body.schema).toBe(2)
  // No one time for figures that weren't read together: each window carries its own.
  expect(body.observed_at).toBeUndefined()
  expect(body.cache.last_request_at).toMatch(/^2025-/)
  expect(body.context).toEqual({ scope: 'main_session', used_tokens: 42_000, window_tokens: 1_000_000, used_percent: 4,
    auto_compact: { enabled: true, threshold_tokens: 967_000, headroom_tokens: 925_000, basis: 'engine_local_estimate' } })
  expect(body.limits.scope).toBe('account')
  expect(body.limits.seven_day.used_percent).toBe(79)
  expect(body.limits.seven_day.projected_limit_at).toMatch(/^2025-/)
  expect(body.limits.five_hour.projected_limit_at).toBeNull()
  expect(body.cache.state).toBe('estimated_warm')
  expect(JSON.parse(statusJson({ p: {}, now: NOW })).context.used_tokens).toBeNull()
  expect(JSON.parse(statusJson({ p: P, now: NOW, disabled: true })).state).toBe('disabled')
  expect(STATUS_DESCRIPTION).toMatch(/Do not poll, send keep-alive prompts, reduce requested work/)
})

test('Pulse text is cleaned before it can reach the terminal, and links must be https', async () => {
  expect(clean('hi \u001b[31mred\u001b[0m \u001b]8;;https://evil\u0007x\u001b]8;;\u0007 \u202ebidi', 80)).toBe('hi red x bidi')
  expect(clean('a'.repeat(50), 10)).toBe('aaaaaaaaa…')
  const feed = parseFeed(JSON.stringify({ schema: 1, items: [
    { title: 'Good', url: 'https://example.com/a', source: 'Simon Willison' },
    { title: 'Bad scheme', url: 'http://example.com/b', source: 'x' },
    { title: 'Creds', url: 'https://u:p@example.com/', source: 'x' },
    { title: '', url: 'https://example.com/c', source: 'x' },
  ] }), 0)
  expect(feed?.items.map(item => item.title)).toEqual(['Good'])
  expect(parseFeed('not json', 0)).toBeUndefined()
  expect(parseFeed(JSON.stringify({ schema: 2, items: [] }), 0)).toBeUndefined()
  expect(tickerText(feed?.items[0], 14_000, 80)).toBe('')
  expect(tickerText(feed?.items[0], 16_000, 80)).toBe('Good (Simon Willison)')
  expect(tickerText(feed?.items[0], 16_000, 10)).toBe('')
})

test('An X post leads with its author and its age', async () => {
  const at = Date.parse('2026-10-10T12:00:00Z')
  const feed = parseFeed(JSON.stringify({ schema: 1, items: [
    { title: 'Claude Dashboards are in beta today', url: 'https://x.com/claudeai/status/1', source: '𝕏 @claudeai', published_at: '2026-10-10T12:00:00Z' },
  ] }), 0)
  const post = feed!.items[0]!
  expect(xLead(post, at + 40 * 60_000)).toBe('𝕏 @claudeai · 40m')
  expect(xLead(post, at + 3_600_000)).toBe('𝕏 @claudeai · 1h')
  expect(xLead(post, at + 3 * 86_400_000)).toBe('𝕏 @claudeai · 3d')
  expect(xLead(post)).toBe('𝕏 @claudeai')
  expect(xLead({ title: 'Good', url: 'https://example.com/a', source: 'Simon Willison' }, at)).toBe('')
  expect(tickerText(post, 16_000, 80, at + 3_600_000)).toBe('𝕏 @claudeai · 1h: Claude Dashboards are in beta today')
  expect(tickerText(post, 16_000, 80, at + 3 * 86_400_000)).toBe('𝕏 @claudeai · 3d: Claude Dashboards are in beta today')
  expect(tickerText(post, 16_000, 30, at)).toBe('Claude Dashboards are in beta…')
})

test('an effort the guard lowered shows both, what was set and what ran, in amber', async () => {
  const d = deck({ ...P, effort: { level: 'medium', set: 'xhigh' } }, O, {})
  const model = d.next.find(part => part.key === 'model')
  expect(model?.text).toBe('Opus 5.5 xhigh→medium by guard')
  expect(model?.tone).toBe('warn')
  expect(deck({ ...P, effort: { level: 'high', set: 'high' } }, O, {}).next.find(part => part.key === 'model')?.text).toBe('Opus 5.5 high')
})

test('Fable 5.2 reads as itself on line 2, and as Fable with its effort where the line is narrow', async () => {
  const fable = { ...P, model: { id: 'claude-fable-5-2', display_name: 'Fable 5.2' }, effort: { level: 'xhigh' } }
  expect(deck(fable, O, {}).next.find(part => part.key === 'model')?.text).toBe('Fable 5.2 xhigh')
  expect(deck(fable, O, { next: 30 }).next.find(part => part.key === 'model')?.text).toBe('Fable xhigh')
})

test('a cold cache keeps its size while there is room, in its shortest form too', async () => {
  const cold = { ...P, prompt_cache: { warm: false, caching_observed: true, ttl: '1h' as const, expires_at: NOW - 60, recache_tokens_if_cold: 57_000 } }
  expect(deck(cold, O, {}).next.find(part => part.key === 'cache')?.text).toBe('cache cold, next turn rebuilds 57k')
  const tight = deck(cold, O, { next: nextRoom(70), rows: nextRows(70) }, [{ key: 'others', priority: 40, forms: ['10 others'] }, { key: 'branch', priority: 30, forms: ['main*'] }])
  expect(tight.next.find(part => part.key === 'cache')?.text).toBe('cache cold, next turn rebuilds 57k')
  // What isn't needed goes first: the branch, not a figure.
  expect([tight.next, ...tight.more].flat().map(part => part.key)).toEqual(['model', 'cache', 'others', 'five_hour_next', 'seven_day_next'])
})

const AT = (age: number, source: 'engine' | 'shared' | 'command' = 'engine') => ({ observed_at: NOW - age, source })

test('0.33: full, old and future readings keep their provenance instead of looking current', () => {
  const old: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 100, resets_at: NOW + 3600, ...AT(52 * 60, 'command') } } }
  expect(joined(deck(old, O, {}).now)).toContain('5h last 100% · command 52m old')
  expect(joined(deck(old, O, {}).next)).not.toContain('back in')
  const untimed: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 34, resets_at: NOW + 3600, source: 'engine' } } }
  // Claude Code's own figure before the first response has no time yet: the line says the figure, and nothing of its age.
  expect(joined(deck(untimed, O, {}).now)).toBe('ctx 4% · 5h 34%')
  const future: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 34, resets_at: NOW + 3600, ...AT(-60, 'command') } } }
  expect(joined(deck(future, O, {}).now)).toContain('age unknown')
})

test('an old reading says how old wherever it shows, and never shrinks into a current-looking one', async () => {
  const old: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 34, resets_at: NOW + 3600, ...AT(52 * 60, 'command') },
    seven_day: { used_percentage: 20, resets_at: NOW + 86400, ...AT(60) } } }
  const d = deck(old, O, {})
  expect(joined(d.now)).toBe('ctx 4% · 5h last 34% · command 52m old · wk 20%')
  for (const room of [60, 40, 30, 24]) {
    const text = joined(deck(old, O, { now: room, next: 80, rows: 3 }).now) + ' ' + deck(old, O, { now: room, next: 80, rows: 3 }).next.map(x => x.text).join(' ')
    if (text.includes('34%')) expect(text).toMatch(/34%( · command)? 52m old/)
  }
  // Beside its timing on line 2 the age is set off, so it doesn't read as what resets.
  const narrow = deck(old, O, { now: 3, next: 80, rows: 3 })
  expect([narrow.next, ...narrow.more].map(joined).join(' | ')).toContain('5h last 34% · command 52m old, resets in 1h')
  // An old reading gives no pace: a projection from it would read as a slower burn than the real one.
  const hot: Payload = { ...P, rate_limits: { seven_day: { used_percentage: 79, resets_at: NOW + 2 * 86400, ...AT(40 * 60) } } }
  expect(joined(deck(hot, O, {}).next)).toContain('wk resets in 2d (')
  expect(alerts(hot, O).some(a => a.id.startsWith('seven_day'))).toBe(false)
  // A current reading from the command reads as any other.
  const fresh: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 34, resets_at: NOW + 3600, ...AT(5 * 60, 'command') } } }
  expect(joined(deck(fresh, O, {}).now)).toBe('ctx 4% · 5h 34%')
})

test('a window that reset since its reading awaits a new one; a reading with no time says so', async () => {
  const reset: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 97, resets_at: NOW - 60, ...AT(3 * 3600) } } }
  expect(joined(deck(reset, O, {}).now)).toBe('ctx 4% · 5h reset, awaiting a reading')
  expect(joined(deck(reset, O, { now: 22 }).now)).toBe('ctx 4% · 5h reset')
  const untimed: Payload = { ...P, rate_limits: { five_hour: { used_percentage: 34, resets_at: NOW + 3600, source: 'command' } } }
  expect(joined(deck(untimed, O, {}).now)).toBe('ctx 4% · 5h last 34% · command age unknown')
  const body = JSON.parse(statusJson({ p: reset, now: NOW, section: 'limits' }))
  expect(body.limits.five_hour).toEqual(expect.objectContaining({ standing: 'reset', used_percent: null, last_reading: 97, source: 'engine' }))
  const stale = JSON.parse(statusJson({ p: { rate_limits: { seven_day: { used_percentage: 20, resets_at: NOW + 86400, ...AT(3600, 'shared') } } }, now: NOW, section: 'limits' }))
  expect(stale.limits.seven_day).toEqual(expect.objectContaining({ standing: 'old', used_percent: null, last_reading: 20, source: 'shared', age_seconds: 3600 }))
})
