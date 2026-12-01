// `/g-line audit`: what g-line itself did in this session. The requests it
// made and the prompts it sent, one by one, and everything else it started
// (a process, a file, a fetch) counted by what it was for. With what the list
// can't see said plainly beside it: a list that claims to be everything has
// to be.
//
// Pure, like core.ts: the mod counts, these turn the counts into rows.

import type { AuditLog } from '../types'

/** How many of the requests and prompts are kept one by one; older ones are counted as dropped. */
export const AUDIT_RECENT = 60

export const EMPTY_AUDIT: AuditLog = { since: 0, counts: {}, recent: [], dropped: 0 }

/** Counts started since the last flush, added into the log: each purpose's number, and when it last ran. */
export function withCounts(log: AuditLog, pending: Readonly<Record<string, { n: number; last: number }>>, nowMs: number): AuditLog {
  const counts = { ...log.counts }
  for (const [what, c] of Object.entries(pending)) {
    const had = counts[what]
    counts[what] = { n: (had?.n ?? 0) + c.n, last: Math.max(had?.last ?? 0, c.last) }
  }
  return { ...log, since: log.since || nowMs, counts }
}

/** One request or prompt g-line made, newest last, the oldest beyond `AUDIT_RECENT` counted as dropped. */
export function withAction(log: AuditLog, action: AuditLog['recent'][number]): AuditLog {
  const recent = [...log.recent, action]
  const over = Math.max(0, recent.length - AUDIT_RECENT)
  return { ...log, since: log.since || action.at, recent: recent.slice(over), dropped: log.dropped + over }
}

export type AuditRow = { text: string; tone?: 'warn' | 'heading' }

/**
 * The pane's rows: the requests and prompts, newest first; then what was
 * started, most first; then what the list doesn't cover. `clock` spells a
 * time (ms) on the person's clock.
 */
export function auditRows(log: AuditLog, clock: (ms: number) => string): AuditRow[] {
  const rows: AuditRow[] = []
  rows.push({ text: log.since ? `What g-line did in this session since ${clock(log.since)}` : 'What g-line did in this session', tone: 'heading' })
  rows.push({ text: 'Requests and prompts it sent', tone: 'heading' })
  if (!log.recent.length) rows.push({ text: 'none: no re-read, no compaction, no prompt of yours sent' })
  for (const a of [...log.recent].reverse()) rows.push({ text: `${clock(a.at)}  ${a.what}${a.outcome ? ` · ${a.outcome}` : ''}` })
  if (log.dropped) rows.push({ text: `and ${log.dropped} older, counted but no longer listed` })
  rows.push({ text: 'What it started, by purpose', tone: 'heading' })
  const counts = Object.entries(log.counts).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
  if (!counts.length) rows.push({ text: 'nothing yet' })
  for (const [what, c] of counts) rows.push({ text: `${what} · ${c.n}× · last ${clock(c.last)}` })
  rows.push({ text: 'What this list doesn\'t cover', tone: 'heading' })
  rows.push({ text: 'It counts what g-line starts. What your own account_command, usage_command or notices_command does inside, a network request included, is that command\'s.' })
  rows.push({ text: 'hooks.json\'s three command hooks are run by Claude Code, not g-line: they read the hook\'s own input and write only under ~/.cache/g-line.' })
  rows.push({ text: 'g-line\'s only network request of its own is Pulse\'s feed, and only while Pulse is on. It never reads your conversation.' })
  return rows
}
