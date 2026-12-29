import { expect, test } from 'claude-code/testing'

import { joined, tailRoom } from '../hooks/inline'
import { deck, nextRoom, nextRows } from '../hooks/deck'
import type { Payload } from '../hooks/core'

// What a person sees first: a new session, before Claude has answered once. Claude Code has the
// windows' figures already, with no time on them, and nothing yet about the context or the cache.
const NOW = 1_760_000_000
const O = { now: NOW, utcOffsetMinutes: 0 }
const FRESH: Payload = {
  model: { display_name: 'Opus 5.6' }, effort: { level: 'high' },
  rate_limits: {
    five_hour: { used_percentage: 9, resets_at: NOW + 4 * 3600, source: 'engine' },
    seven_day: { used_percentage: 52, resets_at: NOW + 6 * 86400, source: 'engine' },
  },
}
const HINT = '(shift+tab to cycle)'
const at = (p: Payload, columns: number) => {
  const d = deck(p, O, { now: tailRoom(columns, HINT), next: nextRoom(columns), rows: nextRows(columns) })
  return { now: joined(d.now), rows: [d.next, ...d.more].map(joined) }
}

test('a new session shows its two windows and says nothing of an age it doesn\'t have', async () => {
  expect(at(FRESH, 100).now).toBe('5h 9% · wk 52%')
  for (let columns = 36; columns <= 200; columns++) {
    const { now, rows } = at(FRESH, columns)
    const all = [now, ...rows].join(' · ')
    expect(`${columns}: ${all}`).not.toMatch(/age|unknown|last/)
    expect(`${columns}: ${all}`).toMatch(/5h 9%.*wk 52%/)
  }
})

test('line 1 never cuts a figure: one it has no room for is whole on line 2', async () => {
  const hot: Payload = { ...FRESH, context_window: { used_percentage: 17 },
    rate_limits: { ...FRESH.rate_limits, seven_day: { used_percentage: 88, resets_at: NOW + 32 * 3600 } } }
  for (const p of [FRESH, hot]) {
    for (let columns = 36; columns <= 200; columns++) {
      const { now, rows } = at(p, columns)
      expect(`${columns}: ${now}`).not.toContain('…')
      expect(`${columns}: ${[now, ...rows].join(' · ')}`).toContain(p === hot ? 'wk 88%!' : 'wk 52%')
    }
  }
})
