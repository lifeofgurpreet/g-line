import { expect, test } from 'bun:test'
import { width } from '../../hooks/core'
import { DRAWS, bill, billRows } from '../src/draws'
import { COMPACTS_AT, Session, dollars } from '../src/session'
import type { Beat, Line } from '../src/session'
import { rowsHtml } from '../src/term'

const NOW = Date.parse('2026-12-29T14:20:00Z') / 1000
const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
const make = () => new Session(NOW, () => 0)
const text = (line: Line) => line.map(s => s.t).join('')
const play = (s: Session, script: Generator<Beat>, each?: () => void) => {
  for (const beat of script) { s.pass(beat.secs ?? 0); beat.run?.(); each?.() }
}
const shown = (s: Session, columns = 100) => s.screen(columns, 26, time).lines.map(text).join('\n')

test('an ordinary turn closes with its cost and its cache share', () => {
  const s = make()
  play(s, s.turn())
  expect(shown(s)).toMatch(/✻ Baked for \d+s · done 2:20 PM · API \$0\.\d\d · cache read 9\d%/)
})

test('lunch raises the heads-up, goes cold, and the next receipt says what it rebuilt', () => {
  const s = make()
  play(s, s.turn())
  let heads = ''
  play(s, s.lunch(), () => { heads ||= s.toast ?? '' })
  expect(heads).toMatch(/^Prompt cache \(15\dk\) goes cold in (4|5)m\. Reply before then, or the next turn rebuilds it\.$/)
  expect(shown(s)).toMatch(/cache cold(, next turn rebuilds)? 15\dk/)
  play(s, s.turn())
  const receipt = /cache cold · rebuilt 15\dk · keep-warm not set · API \$1\.\d\d · \dx recent/
  expect(shown(s, 120)).toMatch(receipt)
  // The paper has the whole receipt at any width, and a phone's screen has the price, whatever the hour.
  expect(s.told.line).toMatch(receipt)
  const late = s.screen(80, 26, () => '12:44 PM').lines.map(text).join('\n')
  expect(late).toMatch(/cache cold · rebuilt 15\dk · API \$1\.\d\d/)
  // The narrowest screen the page has still says what a cold cache cost, when there is room for anything.
  expect(s.screen(50, 26, () => '2:44 PM').lines.map(text).join('\n')).toMatch(/API \$1\.\d\d/)
})

test('the buttons end in any order, so a press never leaves the page running', () => {
  const acts = ['turn', 'lunch', 'fails', 'reads'] as const
  const stuck: string[] = []
  for (const a of acts) for (const b of acts) for (const c of acts) {
    const s = make()
    let beats = 0
    for (const act of [a, b, c]) for (const beat of s[act]()) {
      s.pass(beat.secs ?? 0)
      beat.run?.()
      if (++beats > 1000) { stuck.push([a, b, c].join(', ')); break }
    }
  }
  expect(stuck).toEqual([])
})

test('lunch with a cold cache says it is still cold', () => {
  const s = make()
  play(s, s.lunch())
  const left = s.now
  play(s, s.lunch())
  expect(s.now - left).toBe(3600)
  expect(s.told.say).toMatch(/^Another hour away\. A cold cache stays cold/)
  expect(s.toast).toBeUndefined()
  expect(s.cold).toBe(true)
})

test('a reply before the cache lapses keeps the turn cheap', () => {
  const s = make()
  play(s, s.turn())
  for (const beat of s.lunch()) { s.pass(beat.secs ?? 0); beat.run?.(); if (s.told.sum === 'reply') break }
  play(s, s.turn())
  expect(shown(s)).not.toContain('cache cold')
  expect(s.told.say).toMatch(/^You replied in time\. After the hour, the same turn would have cost \$1\.\d\d,/)
})

test('the lines of the bill add up to its total', () => {
  const at = { now: NOW, zone: () => 0, time }
  for (const minutes of [12, 70]) for (let k = 20; k <= 200; k++) {
    // Last comes what the same turn would have cost the other way.
    const [, total, ...lines] = [...billRows(bill(minutes, k * 1000, at)).matchAll(/\$(\d+)\.(\d\d)/g)].map(m => Number(m[1]) * 100 + Number(m[2])).reverse()
    expect(lines.reduce((sum, cents) => sum + cents, 0)).toBe(total!)
  }
})

test('failed edits show on the spinner, in a toast and on the receipt', () => {
  const s = make()
  const seen = new Set<string>()
  play(s, s.fails(), () => { seen.add(shown(s)); if (s.toast) seen.add(s.toast) })
  const all = [...seen].join('\n')
  expect(all).toContain('⚠ 3× Edit failures on table.ts')
  expect(all).toContain('⚠ 3× Edit failures in a row on table.ts · worth a look')
  expect(shown(s)).toContain('3 failed Edit calls')
})

test('reading logs counts down to a compaction, then the receipt keeps before and after', () => {
  const s = make()
  play(s, s.reads())
  expect(shown(s)).toMatch(/\+90k context/)
  play(s, s.reads())
  expect(shown(s)).toMatch(/compacts in ~\d turns|compacts soon/)
  while (s.ctx < COMPACTS_AT * 0.97) play(s, s.reads())
  play(s, s.turn())
  expect(shown(s)).toMatch(/compacted 4\d\dk → 31k/)
})

test('nothing is ever wider than the screen, at any width a visitor can drag to', () => {
  for (const columns of [44, 52, 60, 72, 80, 100, 120]) {
    const s = make()
    // Most rows stay from one beat to the next, so each distinct row is measured once.
    const rows = new Set<string>()
    const collect = () => {
      const { lines, toast } = s.screen(columns, 26, time)
      expect(lines.length).toBe(26)
      for (const line of [...lines, ...(toast ?? [])]) rows.add(text(line))
    }
    for (const script of ['turn', 'fails', 'reads', 'reads', 'reads', 'lunch', 'turn'] as const) play(s, s[script](), collect)
    expect(rows.size).toBeGreaterThan(50)
    expect([...rows].filter(row => width(row) > columns)).toEqual([])
  }
}, 30_000)

test('the week is always on pace to run out before its reset, on any day', () => {
  for (let day = 0; day < 14; day++) {
    for (const hour of [0, 7, 15, 17, 23]) {
      const s = new Session(NOW + day * 86400 + hour * 3600, () => 480)
      expect(s.screen(100, 26, time).lines.map(text).join('\n')).toMatch(/wk \d+%!.*\n.*wk full in ~.*back \w{3} 16:00/)
    }
  }
})

test('the held prompt says what is left, when it lifts and the way past', () => {
  const rows = DRAWS.held!(56, { now: NOW, zone: () => 0, time }).map(text)
  expect(rows.join(' ').replace(/ +/g, ' ')).toBe('g-line held this: 4% of the 5-hour window left, at or under your 5% stop. Lifts at 15:20, in 1h. Enter again sends it anyway.')
  for (const row of rows) expect(width(row)).toBeLessThanOrEqual(56)
})

test('prices: forty times more to write a token than to read it', () => {
  expect(dollars({ read: 1e6, write: 0, output: 0 })).toBeCloseTo(0.2)
  expect(dollars({ read: 0, write: 1e6, output: 0 })).toBeCloseTo(8)
})

test('while you are away the usage readings age, as they do in a real session', () => {
  const s = make()
  s.pass(20 * 60)
  expect(shown(s, 120)).not.toContain(' old')
  s.pass(35 * 60)
  expect(shown(s, 120)).toContain('5h last 31% · 55m old')
  expect(shown(s, 120)).not.toContain('full in')
})

test('a receipt lights up once, and not again while the clock runs', () => {
  const s = make()
  play(s, s.turn())
  expect(rowsHtml(s.screen(120, 26, time).lines)).toContain('fresh')
  play(s, s.lunch(), () => expect(rowsHtml(s.screen(120, 26, time).lines)).not.toContain('fresh'))
})

test('the newest receipt can be pressed like any other figure', () => {
  const s = make()
  play(s, s.turn())
  expect(rowsHtml(s.screen(120, 26, time).lines)).toMatch(/<span class="[^"]*fresh"[^>]* data-k="receipt">API/)
})
