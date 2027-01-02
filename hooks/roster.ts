// The sessions on this machine: each g-line session writes a heartbeat to
// Claude Code's plugin store (shared by every session on the machine, and
// nowhere else), and reads the others'. Line 2 says how many others there are
// and how many wait on you; the pane lists them.
//
// Pure: the mod hands in the store's entries, these decide what they say.

import { duration } from './core'
import type { Segment, Source } from './core'

export type RosterState = 'working' | 'waiting' | 'idle'

export type RosterEntry = {
  id: string
  /** When the session last wrote (ms). */
  at: number
  state: RosterState
  /** Since when it has been in that state (ms). */
  since: number
  /** Context used, percent. */
  ctx?: number
  /** When its prompt cache is estimated to lapse (seconds), while warm. */
  cacheUntil?: number
  model?: string
  /** The effort its last main-loop turn ran at, as that turn's first request named it. */
  effort?: string
  /** The `account_command` reading, only where the person configured one. */
  account?: string
  /** The name of the folder it was started in, only where the person turned `roster_names` on. */
  name?: string
}

/** A folder's own name, fit for a line: its path's last part, without control characters, cut at 24. */
export function folderName(path: string | undefined): string | undefined {
  const last = (path ?? '').split(/[\\/]/).filter(Boolean).at(-1)?.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim()
  return last ? (last.length > 24 ? `${last.slice(0, 23)}…` : last) : undefined
}

/** A session that hasn't written for this long is gone (it ended, or its machine slept). */
export const ROSTER_STALE_MS = 90_000

/** The store keys of the roster: `s:<session id>`. */
export const ROSTER_PREFIX = 's:'

/** The entries the store holds that are fresh and well formed, the newest first. */
export function rosterOf(entries: readonly { key: string; value: unknown }[], nowMs: number): RosterEntry[] {
  const out: RosterEntry[] = []
  for (const { key, value } of entries) {
    if (!key.startsWith(ROSTER_PREFIX) || !value || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    if (typeof v.at !== 'number' || nowMs - v.at > ROSTER_STALE_MS) continue
    const state = v.state === 'working' || v.state === 'waiting' || v.state === 'idle' ? v.state : undefined
    if (!state) continue
    out.push({
      id: key.slice(ROSTER_PREFIX.length), at: v.at, state, since: typeof v.since === 'number' ? v.since : v.at,
      ...(typeof v.ctx === 'number' ? { ctx: v.ctx } : {}),
      ...(typeof v.cacheUntil === 'number' ? { cacheUntil: v.cacheUntil } : {}),
      ...(typeof v.model === 'string' ? { model: v.model.slice(0, 40) } : {}),
      ...(typeof v.effort === 'string' ? { effort: v.effort.slice(0, 16) } : {}),
      ...(typeof v.account === 'string' ? { account: v.account.slice(0, 120) } : {}),
      ...(typeof v.name === 'string' && folderName(v.name) ? { name: folderName(v.name) } : {}),
    })
  }
  return out.sort((a, b) => b.at - a.at)
}

/**
 * How long a roster entry nobody refreshes stays in the store. It shows for 90 seconds
 * (`ROSTER_STALE_MS`); a live session rewrites its own within a minute, so one ten minutes old is a
 * session that ended or a machine asleep, which writes again on its first beat awake. Until 0.33.3
 * entries stayed a day, and every idle session read every one of them every beat.
 */
export const ROSTER_KEEP_MS = 10 * 60_000

/** Keys of entries ten minutes or more old: left behind by sessions that never said goodbye. */
export function staleRosterKeys(entries: readonly { key: string; value: unknown }[], nowMs: number): string[] {
  return entries.filter(({ key, value }) => key.startsWith(ROSTER_PREFIX)
    && !(value && typeof value === 'object' && typeof (value as { at?: unknown }).at === 'number'
      && nowMs - (value as { at: number }).at < ROSTER_KEEP_MS)).map(({ key }) => key)
}

/** Line 2's `2 others · 1 waiting`: only when there are others; the waiting count is amber. One or two that wait go by name where they have one. */
export function othersSegment(others: readonly RosterEntry[]): Segment | undefined {
  if (!others.length) return undefined
  const asking = others.filter(o => o.state === 'waiting')
  const waiting = asking.length
  const n = `${others.length} ${others.length === 1 ? 'other' : 'others'}`
  const names = waiting <= 2 && asking.every(o => o.name) ? `${asking.map(o => o.name).sort().join(', ')} waiting` : undefined
  if (waiting) return { key: 'others', priority: 38, tone: 'warn', keep: 1, forms: [...(names ? [`${n} · ${names}`, names] : [`${n} · ${waiting} waiting`]), `${waiting} waiting`] }
  return { key: 'others', priority: 30, forms: [n] }
}

/** Banked rate-limit resets a `usage_command` reported: how many are available, and when the next one expires (seconds). */
export type Banked = { count: number; expiresAt?: number }

/**
 * The banked resets a `usage_command` printed beside its windows, on the same
 * first line: `"banked_resets":{"available":3,"next_expires_at":"ISO"}`. The
 * count is the provider's, as the command read it; the expiry is optional.
 * Anything else is no reading (undefined).
 */
export function parseBanked(stdout: string): Banked | undefined {
  try {
    const parsed: unknown = JSON.parse(stdout.split('\n')[0] ?? '')
    if (!parsed || typeof parsed !== 'object') return undefined
    const b = (parsed as Record<string, unknown>).banked_resets
    if (!b || typeof b !== 'object') return undefined
    const { available, next_expires_at: at } = b as { available?: unknown; next_expires_at?: unknown }
    if (typeof available !== 'number' || !Number.isInteger(available) || available < 0 || available > 999) return undefined
    const expiresAt = typeof at === 'string' ? Date.parse(at) / 1000 : NaN
    return { count: available, ...(Number.isFinite(expiresAt) ? { expiresAt: Math.floor(expiresAt) } : {}) }
  } catch {
    return undefined
  }
}

/** A banked reset expiring inside this many seconds is worth using first: three days. */
export const BANKED_SOON = 3 * 86_400

/** `3 resets banked`, and when the next one expires while that is still ahead. */
export function bankedWords(b: Banked, nowSeconds: number): { count: string; expires?: string; soon: boolean } {
  const count = `${b.count} ${b.count === 1 ? 'reset' : 'resets'} banked`
  const left = b.expiresAt !== undefined ? b.expiresAt - nowSeconds : undefined
  if (left === undefined || left <= 0) return { count, soon: false }
  return { count, expires: `${b.count === 1 ? 'expires' : 'next expires'} in ${duration(left)}`, soon: left <= BANKED_SOON }
}

/**
 * Line 2's `3 resets banked · next expires in 16d 3h`: only when the command
 * reported at least one. Highlighted (`accent`, not a warning) when the next
 * one expires within three days, so it is used rather than lost. A warning
 * would be kept at every width, and this must never cost a window its timing
 * or clock time: it goes first.
 */
export function bankedSegment(b: Banked | undefined, nowSeconds: number): Segment | undefined {
  if (!b || b.count <= 0) return undefined
  const words = bankedWords(b, nowSeconds)
  const short = `${b.count} ${b.count === 1 ? 'reset' : 'resets'}`
  const forms = words.expires ? [`${words.count} · ${words.expires}`, words.count, short] : [words.count, short]
  return words.soon ? { key: 'banked', priority: 45, tone: 'accent', forms } : { key: 'banked', priority: 28, forms }
}

/** How long, in line 2's spelling: `8h 45m`, `1d 2h`. */
const ago = (ms: number) => duration(ms / 1000)

/** One pane row per session: its name where it has one, what it's doing and for how long, its context, its cache, its model and effort, and account. */
export function rosterRow(e: RosterEntry, nowMs: number, mine: boolean): string {
  const what = e.state === 'waiting' ? `waiting on you ${ago(nowMs - e.since)}` : `${e.state} ${ago(nowMs - e.since)}`
  const cache = e.cacheUntil !== undefined
    ? e.cacheUntil * 1000 > nowMs ? `cache ~${ago(e.cacheUntil * 1000 - nowMs)}` : 'cache cold' : ''
  const model = [e.model, e.effort].filter(Boolean).join(' ')
  return [e.name ?? '', mine ? `${what} (this one)` : what, e.ctx !== undefined ? `ctx ${Math.round(e.ctx)}%` : '', cache, model, e.account ?? '']
    .filter(Boolean).join(' · ')
}

/** The store key under which sessions on this machine share one account's usage readings. */
export const LIMITS_PREFIX = 'g-line-limits:v2:'

/**
 * Keys of shared usage rows a day or more old (or unreadable). A row can be older
 * than a peer's and still hold the account's only current weekly observation.
 * Keep current windows and each account's last row.
 */
export function staleLimitsKeys(entries: readonly { key: string; value: unknown }[], nowMs: number): string[] {
  const atOf = (value: unknown) => {
    const at = (value as { at?: unknown } | null)?.at
    return typeof at === 'number' && Number.isFinite(at) ? at : undefined
  }
  const newest = new Map<string, { key: string; at: number }>()
  for (const { key, value } of entries) {
    const at = atOf(value)
    if (!key.startsWith(LIMITS_PREFIX) || at === undefined) continue
    const account = key.slice(LIMITS_PREFIX.length).split(':').slice(0, -2).join(':')
    const subject = (value as { subject?: unknown }).subject
    const identity = JSON.stringify([account, typeof subject === 'string' ? subject : null])
    if ((newest.get(identity)?.at ?? -Infinity) < at) newest.set(identity, { key, at })
  }
  const kept = new Set([...newest.values()].map(n => n.key))
  return entries.filter(({ key, value }) => {
    if (!key.startsWith(LIMITS_PREFIX) || kept.has(key)) return false
    if (mergeLimits([], (value as { limits?: unknown } | null)?.limits, nowMs / 1000).length) return false
    const at = atOf(value)
    return at === undefined || nowMs - at >= 86_400_000
  }).map(({ key }) => key)
}

/**
 * `at`: when the reading was observed (epoch seconds); none when its source
 * didn't say. `src`: where it was read (`Source` in core.ts). A reading keeps
 * both however many sessions pass it on: relaying it doesn't make it newer.
 */
export type Limit = { kind: string; percentUsed: number; resetsAt?: number; at?: number; src?: Source }

const SOURCES: readonly Source[] = ['engine', 'shared', 'command']

/**
 * Whether reading `a` should replace `b` in the same window: the newer
 * observation, a timed reading over an untimed one, and the higher percent
 * when neither says when. Use only grows until the reset, so the newest
 * reading is normally the highest; when it isn't (a stale figure, a reading
 * that was wrong, a reset the provider gave early), the newest is still right.
 */
function replaces(a: Limit, b: Limit): boolean {
  if (a.at !== undefined && b.at !== undefined) return a.at > b.at || (a.at === b.at && a.percentUsed > b.percentUsed)
  if (a.at !== undefined) return true
  if (b.at !== undefined) return false
  return a.percentUsed > b.percentUsed
}

/**
 * One account's usage windows from this session's reading and the one sessions
 * on this machine share: in the same window the newest observation (see
 * `replaces`), across windows the later one. A shared window already past its
 * reset is left out. Order-free, so sessions converge whoever writes last.
 */
export function mergeLimits(own: readonly Limit[] | undefined, shared: unknown, nowSeconds: number): Limit[] {
  const out = new Map<string, Limit>()
  for (const l of own ?? []) {
    if (!Number.isFinite(l.percentUsed)) continue
    const { at, resetsAt, ...rest } = l
    out.set(l.kind, { ...rest, ...(at !== undefined && Number.isFinite(at) && at <= nowSeconds ? { at } : {}), ...(Number.isFinite(resetsAt) ? { resetsAt } : {}) })
  }
  const list = Array.isArray(shared) ? shared : []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const s = raw as Partial<Limit>
    if (typeof s.kind !== 'string' || typeof s.percentUsed !== 'number' || !Number.isFinite(s.percentUsed)) continue
    if (typeof s.resetsAt !== 'number' || !Number.isFinite(s.resetsAt) || s.resetsAt <= nowSeconds) continue
    const mine = out.get(s.kind)
    const at = typeof s.at === 'number' && Number.isFinite(s.at) && s.at <= nowSeconds ? { at: s.at } : {}
    const src = typeof s.src === 'string' && SOURCES.includes(s.src) ? { src: s.src } : {}
    const theirs: Limit = { kind: s.kind, percentUsed: s.percentUsed, resetsAt: s.resetsAt, ...at, ...src }
    if (!mine || mine.resetsAt === undefined || mine.resetsAt <= nowSeconds) {
      out.set(s.kind, theirs)
      continue
    }
    // Resets read a fraction apart from one request to the next: within a minute is the same window.
    // The reading is taken whole (its percent, time and source); the reset first read stays, so it doesn't drift.
    if (Math.abs(mine.resetsAt - s.resetsAt) <= 60) {
      if (replaces(theirs, mine)) out.set(s.kind, { ...theirs, resetsAt: mine.resetsAt })
    } else if (mine.at !== undefined && theirs.at !== undefined && mine.at !== theirs.at) {
      // Two windows, both readings timed: the one observed last is the window the account is in now.
      // A later reset alone doesn't say so: a reading that isn't this account's (written under its
      // name while an account switch went unnoticed) resets whenever the other account's does, and
      // with "the later reset wins" it stood until then, up to a week, on every session.
      if (theirs.at > mine.at) out.set(s.kind, theirs)
    } else if (s.resetsAt > mine.resetsAt) {
      out.set(s.kind, theirs)
    }
  }
  return [...out.values()]
}

/**
 * Whether two lists of readings say the same: each window's percent, time and
 * source equal, its reset within a minute (the engine's moves a second or so
 * from one request to the next). Sessions compare before writing the shared
 * entry: two whose resets read a second apart rewrote it every beat.
 */
export function sameLimits(a: readonly Limit[], b: unknown): boolean {
  if (!Array.isArray(b) || a.length !== b.length) return false
  return a.every(x => b.some(raw => {
    const y = raw as Partial<Limit> | null
    return !!y && y.kind === x.kind && y.percentUsed === x.percentUsed && y.at === x.at && y.src === x.src
      && (x.resetsAt === y.resetsAt || (x.resetsAt !== undefined && typeof y.resetsAt === 'number' && Math.abs(x.resetsAt - y.resetsAt) <= 60))
  }))
}

/**
 * The readings a `usage_command` printed: the first line as JSON,
 * `{"five_hour":{"used_percentage":N,"resets_at":"ISO"},"seven_day":{...}}`.
 * A window's optional `observed_at` (ISO) says when it was read; without one
 * the reading's age is unknown (the time the command ran says when it printed,
 * not when the figure was measured), and one more than five minutes ahead of
 * `nowSeconds` is taken as a wrong clock, so unknown too. A percent that isn't
 * a number from 0 up is no reading; one past 100 reads 100. Anything else is
 * no reading (undefined), so what's known stays.
 */
export function parseUsage(stdout: string, nowSeconds?: number): Limit[] | undefined {
  try {
    const parsed: unknown = JSON.parse(stdout.split('\n')[0] ?? '')
    if (!parsed || typeof parsed !== 'object') return undefined
    const out: Limit[] = []
    for (const kind of ['five_hour', 'seven_day']) {
      const w = (parsed as Record<string, unknown>)[kind]
      if (!w || typeof w !== 'object') continue
      const { used_percentage: pct, resets_at: at, observed_at: seen } =
        w as { used_percentage?: unknown; resets_at?: unknown; observed_at?: unknown }
      const resetsAt = typeof at === 'string' ? Date.parse(at) / 1000 : NaN
      if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || !Number.isFinite(resetsAt)) continue
      const observed = typeof seen === 'string' ? Date.parse(seen) / 1000 : NaN
      const sane = Number.isFinite(observed) && (nowSeconds === undefined || observed <= nowSeconds)
      out.push({ kind, percentUsed: Math.min(100, pct), resetsAt: Math.floor(resetsAt),
        ...(sane ? { at: Math.floor(observed) } : {}), src: 'command' })
    }
    return out.length ? out : undefined
  } catch {
    return undefined
  }
}
