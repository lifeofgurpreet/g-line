// The drawings in the page's sections: a state in, the mod's own lines out. The build prints them into
// the HTML and the page redraws them at the reader's width.
import { SEP, duration, pace } from '../../hooks/core'
import type { Payload, Placed, Segment, Tone, Window } from '../../hooks/core'
import { deck, nextRoom, nextRows } from '../../hooks/deck'
import { adaptiveParts, fitParts, turnLength, turnLineWidth } from '../../hooks/extras'
import { WARM_MISS, evaluate, parseGuard, ruleText, stopText } from '../../hooks/guard'
import { joined, tailRoom } from '../../hooks/inline'
import type { RosterEntry } from '../../hooks/roster'
import type { Receipt } from '../../types'
import { CACHE_SECONDS, MODELS, WINDOW, dollars } from './engine'
import { clip, wrap } from './screen'
import type { Line, Paint } from './screen'

/** Minutes east of UTC at a moment in seconds. */
export type Zone = (atSeconds: number) => number
export type At = { now: number; zone: Zone; time: (ms: number) => string }

const PRICE = MODELS.opus
const PAINT: Record<Tone, Paint> = { ok: 'success', warn: 'warning', bad: 'error', accent: 'claude', dim: 'dim' }

/** The closing line of a turn, the way the mod lays its receipt after Claude Code's own words. */
function closing(word: string, ms: number, r: Receipt, columns: number, time: (ms: number) => string): Line {
  const done = time(r.endAt)
  const own = turnLineWidth(word, ms, done)
  const line: Line = [{ t: `✻ ${word} for ${turnLength(ms)}${SEP}done ${done}`, c: 'dim' }]
  for (const part of fitParts(adaptiveParts(r), columns - own - 1)) {
    const loud = part.tone === 'accent' || part.tone === 'warn' || part.tone === 'bad'
    line.push({ t: SEP, c: 'dim' }, { t: part.text, c: loud ? PAINT[part.tone!] : 'dim', b: loud, k: 'receipt' })
  }
  return line
}

/** Line 2's parts in the mod's colours. */
const painted = (row: Placed[]): Line => row.flatMap((part, i): Line => [
  ...(i ? [{ t: SEP, c: 'dim' as Paint }] : []), { t: part.text, c: part.tone ? PAINT[part.tone] : 'dim', b: part.tone === 'bad', k: part.key }])

const CYCLE = '(shift+tab to cycle)'
/** Claude Code's hint line with g-line's tail, then g-line's own rows. */
function footer(p: Payload, now: number, zone: Zone, columns: number): Line[] {
  const d = deck(p, { now, utcOffsetMinutes: zone }, { now: tailRoom(columns, CYCLE), next: nextRoom(columns), rows: nextRows(columns) }, [])
  const first: Line = [{ t: '  ' }, { t: '⏵⏵ auto mode on', c: 'warning' }, { t: ` ${CYCLE}`, c: 'dim' }]
  if (joined(d.now)) d.now.forEach(part => first.push({ t: SEP, c: 'dim' }, { t: part.text, c: 'dim', k: part.key }))
  return [clip(first, columns), ...[d.next, ...d.more].filter(row => row.length).map(row => [{ t: '  ' }, ...painted(row)])]
}

const CTX = 148_200
/** When the made-up week ends, and how much of it is used: ahead of an even pace. */
export function weekOf(at: At): { resets: number; used: number } {
  const offset = at.zone(at.now) * 60
  const local = new Date((at.now + offset) * 1000)
  const end = (days: number) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, 16) / 1000 - offset
  const friday = end((5 - local.getUTCDay() + 7) % 7)
  const left = friday - at.now
  const resets = left > 1.5 * 86400 && left < 5.5 * 86400 ? friday : end(3)
  const gone = at.now - (resets - 7 * 86400)
  return { resets, used: Math.round((100 * gone) / (gone + 0.6 * (resets - at.now))) }
}

/** The figures Claude Code would hand the mod, `idle` seconds after the last request. */
export function state(at: At, idle = 40, used = weekOf(at).used): Payload {
  const window = (used_percentage: number, resets_at: number): Window => ({ used_percentage, resets_at, observed_at: at.now - idle, source: 'engine' })
  return {
    model: { id: MODELS.opus.id, display_name: MODELS.opus.name }, effort: { level: 'high' },
    context_window: { used_percentage: (CTX / WINDOW) * 100, context_window_size: WINDOW, total_input_tokens: CTX },
    rate_limits: { five_hour: window(31, at.now + 2 * 3600 + 47 * 60), seven_day: window(used, weekOf(at).resets) },
    prompt_cache: { caching_observed: true, warm: idle < CACHE_SECONDS, ttl: '1h', expires_at: at.now - idle + CACHE_SECONDS, recache_tokens_if_cold: CTX },
  }
}

// ---------------------------------------------------------------- the bill

const NEW = 4_000
const ANSWER = 3_000
/** A turn with two tool calls sends the conversation three times. */
const MORE = 2

/** One turn after `minutes` away, on a conversation of `context` tokens. */
export function bill(minutes: number, context: number, at: At) {
  const cold = minutes * 60 >= CACHE_SECONDS
  const k = (n: number) => `${Math.round(n / 1000)}k`
  const items: [string, number][] = [
    cold ? [`${k(context)} tokens written again`, (context * PRICE.write) / 1e6] : [`${k(context)} tokens re-read`, (context * PRICE.read) / 1e6],
    ['re-read twice more, for two tool calls', (MORE * context * PRICE.read) / 1e6],
    [`${k(NEW)} new tokens written`, (NEW * PRICE.write) / 1e6],
    [`${k(ANSWER)} tokens of answer`, (ANSWER * PRICE.output) / 1e6],
  ]
  const warm = { read: (MORE + 1) * context, write: NEW, output: ANSWER }, gone = { read: MORE * context, write: context + NEW, output: ANSWER }
  const usage = cold ? gone : warm
  const cost = dollars(usage)
  const usual = dollars(warm)
  const receipt = {
    cost, context: NEW + ANSWER, window: WINDOW, tools: MORE, agents: 0, output: ANSWER, endAt: at.now * 1000, durationMs: 9_000, background: false,
    cacheHit: (100 * usage.read) / (usage.read + usage.write), cacheWrite: cold ? context : NEW, warmBefore: !cold, cold, coldWhy: cold ? WARM_MISS.off : undefined,
    ratio: cost - usual >= 0.2 && cost / usual >= 3 ? cost / usual : undefined,
  } as Receipt
  // Wide enough for all of it. The page wraps it.
  const other = cold ? usual : dollars(gone)
  return { cold, items, cost, other, line: [closing('Baked', 9_000, receipt, 120, at.time)] }
}

/** The lines in whole cents, so they add up to the total. The last one, whose price isn't on the page, takes up the rounding. */
const cents = (b: ReturnType<typeof bill>) => {
  const rows = b.items.slice(0, -1).map(([, usd]) => Math.round(usd * 100))
  return [...rows, Math.round(Number(b.cost.toFixed(2)) * 100) - rows.reduce((n, c) => n + c, 0)]
}

export const billRows = (b: ReturnType<typeof bill>) => b.items.map(([what], i) =>
  `<div${i === 0 && b.cold ? ' class="hot"' : ''}><span>${what}</span><span>$${(cents(b)[i]! / 100).toFixed(2)}</span></div>`).join('')
  + `<div class="sum"><span>${b.cold ? 'cache cold' : 'cache warm'}</span><span>$${b.cost.toFixed(2)}</span></div>`
  + `<div><span>the same turn, ${b.cold ? 'warm' : 'cold'}</span><span>$${b.other.toFixed(2)}</span></div>`

// --------------------------------------------------------------- the cache

/** Only the cache's part of line 2, as wide as it gets. */
export function cacheLine(minutes: number, at: At): Line[] {
  const rows = footer(state(at, minutes * 60), at.now, at.zone, 200)
  return [rows.flat().filter(span => span.k === 'cache')]
}

// ---------------------------------------------------------------- the week

export function week(used: number, at: At) {
  const p = state(at, 40, used)
  const { resets } = weekOf(at)
  const start = resets - 7 * 86400
  const gone = (at.now - start) / (7 * 86400)
  const going = pace('seven_day', p.rate_limits!.seven_day, at.now)
  const eta = going?.kind === 'hot' ? going.eta : undefined
  return { used, gone, start, resets, full: eta === undefined ? undefined : (eta - start) / (7 * 86400), eta,
    line: (columns: number) => footer(p, at.now, at.zone, columns) }
}

/** The week as a strip of the roll: used so far, where that rate leads, and the days left with nothing. */
export function weekSvg(w: ReturnType<typeof week>, px: number, at: At): string {
  // The top holds two lines of words, so a week nearly used up doesn't write one over the other.
  const H = 210
  const [left, right, top, bottom] = [2, 2, 46, 28]
  const x = (f: number) => left + f * (px - left - right)
  const y = (pc: number) => top + (1 - pc / 100) * (H - top - bottom)
  // A tick at each midnight and the day's name between two of them: the week starts and ends in the afternoon.
  const local = (at_: number) => at_ + at.zone(at_) * 60
  const first = Math.floor(local(w.start) / 86400)
  const where = (day: number) => Math.min(1, Math.max(0, (day * 86400 - local(w.start)) / (7 * 86400)))
  const days = Array.from({ length: 8 }, (_, i) => {
    const [from, to] = [where(first + i), where(first + i + 1)]
    return (from > 0 ? `<path class="tick" d="M${x(from)} ${H - bottom}v6"/>` : '')
      + ((to - from) * px > 30 ? `<text x="${x((from + to) / 2)}" y="${H - 8}" text-anchor="middle">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(first + i + 4) % 7]}</text>` : '')
  }).join('')
  const end = w.full === undefined ? { f: 1, pc: Math.min(100, w.used / w.gone) } : { f: w.full, pc: 100 }
  const gap = w.full === undefined || w.eta === undefined ? '' : `<rect class="gap" x="${x(w.full)}" y="${top}" width="${x(1) - x(w.full)}" height="${H - top - bottom}"/>`
    + `<text class="loud" x="${x(1)}" y="16" text-anchor="end">${duration(w.resets - w.eta)} with nothing left</text>`
  const calm = w.full !== undefined ? '' : `<text x="${x(1)}" y="16" text-anchor="end">about ${Math.round(100 - end.pc)}% left at the reset</text>`
  return `<svg width="${px}" height="${H}" viewBox="0 0 ${px} ${H}" role="img" aria-label="${w.eta === undefined ? `${w.used}% used; at this rate the week lasts until its reset` : `${w.used}% used; at this rate the week is full ${duration(w.resets - w.eta)} before its reset`}">`
    + `<defs><pattern id="roll" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="10"/></pattern></defs>`
    + gap + calm + `<path class="base" d="M${x(0)} ${H - bottom}H${x(1)}M${x(0)} ${top}H${x(1)}"/>${days}`
    + `<path class="ahead" d="M${x(w.gone)} ${y(w.used)}L${x(end.f)} ${y(end.pc)}"/>`
    + `<path class="used" d="M${x(0)} ${y(0)}L${x(w.gone)} ${y(w.used)}"/><circle cx="${x(w.gone)}" cy="${y(w.used)}" r="5"/>`
    + `<text class="now" x="${x(w.gone) - 10}" y="${y(w.used) - 6}" text-anchor="end">${w.used}% now</text></svg>`
}

// --------------------------------------------------------------- the others

export function others(at: At): RosterEntry[] {
  const ms = at.now * 1000
  const session = (id: string, state: RosterEntry['state'], minutes: number, ctx: number, cache: number, model: string, effort: string): RosterEntry =>
    ({ id, at: ms, state, since: ms - minutes * 60_000, ctx, cacheUntil: at.now + cache * 60, model, effort }) as RosterEntry
  return [session('b', 'waiting', 4, 31, 55, 'Sonnet 5.6', 'medium'), session('c', 'working', 2, 12, 59, 'Opus 5.6', 'high')]
}

export const DRAWS: Record<string, (columns: number, at: At) => Line[]> = {
  'cache-12': (_, at) => cacheLine(12, at),
  'cache-56': (_, at) => cacheLine(56, at),
  'cache-70': (_, at) => cacheLine(70, at),
  held: (columns, at) => held(columns, at),
}

// --------------------------------------------------------------- the guard

export const GUARD = {
  rules: [
    { left: 20, effort: 'medium' },
    { left: 10, agents: 'sonnet' },
    { left: 5, stop: true, unless_reset_within: '1h' },
  ],
}
const parsed = () => {
  const guard = parseGuard(GUARD)
  if (guard.errors.length) throw new Error(guard.errors.join('; '))
  return guard
}
export const guardReads = () => parsed().rules.map(ruleText)

/** What comes back for a prompt sent with 4% of the 5-hour window left and two hours to its reset. */
function held(columns: number, at: At): Line[] {
  const offsetMinutes = at.zone(at.now), nowMs = at.now * 1000
  const stop = evaluate(parsed(), { nowMs, offsetMinutes, windows: { '5h': { left: 4, resetsAt: at.now + 7200 } } }).stop
  if (!stop) throw new Error('the sample rule did not hold')
  return wrap([{ t: stopText(stop, nowMs, offsetMinutes) }], Math.min(columns, 92))
}
