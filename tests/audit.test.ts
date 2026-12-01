import { expect, test } from 'claude-code/testing'

import { AUDIT_RECENT, EMPTY_AUDIT, auditRows, withAction, withCounts } from '../hooks/audit'

const at = (minute: number) => Date.UTC(2026, 11, 2, 14, minute)
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16)

test('the audit adds counts by purpose and keeps each request one by one, the oldest dropped past its limit and counted', () => {
  let log = withCounts(EMPTY_AUDIT, { 'git status': { n: 3, last: at(1) } }, at(1))
  log = withCounts(log, { 'git status': { n: 2, last: at(2) }, 'your account_command': { n: 1, last: at(2) } }, at(2))
  expect(log.counts).toEqual({ 'git status': { n: 5, last: at(2) }, 'your account_command': { n: 1, last: at(2) } })
  expect(log.since).toBe(at(1))
  for (let i = 0; i < AUDIT_RECENT + 3; i++) log = withAction(log, { at: at(3), what: `re-read ${i}` })
  expect(log.recent.length).toBe(AUDIT_RECENT)
  expect(log.recent[0]?.what).toBe('re-read 3')
  expect(log.dropped).toBe(3)
})

test('the audit\'s rows: requests newest first, then what was started, most first, then what the list can\'t see', () => {
  let log = withCounts(EMPTY_AUDIT, { 'git status': { n: 40, last: at(5) }, 'your usage_command': { n: 12, last: at(4) } }, at(0))
  log = withAction(log, { at: at(10), what: 'keep-warm re-read', outcome: 'kept warm, 211k re-read · $0.12' })
  log = withAction(log, { at: at(20), what: 'sent the prompt it held for you', outcome: 'Claude Code took it' })
  const text = auditRows(log, clock).map(r => r.text)
  expect(text[0]).toBe('What g-line did in this session since 14:00')
  expect(text.slice(2, 4)).toEqual(['14:20  sent the prompt it held for you · Claude Code took it', '14:10  keep-warm re-read · kept warm, 211k re-read · $0.12'])
  expect(text).toContain('git status · 40× · last 14:05')
  expect(text.indexOf('git status · 40× · last 14:05')).toBeLessThan(text.indexOf('your usage_command · 12× · last 14:04'))
  // It says what it doesn't cover, rather than claim to be everything.
  expect(text.some(t => t.includes('is that command\'s'))).toBe(true)
  expect(text.some(t => t.includes('It never reads your conversation'))).toBe(true)
  expect(auditRows(EMPTY_AUDIT, clock).map(r => r.text)).toContain('none: no re-read, no compaction, no prompt of yours sent')
})
