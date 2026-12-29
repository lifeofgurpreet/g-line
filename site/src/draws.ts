// The drawings in the page's sections: a state in, the mod's own lines out. The build prints them into
// the HTML and the page redraws them at the reader's width.
import { duration, pace } from '../../hooks/core'
import type { Payload, Placed, Segment } from '../../hooks/core'
import { agentsSegment } from '../../hooks/extras'
import { WARM_MISS, evaluate, parseGuard, ruleText, stopText } from '../../hooks/guard'
import { othersSegment, rosterRow } from '../../hooks/roster'
import type { RosterEntry } from '../../hooks/roster'
import type { AgentRow, Receipt } from '../../types'
import { CACHE_SECONDS, PRICE, Session, WINDOW, closing, dollars, footer, painted, wrap } from './session'
import type { Line, Zone } from './session'

export type At = { now: number; zone: Zone; time: (ms: number) => string }

const alone = (s: Segment | undefined): Line[] => (s ? [painted([{ key: s.key, text: s.forms[0]!, tone: s.tone } as Placed])] : [])

// ---------------------------------------------------------------- the bill

const NEW = 4_000
const ANSWER = 3_000

/** One request after `minutes` away, on a conversation of `context` tokens. */
export function bill(minutes: number, context: number, at: At) {
  const cold = minutes * 60 >= CACHE_SECONDS
  const k = (n: number) => `${Math.round(n / 1000)}k`
  const items: [string, number][] = [
    cold ? [`${k(context)} tokens written again`, (context * PRICE.write) / 1e6] : [`${k(context)} tokens re-read`, (context * PRICE.read) / 1e6],
    [`${k(NEW)} new tokens written`, (NEW * PRICE.write) / 1e6],
    [`${k(ANSWER)} tokens of answer`, (ANSWER * PRICE.output) / 1e6],
  ]
  const usage = cold ? { read: 0, write: context + NEW, output: ANSWER } : { read: context, write: NEW, output: ANSWER }
  const cost = dollars(usage)
  const usual = dollars({ read: context, write: NEW, output: ANSWER })
  const receipt = {
    cost, context: NEW + ANSWER, window: WINDOW, tools: 0, agents: 0, output: ANSWER, endAt: at.now * 1000, durationMs: 9_000, background: false,
    cacheHit: (100 * usage.read) / (usage.read + usage.write), cacheWrite: usage.write, warmBefore: !cold, cold, coldWhy: cold ? WARM_MISS.off : undefined,
    ratio: cost - usual >= 0.2 && cost / usual >= 3 ? cost / usual : undefined,
  } as Receipt
  // Wide enough for all of it. The page wraps it.
  const other = cold ? usual : dollars({ read: 0, write: context + NEW, output: ANSWER })
  return { cold, items, cost, other, line: [closing('Baked', 9_000, receipt, 120, at.time)] }
}

/** The lines in whole cents, the first one taking up the rounding, so they add up to the total. */
const cents = (b: ReturnType<typeof bill>) => {
  const [, ...rest] = b.items.map(([, usd]) => Math.round(usd * 100))
  return [Math.round(Number(b.cost.toFixed(2)) * 100) - rest.reduce((n, c) => n + c, 0), ...rest]
}

export const billRows = (b: ReturnType<typeof bill>) => b.items.map(([what], i) =>
  `<div${i === 0 && b.cold ? ' class="hot"' : ''}><span>${what}</span><span>$${(cents(b)[i]! / 100).toFixed(2)}</span></div>`).join('')
  + `<div class="sum"><span>${b.cold ? 'cache cold' : 'cache warm'}</span><span>$${b.cost.toFixed(2)}</span></div>`
  + `<div><span>the same turn, ${b.cold ? 'warm' : 'cold'}</span><span>$${b.other.toFixed(2)}</span></div>`

// --------------------------------------------------------------- the cache

function idle(minutes: number, at: At): Payload {
  const s = new Session(at.now, at.zone)
  s.cacheAt = at.now - minutes * 60
  return s.payload()
}

/** Only the cache's part of line 2, as wide as it gets. */
export function cacheLine(minutes: number, at: At): Line[] {
  const rows = footer(idle(minutes, at), at.now, at.zone, 200, [])
  return [rows.flat().filter(span => span.k === 'cache')]
}

// ---------------------------------------------------------------- the week

export function week(used: number, at: At) {
  const s = new Session(at.now, at.zone)
  s.week = used
  const p = s.payload()
  const start = s.weekResets - 7 * 86400
  const gone = (at.now - start) / (7 * 86400)
  const state = pace('seven_day', p.rate_limits!.seven_day, at.now)
  const eta = state?.kind === 'hot' ? state.eta : undefined
  return { used, gone, start, resets: s.weekResets, full: eta === undefined ? undefined : (eta - start) / (7 * 86400), eta,
    line: (columns: number) => footer(p, at.now, at.zone, columns, []) }
}

/** The week as a strip of the roll: used so far, where that rate leads, and the days left with nothing. */
export function weekSvg(w: ReturnType<typeof week>, px: number, at: At): string {
  // The top holds two lines of words, so a week nearly used up doesn't write one over the other.
  const H = 210
  const [left, right, top, bottom] = [2, 2, 46, 28]
  const x = (f: number) => left + f * (px - left - right)
  const y = (pc: number) => top + (1 - pc / 100) * (H - top - bottom)
  const days = Array.from({ length: 8 }, (_, i) => {
    const day = new Date((w.start + i * 86400 + at.zone(w.start + i * 86400) * 60) * 1000).getUTCDay()
    return `<path class="tick" d="M${x(i / 7)} ${H - bottom}v6"/>` + (i < 7 ? `<text x="${x((i + 0.5) / 7)}" y="${H - 8}" text-anchor="middle">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day]}</text>` : '')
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
  others: (_, at) => alone(othersSegment(others(at))),
  pane: (_, at) => others(at).map(e => [{ t: rosterRow(e, at.now * 1000, false) }]),
  agents: () => alone(agentsSegment(['running', 'running', 'waiting'].map((status, i) => ({ id: String(i), status }) as AgentRow))),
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
  return wrap(stopText(stop, nowMs, offsetMinutes), Math.min(columns, 92))
}
