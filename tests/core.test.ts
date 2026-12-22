import { expect, test } from 'claude-code/testing'

import { alerts, clock, duration, modelName, offsetOf, pace, pct, plain, render, toastMs, tokens, utcLabel, zoneNamed, zoneOffset } from '../hooks/core'
import type { Options, Payload } from '../hooks/core'
import { CASES } from './cases'

const revive = (value: unknown): unknown => {
  if (value === 'NaN') return Number.NaN
  if (Array.isArray(value)) return value.map(revive)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v)]))
  }
  return value
}

test('every golden case renders as recorded (the Python fallback checks the same file)', async () => {
  expect(CASES.length).toBeGreaterThan(100)
  for (const raw of CASES) {
    const c = revive(raw) as { name: string; payload: Payload; options: Options & { columns?: number }; lines?: string[]; alerts?: unknown }
    if (c.alerts) expect(alerts(c.payload, c.options)).toEqual(c.alerts)
    else expect(plain(render(c.payload, c.options))).toEqual(c.lines)
  }
})

test('countdowns floor, token counts round', async () => {
  expect(duration(59)).toBe('<1m')
  expect(duration(3599)).toBe('59m')
  expect(duration(90061)).toBe('1d 1h')
  // One spelling at every width: the hours of a span are never run together or left out.
  expect(duration(8 * 3600 + 45 * 60)).toBe('8h 45m')
  expect(duration(3 * 3600)).toBe('3h')
  expect(duration(4 * 86400 + 59 * 60)).toBe('4d')
  expect(tokens(84213)).toBe('84k')
  expect(tokens(1_000_000)).toBe('1M')
})

test('pace waits for a meaningful rate, then projects it', async () => {
  const now = 1_000_000
  expect(pace('five_hour', { used_percentage: 30, resets_at: now + 4.9 * 3600 }, now)).toBeUndefined()
  expect(pace('five_hour', { used_percentage: 50, resets_at: now + 3 * 3600 }, now)).toEqual({ kind: 'hot', eta: now + 2 * 3600 })
  expect(pace('five_hour', { used_percentage: 10, resets_at: now + 3 * 3600 }, now)).toEqual({ kind: 'ok' })
  expect(pace('five_hour', { used_percentage: 100, resets_at: now + 60 }, now)).toEqual({ kind: 'full' })
})

test('model ids read as names', async () => {
  expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelName('claude-opus-5-6')).toBe('Opus 5.6')
  expect(modelName('claude-sonnet-5-6[1m]')).toBe('Sonnet 5.6 (1M)')
  expect(modelName('claude-sonnet-5-20260901')).toBe('Sonnet 5')
  expect(modelName('claude-fable-5-1[1m]')).toBe('Fable 5.1 (1M)')
  expect(modelName('claude-fable-5-2')).toBe('Fable 5.2')
  expect(modelName('gpt-oss')).toBe('gpt-oss')
})

test('what warns keeps its words longest as the line narrows, and the cache countdown always shows', async () => {
  const now = 1_760_000_000
  const p: Payload = {
    model: { display_name: 'Opus 5.5' }, effort: { level: 'high' },
    context_window: { used_percentage: 13, context_window_size: 1_000_000, total_input_tokens: 130_000 },
    rate_limits: { five_hour: { used_percentage: 2, resets_at: now + 4 * 3600 },
      seven_day: { used_percentage: 79, resets_at: now + 2 * 86400 } },
    prompt_cache: { warm: true, caching_observed: true, ttl: '1h', expires_at: now + 50 * 60 },
  }
  const line = (columns: number) => plain(render(p, { now, columns, utcOffsetMinutes: 0 }))[0]
  expect(line(200)).toMatch(/^Opus 5\.5 \(high effort\) · ctx 13% \(870k left\) · 5h 2% \(resets in 4h\) · week 79% ! full in ~\d+d \d+h \(back \S+ \S+\) · cache warm \(~50m left\)$/)
  // Calm segments go to their short forms first, the effort kept; the warning keeps "full in ~".
  expect(line(60)).toMatch(/^Opus high · ctx 13% · 5h 2% · wk 79% ! full in ~/)
  // Then calm segments go, the model name first, before the warning loses its projection.
  expect(line(44)).toMatch(/^ctx 13% · 5h 2% · wk 79% ! full in ~/)
  expect(line(30)).toMatch(/^wk 79% ! full in ~/)
  expect(plain(render(p, { now, preset: 'full', utcOffsetMinutes: 0 }))[0]).toMatch(/cache warm \(~50m left\)/)
  const soon = { ...p, prompt_cache: { ...p.prompt_cache, expires_at: now + 4 * 60 } }
  expect(plain(render(soon, { now, utcOffsetMinutes: 0 }))[0]).toMatch(/cache warm \(~4m left\)/)
})

test('0.9.1: a zone\'s offset at an instant, and its label', () => {
  const at = Date.parse('2026-10-23T03:00:00Z')
  expect(zoneOffset('Pacific/Guadalcanal', at)).toBe(660)
  expect(zoneOffset('Asia/Kuala_Lumpur', at)).toBe(480)
  expect(zoneOffset('Asia/Kathmandu', at)).toBe(345)
  expect(zoneOffset('Asia/Jakarta', at)).toBe(420)
  expect(zoneOffset('Europe/Berlin', at)).toBe(120)
  expect(zoneOffset('Europe/Berlin', Date.parse('2026-12-01T03:00:00Z'))).toBe(60)
  expect(zoneOffset('Mars/Olympus', at)).toBeUndefined()
  expect(zoneOffset(undefined, at)).toBeUndefined()
  expect([utcLabel(660), utcLabel(345), utcLabel(-180), utcLabel(0)]).toEqual(['UTC+11', 'UTC+5:45', 'UTC-3', 'UTC+0'])
})

test('a toast stays about as long as it takes to read: three seconds at least, never past nine or what was asked', () => {
  expect(toastMs('◆ opened github.com in your browser')).toBe(3750)
  expect(toastMs('ok', 15_000)).toBe(3000)
  expect(toastMs('x'.repeat(400), 15_000)).toBe(9000)
  expect(toastMs('x'.repeat(400), 5000)).toBe(5000)
  // Wide characters count as one character each, not their UTF-16 halves.
  expect(toastMs('𝕏'.repeat(40), 15_000)).toBe(toastMs('x'.repeat(40), 15_000))
})

test('0.25.0: a clock time on another day names it, and says whose clock when that could be mistaken', async () => {
  // Wednesday 23:50 at UTC+11.
  const now = Date.UTC(2026, 10, 11, 12, 50) / 1000
  expect(clock(now + 5 * 60, now, 660)).toBe('23:55')
  // Eight hours on is tomorrow morning: never a bare 08:35 that reads as minutes away.
  expect(clock(now + 8 * 3600 + 45 * 60, now, 660)).toBe('Thu 08:35')
  expect(clock(now + 5 * 60, now, 660, 'UTC+11')).toBe('23:55 UTC+11')
  // The same moment on a box in Berlin, in the box's zone: still Wednesday there (13:50 now), so no day, and another hour.
  expect(clock(now + 8 * 3600 + 45 * 60, now, 60)).toBe('22:35')
})

test('0.29: a token count never reads 1000k, and only a full window reads 100%', () => {
  expect(tokens(999_499)).toBe('999k')
  expect(tokens(999_500)).toBe('1M')
  expect(tokens(999_999)).toBe('1M')
  expect(tokens(1_049_000)).toBe('1M')
  expect(tokens(1_250_000)).toBe('1.3M')
  expect(pct(99.4)).toBe('99%')
  expect(pct(99.6)).toBe('99%')
  expect(pct(100)).toBe('100%')
  expect(pct(0.4)).toBe('0%')
  expect(pct(88.5)).toBe('89%')
})

test('0.29: a week that burns a tenth in its first hours is judged at once; a 5-hour window waits out its first half hour', () => {
  const now = 1_800_000_000
  const week = (used: number, elapsedHours: number) => pace('seven_day', { used_percentage: used, resets_at: now + 7 * 86400 - elapsedHours * 3600 }, now)
  // 23% by hour ten: on pace to fill in about a day and a half, said now and not at hour twelve.
  expect(week(23, 9.85)?.kind).toBe('hot')
  // The same reading before and after hour twelve is the same verdict: no cliff.
  expect(week(23, 11.9)?.kind).toBe('hot')
  expect(week(23, 12.1)?.kind).toBe('hot')
  // Too little spent, or too soon, to mean anything.
  expect(week(5, 9.85)).toBeUndefined()
  expect(week(12, 2)).toBeUndefined()
  // Past hour twelve the average rate decides, as before.
  expect(week(5, 13)?.kind).toBe('ok')
  expect(week(9, 13)?.kind).toBe('hot')
  const five = (used: number, elapsedMinutes: number) => pace('five_hour', { used_percentage: used, resets_at: now + 5 * 3600 - elapsedMinutes * 60 }, now)
  // A window's first request is often one large cache write: 12% at minute 20 says nothing yet.
  expect(five(12, 20)).toBeUndefined()
  expect(five(12, 31)?.kind).toBe('hot')
  expect(five(8, 31)?.kind).toBe('ok')
})

test('0.29: a clock time past a clock change takes that moment\'s offset', () => {
  // Saturday 27 March 2027, noon UTC, in London: clocks go forward the next morning.
  const now = Date.UTC(2027, 2, 27, 12, 0) / 1000
  const reset = Date.UTC(2027, 2, 29, 12, 0) / 1000
  const london = (seconds: number) => zoneOffset('Europe/London', seconds * 1000) ?? 0
  expect(london(now)).toBe(0)
  expect(london(reset)).toBe(60)
  expect(clock(reset, now, london)).toBe('Mon 13:00')
  // One figure for both moments is an hour out across the change: what every time was before 0.29.
  expect(clock(reset, now, london(now))).toBe('Mon 12:00')
  // The day is named by each moment's own date: 23:30 GMT on the Saturday is still Saturday.
  expect(clock(now + 11.5 * 3600, now, london)).toBe('23:30')
  expect(offsetOf(london, reset)).toBe(60)
  expect(offsetOf(330, reset)).toBe(330)
  expect(offsetOf(undefined, reset)).toBe(0)
})

test('0.29: the zone a machine keeps its clock in, from where the system says it', () => {
  expect(zoneNamed('/var/db/timezone/zoneinfo/Europe/Lisbon\n')).toBe('Europe/Lisbon')
  expect(zoneNamed('/usr/share/zoneinfo/Europe/Berlin')).toBe('Europe/Berlin')
  expect(zoneNamed('../usr/share/zoneinfo/America/Argentina/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires')
  expect(zoneNamed('/usr/share/zoneinfo/posix/Asia/Kolkata')).toBe('Asia/Kolkata')
  // /etc/timezone holds the bare name.
  expect(zoneNamed('Pacific/Auckland\n')).toBe('Pacific/Auckland')
  expect(zoneNamed('UTC')).toBe('UTC')
  // Anything else is no zone: another command's output, a path elsewhere, a name this runtime doesn't know.
  expect(zoneNamed('## feat/secret-branch\n')).toBeUndefined()
  expect(zoneNamed('/etc/localtime')).toBeUndefined()
  expect(zoneNamed('/usr/share/zoneinfo/Mars/Olympus')).toBeUndefined()
  expect(zoneNamed('')).toBeUndefined()
  expect(zoneNamed(undefined)).toBeUndefined()
  expect(zoneNamed('/usr/share/zoneinfo/../../etc/passwd')).toBeUndefined()
})
