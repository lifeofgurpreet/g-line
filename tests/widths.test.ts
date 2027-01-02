import { expect, test } from 'claude-code/testing'

import { accountSegment, joined, steadyRoom, tailRoom } from '../hooks/inline'
import { deck, nextRoom, nextRows } from '../hooks/deck'
import { bankedSegment } from '../hooks/roster'
import { fit, fitRows, keepOf, truncate, width } from '../hooks/core'
import type { Payload, Segment } from '../hooks/core'

// Every width a person reads g-line at: a phone held upright through mosh (36, 44),
// a herdr pane or a zoomed-in terminal (56 to 90), a desktop terminal (120 to 220).
const WIDTHS = [36, 44, 56, 72, 90, 120, 160, 220]

// Wed 11 Nov 2026 02:00 UTC: 13:00 for a person at UTC+11 reading a box in Europe.
const NOW = Date.UTC(2026, 10, 11, 2, 0) / 1000
const H = 3600
const MINE = { now: NOW, utcOffsetMinutes: 660, zone: 'UTC+11' }

const calm: Payload = {
  model: { display_name: 'Opus 5.5' }, effort: { level: 'xhigh' },
  context_window: { used_percentage: 17, context_window_size: 1_000_000, total_input_tokens: 170_000 },
  rate_limits: {
    // A reset 8h 45m away: the figure once read as "45 minutes".
    five_hour: { used_percentage: 3, resets_at: NOW + 8 * H + 45 * 60 },
    seven_day: { used_percentage: 30, resets_at: NOW + 2 * 24 * H + 9 * H },
  },
  prompt_cache: { warm: true, caching_observed: true, ttl: '1h', expires_at: NOW + 59 * 60 + 20, recache_tokens_if_cold: 191_000 },
}
const hotWeek: Payload = {
  ...calm,
  rate_limits: { five_hour: { used_percentage: 0, resets_at: NOW + 3 * H + 56 * 60 }, seven_day: { used_percentage: 88, resets_at: NOW + 32 * H } },
}
const extras = (): Segment[] => [
  { key: 'agents', priority: 68, forms: ['agents 4 (2 Explore)', 'agents 4', 'ag 4'] },
  { key: 'others', priority: 30, forms: ['3 others'] },
  { key: 'git', priority: 60, forms: ['main*'] },
  accountSegment('me@example.com')!,
]
const HINT = '(shift+tab to cycle)'

function lines(p: Payload, columns: number, o: typeof MINE | { now: number; utcOffsetMinutes: number } = MINE) {
  const d = deck(p, o, { now: tailRoom(columns, HINT), next: nextRoom(columns), rows: nextRows(columns) }, extras())
  return { now: joined(d.now), rows: [d.next, ...d.more].map(joined), d }
}

test('at every width, every row fits, and line 2 takes no more rows than the width allows', async () => {
  for (const p of [calm, hotWeek]) {
    for (const columns of WIDTHS) {
      const { now, rows } = lines(p, columns)
      expect(width(now)).toBeLessThanOrEqual(Math.max(0, tailRoom(columns, HINT) ?? 0))
      expect(rows.length).toBeLessThanOrEqual(nextRows(columns))
      for (const row of rows) expect(width(row)).toBeLessThanOrEqual(nextRoom(columns) ?? 0)
    }
  }
})

test('a turn starting moves no figure from one line to the other, at any width', async () => {
  for (const p of [calm, hotWeek]) {
    for (let columns = 36; columns <= 220; columns++) {
      const at = (hint: string, working: boolean) => {
        const d = deck(p, MINE, { now: steadyRoom(columns, hint, working, HINT), next: nextRoom(columns), rows: nextRows(columns) }, extras())
        return [d.now, d.next, ...d.more].map(joined)
      }
      expect([columns, ...at('esc to interrupt', true)]).toEqual([columns, ...at(HINT, false)])
      // A longer hint still gets its own room: nothing runs over the edge.
      const long = 'esc to interrupt · ctrl+t to hide tasks'
      expect(steadyRoom(columns, long, true, HINT)).toBe(tailRoom(columns, long))
    }
  }
  expect(steadyRoom(undefined, HINT, true, HINT)).toBeUndefined()
  expect(steadyRoom(80, 'esc to interrupt', true)).toBe(tailRoom(80, 'esc to interrupt'))
})

test('at every width the figures the person needs stay: model, cache, account, context, 5h and week with how long and when', async () => {
  for (const columns of WIDTHS) {
    const { now, rows } = lines(calm, columns)
    const all = [now, ...rows].join(' · ')
    for (const figure of ['Opus', 'xhigh', 'cache', '~59m', 'me@example.com', 'ctx 17%', '5h 3%', 'wk 30%', '8h 45m', '2d 9h']) {
      expect(`${columns}: ${all}`).toContain(figure)
    }
    // On his clock: the 5-hour window at 21:45, the week on Friday at 22:00.
    expect(`${columns}: ${all}`).toMatch(/\(21:45( UTC\+11)?\)/)
    expect(`${columns}: ${all}`).toMatch(/\(Fri 22:00( UTC\+11)?\)/)
  }
})

test('an hours part is never dropped: "8h 45m" never reads as "45m", at any width', async () => {
  for (const p of [calm, hotWeek]) {
    for (const columns of WIDTHS) {
      const all = [lines(p, columns).now, ...lines(p, columns).rows].join(' · ')
      // One spelling: no span run together (`8h45m`), and nothing cut short with `…`.
      expect(`${columns}: ${all}`).not.toMatch(/\d+h\d+m|\d+d\d+h|…/)
      // The minutes of a span over an hour always follow its hours.
      expect(`${columns}: ${all}`).not.toMatch(/(?<!8h )\b45m\b/)
    }
  }
})

test('a week on pace to run out says when it fills and, from 40 columns, when it is back', async () => {
  for (const columns of WIDTHS) {
    const all = [lines(hotWeek, columns).now, ...lines(hotWeek, columns).rows].join(' · ')
    expect(`${columns}: ${all}`).toMatch(/wk 88%!/)
    expect(`${columns}: ${all}`).toMatch(/full (in )?~\d+h/)
    if (columns >= 40) expect(`${columns}: ${all}`).toMatch(/back Thu 21:00/)
    expect(`${columns}: ${all}`).toMatch(/3h 56m \(16:56( UTC\+11)?\)/)
  }
})

test('whose clock: said once, where there is room, when the person\'s zone isn\'t the machine\'s; never where it is', async () => {
  for (const columns of WIDTHS) {
    const all = [lines(calm, columns).now, ...lines(calm, columns).rows].join(' · ')
    expect((all.match(/UTC\+11/g) ?? []).length).toBeLessThanOrEqual(1)
    // It never costs a row: it shows where the rows the figures need have room for it.
    if ([44, 56, 90, 160, 220].includes(columns)) expect(`${columns}: ${all}`).toContain('(21:45 UTC+11)')
    const local = [lines(calm, columns, { now: NOW, utcOffsetMinutes: 660 }).now, ...lines(calm, columns, { now: NOW, utcOffsetMinutes: 660 }).rows].join(' · ')
    expect(local).not.toContain('UTC')
  }
})

test('what isn\'t needed goes first: the branch, the others and the agents before a figure loses a part', async () => {
  for (const columns of WIDTHS) {
    const { d } = lines(calm, columns)
    const keys = [d.next, ...d.more].flat().map(part => part.key)
    const shown = [d.next, ...d.more].flat()
    // A low-value segment shows only where every needed figure kept its clock.
    if (keys.some(key => ['agents', 'others', 'git'].includes(key))) {
      expect(shown.filter(part => /^(5h|wk)/.test(part.text)).every(part => /\((Fri )?\d\d:\d\d( UTC\+11)?\)/.test(part.text))).toBe(true)
    }
  }
  // The widest screen shows everything.
  expect(lines(calm, 220).rows).toEqual([
    'Opus 5.5 xhigh · cache warm ~59m (191k) · 5h resets in 8h 45m (21:45 UTC+11) · wk resets in 2d 9h (Fri 22:00) · me@example.com · agents 4 (2 Explore) · 3 others · main*',
  ])
})

test('the matrix, as the person sees it on a phone, a herdr pane and a desktop', async () => {
  expect(lines(calm, 44)).toEqual(expect.objectContaining({ now: '', rows: [
    'Opus 5.5 xhigh · ctx 17% · ag 4 · main*',
    'cache warm ~59m (191k) · me@example.com',
    '5h 3% resets in 8h 45m (21:45 UTC+11)',
    'wk 30% resets in 2d 9h (Fri 22:00)',
  ] }))
  expect(lines(calm, 90)).toEqual(expect.objectContaining({ now: 'ctx 17% · 5h 3% · wk 30%', rows: [
    'Opus 5.5 xhigh · cache warm ~59m (191k) · 5h resets in 8h 45m (21:45 UTC+11) · main*',
    'wk resets in 2d 9h (Fri 22:00) · me@example.com · agents 4 · 3 others',
  ] }))
  // One row holds every figure the person needs; the rest is at the end of line 1, where it used to be left out.
  expect(lines(calm, 120)).toEqual(expect.objectContaining({ now: 'ctx 17% · 5h 3% · wk 30% · agents 4 (2 Explore) · main* · 3 others', rows: [
    'Opus 5.5 xhigh · cache ~59m (191k) · 5h resets in 8h 45m (21:45) · wk resets in 2d 9h (Fri 22:00) · me@example.com',
  ] }))
})

test('banked resets show where there is room and never cost a window its timing or clock time', async () => {
  const banked = bankedSegment({ count: 3, expiresAt: NOW + 16 * 24 * H + 3 * H }, NOW)!
  const soon = bankedSegment({ count: 1, expiresAt: NOW + 2 * 24 * H }, NOW)!
  for (const extra of [banked, soon]) {
    for (const columns of WIDTHS) {
      const d = deck(calm, MINE, { now: tailRoom(columns, HINT), next: nextRoom(columns), rows: nextRows(columns) }, [...extras(), extra])
      const rows = [d.next, ...d.more].map(joined)
      const all = [joined(d.now), ...rows].join(' · ')
      expect(rows.length).toBeLessThanOrEqual(nextRows(columns))
      for (const row of rows) expect(width(row)).toBeLessThanOrEqual(nextRoom(columns) ?? 0)
      // Whatever the line showed without it, it still shows with it.
      const without = lines(calm, columns)
      const before = [without.now, ...without.rows].join(' · ')
      for (const figure of ['Opus', 'cache', 'me@example.com', 'ctx 17%', '5h 3%', 'wk 30%', '8h 45m', '2d 9h', '21:45', 'Fri 22:00']) {
        if (before.includes(figure)) expect(`${columns}: ${all}`).toContain(figure)
      }
    }
  }
  // A full desktop line has room for the count; with fewer extras, for the expiry too.
  const full = deck(calm, MINE, { now: tailRoom(220, HINT), next: nextRoom(220), rows: nextRows(220) }, [...extras(), banked])
  expect(joined(full.next)).toContain('3 resets banked')
  const wide = deck(calm, MINE, { now: tailRoom(220, HINT), next: nextRoom(220), rows: nextRows(220) }, [banked])
  expect(joined(wide.next)).toContain('3 resets banked · next expires in 16d 3h')
})

// ---------------------------------------------------------------- columns, not code points

// The terminal's measure, written apart from g-line's: a grapheme cluster is two columns when it is an emoji
// picture, a flag or an East Asian wide character, none when it is only marks, else one.
const ORACLE = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const WIDE_CHAR = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[ᄀ-ᅟ⺀-〾ぁ-꓏가-힣＀-｠\u{20000}-\u{3fffd}]/u
const columnsOf = (text: string) => {
  let n = 0
  for (const { segment: g } of ORACLE.segment(text)) {
    const first = [...g][0] ?? ''
    // `⚠` and the symbols g-line prints are text-presentation characters: one column unless an emoji selector follows.
    const picture = /\p{Emoji_Presentation}/u.test(g) || (g.includes('️') && (/\p{Extended_Pictographic}/u.test(first) || g.includes('⃣'))) || /\p{Regional_Indicator}/u.test(g) || /[ᄀ-ᅟ⺀-〾ぁ-꓏가-힣＀-｠\u{20000}-\u{3fffd}]/u.test(g)
    n += picture ? 2 : /^[\p{Mn}\p{Me}\p{Cf}]+$/u.test(g) ? 0 : 1
  }
  return n
}
const boundaries = (text: string) => new Set([0, ...[...ORACLE.segment(text)].map(s => s.index + s.segment.length)])

let seed = 20261129
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const choose = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)] as T
const PIECES = ['cache warm', '~57m', '5h 34%', '(02:10)', '⚠ 3', '中文账号', '日本語', '👍🏽', '🇲🇾', '🇯🇵', 'éclair', 'ñ', '👨‍👩‍👧', '❤️', '1️⃣', '🚀', 'ạ̈', 'main*', 'pat@example.com', '한국어', '✦ ◆ ▰▱ ⇧⇥']
const phrase = () => Array.from({ length: 1 + Math.floor(rand() * 4) }, () => choose(PIECES)).join(choose([' ', '', ' · ']))
const TONES = [undefined, 'ok', 'warn', 'bad', 'dim', 'accent'] as const

test('width counts terminal columns: wide and emoji graphemes two, marks none, g-line\'s own symbols and ASCII as before', () => {
  expect(width('abc')).toBe(3)
  expect(width('⚠ 3 · ✦ ◆ ▰▱ ▸ ⇧⇥ − → …')).toBe([...'⚠ 3 · ✦ ◆ ▰▱ ▸ ⇧⇥ − → …'].length)
  expect(width('⚠')).toBe(1)
  expect(width('中文')).toBe(4)
  expect(width('é')).toBe(1)
  expect(width('👍🏽')).toBe(2)
  expect(width('🇲🇾')).toBe(2)
  expect(width('👨‍👩‍👧')).toBe(2)
  expect(width('\u{f06a9} model')).toBe(7)
  expect(truncate('中文账号', 4)).toBe('中…')
  expect(truncate('ab́cd', 3)).toBe('ab́…')
  expect(truncate('🇲🇾🇯🇵🇲🇾', 5)).toBe('🇲🇾🇯🇵…')
  expect(truncate('👍🏽👍🏽', 2)).toBe('…')
})

test('property: width agrees with the terminal\'s measure and truncate never exceeds its room or cuts inside a grapheme', { timeoutMs: 30_000 }, () => {
  for (let n = 0; n < 3000; n++) {
    const text = phrase() + choose(['', ' ', ' ']) + phrase()
    expect(width(text)).toBe(columnsOf(text))
    const room = 1 + Math.floor(rand() * 40)
    const cut = truncate(text, room)
    expect(columnsOf(cut)).toBeLessThanOrEqual(room)
    if (cut !== text) {
      expect(cut.endsWith('…')).toBe(true)
      const kept = cut.slice(0, -1)
      expect(text.startsWith(kept)).toBe(true)
      expect(boundaries(text).has(kept.length)).toBe(true)
    }
  }
})

test('property: with CJK, emoji, flags, marks and ZWJ in the figures, no row is wider than its room by the terminal\'s measure, no cut splits a grapheme, no needed figure goes', { timeoutMs: 30_000 }, () => {
  for (let n = 0; n < 1500; n++) {
    const items: Segment[] = Array.from({ length: 2 + Math.floor(rand() * 6) }, (_, i) => {
      const forms = Array.from({ length: 1 + Math.floor(rand() * 3) }, phrase).sort((a, b) => columnsOf(b) - columnsOf(a))
      const seg: Segment = { key: `k${i}`, priority: Math.floor(rand() * 100), forms, tone: choose(TONES) }
      // A needed figure whose narrowest form is short enough to fit any room tried.
      if (rand() < 0.3) { seg.forms = [...forms, 'ok']; seg.keep = seg.forms.length - 1 }
      return seg
    })
    const room = 20 + Math.floor(rand() * 221)
    const rows = fitRows(items, room, 3)
    const placed = new Set(rows.flat().map(p => p.key))
    for (const row of rows) {
      expect(columnsOf(row.map(p => p.text).join(' · '))).toBeLessThanOrEqual(room)
      for (const part of row) {
        const item = items.find(i => i.key === part.key)!
        if (!part.text.endsWith('…')) continue
        const kept = part.text.slice(0, -1)
        // The form this text was cut from: the one `truncate` turns into it.
        const source = item.forms.find(f => truncate(f, room) === part.text)
        expect(source).toBeDefined()
        if (source) expect(boundaries(source).has(kept.length)).toBe(true)
      }
    }
    const one = fit(items, room)
    expect(columnsOf(one.map(p => p.text).join(' · '))).toBeLessThanOrEqual(room)
    // A needed figure survives where every needed figure fits a row at its narrowest form (a segment wider than the
    // room itself is the one case `fitRows` gives up the others for: reported, not asserted here).
    const needed = items.filter(i => keepOf(i) !== undefined)
    if (needed.every(i => width(i.forms[keepOf(i) ?? 0] ?? '') <= room) && needed.length <= 3) {
      for (const item of needed) expect(placed.has(item.key)).toBe(true)
    }
  }
})
