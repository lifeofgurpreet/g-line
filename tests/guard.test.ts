import { expect, test } from 'claude-code/testing'

import {
  KEEP_WARM_DEFAULTS, accountIdentity, accountKey, agentModel, cappedEffort, changeText, effortKeepsCache, bridgeDue, endText, evaluate, groupOf, hoursWords, liftsAt, guardForms, inHours, leaseFile, leaseFree, leaseOf, leaseText,
  fiveHourLeftOf, localTime, parseGuard, parseHours, readBack, ruleText, seconds, simulated, stopText, tokenCount, WARM_MISS, warmDue, warmForms,
  automaticTtl, cacheTtl, writtenTtl, compactDue, idleCompactionDue, IDLE_COMPACTION_AT, whyLines, span,
} from '../hooks/guard'
import {
  accountMatches, BRIDGE_REACH, deferDue, deferralOwed, epochOf, inScope, OUT_OF_REREADS, queueCache, sameWindow, stableResets, warmWait,
} from '../hooks/guard'
import { duration } from '../hooks/core'
import type { Facts, KeepWarm, WarmCode, WarmFacts } from '../hooks/guard'

// Rules like the README's example, with a neutral shared account.
const RULES = parseGuard({
  rules: [
    { left: 20, effort: 'medium' },
    { left: 10, agents: 'sonnet' },
    { left: 5, stop: true, unless_reset_within: '1h' },
    { left: 10, stop: true, accounts: ['team@'], hours: '09:00-17:00 mon-fri', tz: 'Asia/Kuala_Lumpur' },
  ],
  keep_warm: { after: '45m', max: 2, min_context: '50k' },
})

// Tuesday 2026-10-20, 10:00 in Kuala Lumpur (UTC+8).
const TUE_10_KL = Date.parse('2026-10-20T02:00:00Z')
const HOUR = 3600

function facts(left: number, o: { now?: number; resetsIn?: number | null; account?: string | null; week?: number } = {}): Facts {
  const nowMs = o.now ?? TUE_10_KL
  const resetsAt = o.resetsIn === null ? undefined : Math.floor(nowMs / 1000) + (o.resetsIn ?? 3 * HOUR)
  return {
    nowMs, account: o.account === undefined ? 'solo@example.com' : o.account,
    windows: { '5h': { left, resetsAt }, ...(o.week !== undefined ? { week: { left: o.week, resetsAt: Math.floor(nowMs / 1000) + 4 * 86_400 } } : {}) },
  }
}

test('the README\'s rules parse; nothing is in force without rules, and a malformed rule is said, not guessed', () => {
  expect(RULES.errors).toEqual([])
  expect(RULES.rules.map(r => r.id)).toEqual(['r0', 'r1', 'r2', 'r3'])
  expect(RULES.rules[3]?.hours).toEqual({ from: 540, to: 1020, days: [1, 2, 3, 4, 5] })
  expect(RULES.keepWarm).toEqual({ ...KEEP_WARM_DEFAULTS, after: 2700, max: 2, minContext: 50_000 })
  const none = parseGuard(undefined)
  expect(evaluate(none, facts(1)).rules).toEqual([])
  const bad = parseGuard({ rules: [{ left: 120, stop: true }, { left: 10 }, { left: 10, stop: true, tz: 'Mars/Olympus' }, { left: 10, effort: 'turbo', stop: true }] })
  expect(bad.rules.map(r => r.id)).toEqual([])
  expect(bad.errors.length).toBe(4)
  expect(parseGuard({ keep_warm: true }).keepWarm).toEqual(KEEP_WARM_DEFAULTS)
  // keep-warm's timing is held to 10-55 minutes, and at most 6 re-reads.
  expect(parseGuard({ keep_warm: { after: '2m', max: 50 } }).keepWarm).toEqual({ ...KEEP_WARM_DEFAULTS, after: 600, max: 6 })
  // Compacting before a lapse comes with keep-warm; `compact: false` turns it off.
  expect(parseGuard({ keep_warm: { max: 2 } }).keepWarm?.compact).toBe(true)
  expect(parseGuard({ keep_warm: { compact: false } }).keepWarm?.compact).toBe(false)
  expect(parseGuard(false).on).toBe(false)
})

test('thresholds: each rule acts at its percent left and below, the strictest action wins', () => {
  expect(evaluate(RULES, facts(21)).rules).toEqual([])
  const at20 = evaluate(RULES, facts(20))
  expect(at20.effort).toBe('medium')
  expect(at20.agents).toBeUndefined()
  const at9 = evaluate(RULES, facts(9))
  expect([at9.effort, at9.agents, at9.stop]).toEqual(['medium', 'sonnet', undefined])
  const at4 = evaluate(RULES, facts(4))
  expect(at4.stop?.rule.id).toBe('r2')
  expect(evaluate(parseGuard({ rules: [{ left: 30, effort: 'high' }, { left: 20, effort: 'low' }] }), facts(10)).effort).toBe('low')
})

test('hysteresis: a rule in force lets go only 2 points past its threshold, or when the window resets', () => {
  const on = evaluate(RULES, facts(20))
  expect(evaluate(RULES, facts(21), on.active).effort).toBe('medium')
  expect(evaluate(RULES, facts(22), on.active).effort).toBe('medium')
  expect(evaluate(RULES, facts(22.5), on.active).effort).toBeUndefined()
  // A new window (its reset moved) starts over: 21% there is above the threshold.
  expect(evaluate(RULES, facts(21, { resetsIn: 5 * HOUR }), on.active).effort).toBeUndefined()
})

test('a stop waits while the window resets within the hour; with no reset time it does nothing', () => {
  expect(evaluate(RULES, facts(4, { resetsIn: 30 * 60 })).stop).toBeUndefined()
  expect(evaluate(RULES, facts(4, { resetsIn: 61 * 60 })).stop?.rule.id).toBe('r2')
  expect(evaluate(RULES, facts(4, { resetsIn: null })).stop).toBeUndefined()
})

test('a shared-account rule: only that account, only in office hours in its own time zone', () => {
  const team = { account: 'team@example.com (via my-accounts)' }
  expect(evaluate(RULES, facts(9, team)).stop?.rule.id).toBe('r3')
  expect(evaluate(RULES, facts(9, { account: 'TEAM@example.com' })).stop?.rule.id).toBe('r3')
  expect(evaluate(RULES, facts(9)).stop).toBeUndefined()
  // No account reading: the rule waits.
  expect(evaluate(RULES, facts(9, { account: null })).stop).toBeUndefined()
  // 18:00 in Kuala Lumpur, and Saturday 10:00 there: out of hours.
  expect(evaluate(RULES, facts(9, { ...team, now: Date.parse('2026-10-20T10:00:00Z') })).stop).toBeUndefined()
  expect(evaluate(RULES, facts(9, { ...team, now: Date.parse('2026-10-24T02:00:00Z') })).stop).toBeUndefined()
  // Monday 09:00 sharp is in; 08:59 is out, even though it's Sunday evening in UTC.
  expect(evaluate(RULES, facts(9, { ...team, now: Date.parse('2026-10-19T01:00:00Z') })).stop?.rule.id).toBe('r3')
  expect(evaluate(RULES, facts(9, { ...team, now: Date.parse('2026-10-19T00:59:00Z') })).stop).toBeUndefined()
  // Leaving the account lets go at once, hysteresis or not.
  const on = evaluate(RULES, facts(9, team))
  expect(evaluate(RULES, facts(9), on.active).stop).toBeUndefined()
})

test('0.8.2: a rule for every account but yours, on the weekly window as well as the 5-hour one', () => {
  const g = parseGuard({
    rules: [
      { left: 10, stop: true, except_accounts: ['me@'], hours: '09:00-17:00 mon-fri', tz: 'Asia/Kuala_Lumpur' },
      { left: 10, window: 'week', stop: true, except_accounts: 'me@', unless_reset_within: '1h' },
    ],
  })
  expect(g.errors).toEqual([])
  const shared = { account: 'account team@example.com (via my-accounts)' }
  // A shared account in office hours: the 5-hour reserve holds.
  expect(evaluate(g, facts(9, shared)).stop?.rule.id).toBe('r0')
  // Your own account (any case) is left out; no account reading decides nothing.
  expect(evaluate(g, facts(9, { account: 'ME@example.com' })).stop).toBeUndefined()
  expect(evaluate(g, facts(9, { account: null })).stop).toBeUndefined()
  // The weekly reserve holds out of hours too (Saturday 10:00 in Kuala Lumpur), not on your own account.
  const sat = Date.parse('2026-10-24T02:00:00Z')
  expect(evaluate(g, facts(80, { ...shared, week: 8, now: sat })).stop?.rule.id).toBe('r1')
  expect(evaluate(g, facts(80, { account: 'me@example.com', week: 8, now: sat })).stop).toBeUndefined()
  expect(stopText(evaluate(g, facts(80, { ...shared, week: 8 })).stop!, TUE_10_KL, 480, false, { account: shared.account }))
    .toBe('g-line held this: team@example.com has 8% of its weekly window left; g-line keeps the last 10% for the team. Lifts at Sat 09:00, in 3d 23h. Enter again sends it anyway.')
  expect(ruleText(g.rules[1]!)).toBe('at 10% of week left, unless it resets within 1h, on accounts except "me@": stop new prompts')
  expect(parseGuard({ rules: [{ left: 10, stop: true, except_accounts: [] }] }).errors.length).toBe(1)
})

test('0.9.0: end_turn goes with a stop, is said in the rule, and marks the verdict', () => {
  const g = parseGuard({ rules: [{ left: 10, stop: true, end_turn: true, except_accounts: ['me@'] }, { left: 20, effort: 'low', end_turn: true }] })
  expect(g.errors).toEqual(['rule 2: "end_turn" goes with "stop": true'])
  expect(g.rules[0]?.endTurn).toBe(true)
  expect(g.rules[1]?.endTurn).toBeUndefined()
  expect(ruleText(g.rules[0]!)).toBe('at 10% of 5h left, on accounts except "me@": stop new prompts and end a running turn')
  const v = evaluate(g, facts(9, { account: 'team@example.com' }))
  expect([v.stop?.rule.id, v.end?.rule.id]).toEqual(['r0', 'r0'])
  expect(evaluate(g, facts(9, { account: 'me@example.com' })).end).toBeUndefined()
  // A plain stop never ends a turn.
  expect(evaluate(RULES, facts(4)).end).toBeUndefined()
  expect(endText(v.end!, TUE_10_KL, 480)).toBe('g-line ended this turn before its next request: this account has 9% of its 5-hour window left; g-line keeps the last 10% for the team. It resets at 13:00, in 3h. To carry on anyway, type "continue" and press Enter twice.')
})

test('0.9.1: account groups: an account is in the first group that names it, or "other"; rules name groups', () => {
  const g = parseGuard({
    groups: {
      mine: ['me@'],
      team: { accounts: ['team@', 'ops@'], for: 'the team' },
      people: { accounts: 'sam@', for: 'its owner' },
    },
    rules: [
      { left: 10, stop: true, end_turn: true, groups: ['team'], hours: '04:00-17:00 mon-fri', tz: 'Asia/Kuala_Lumpur' },
      { left: 40, stop: true, groups: ['people'] },
      { left: 15, stop: true, group: 'other' },
      { left: 10, stop: true, groups: ['nobody'] },
    ],
  })
  expect(g.errors).toEqual(['rule 4: no group named "nobody" in "guard.groups"'])
  expect(g.groups?.map(x => [x.name, x.keepFor])).toEqual([['mine', 'the mine group'], ['team', 'the team'], ['people', 'its owner']])
  expect(groupOf(g.groups, 'account SAM@example.com (via my-accounts)')?.name).toBe('people')
  expect(groupOf(g.groups, 'account stranger@example.com')?.name).toBe('other')
  expect(groupOf(g.groups, null)).toBeUndefined()
  // A person's own seat keeps most of its window; the team seat only its last 10% in office hours.
  const sam = evaluate(g, facts(35, { account: 'account sam@example.com (via my-accounts)' }))
  expect([sam.stop?.rule.id, sam.stop?.group?.name]).toEqual(['r1', 'people'])
  expect(stopText(sam.stop!, TUE_10_KL, 480, false, { account: 'account sam@example.com (via my-accounts)' }))
    .toBe('g-line held this: sam@example.com has 35% of its 5-hour window left; g-line keeps the last 40% for its owner. Lifts at 13:00, in 3h. Enter again sends it anyway.')
  const team = evaluate(g, facts(9, { account: 'ops@example.com' }))
  expect(stopText(team.stop!, TUE_10_KL, 480, false, { account: 'ops@example.com', typed: false }))
    .toBe('g-line held this: ops@example.com has 9% of its 5-hour window left; g-line keeps the last 10% for the team. Lifts at 13:00, in 3h.')
  expect(guardForms(team, 0, '13:00')?.forms).toEqual(['guard: team reserve till 13:00, 9% of 5h left', 'team reserve till 13:00', 'team reserve'])
  expect(evaluate(g, facts(9, { account: 'me@example.com' })).stop).toBeUndefined()
  expect(evaluate(g, facts(12, { account: 'stranger@example.com' })).stop?.group?.name).toBe('other')
  expect(ruleText(g.rules[0]!)).toBe('at 10% of 5h left, on group team, 04:00-17:00 Mon,Tue,Wed,Thu,Fri (Asia/Kuala_Lumpur): stop new prompts and end a running turn')
  expect(parseGuard({ groups: { other: ['x@'] } }).errors.length).toBe(1)
  expect(hoursWords(g.rules[0]!)).toBe('Mon-Fri 04:00-17:00 Kuala Lumpur time')
})

test('0.9.1: with several stops in force, the reason stays the one that started first', () => {
  const g = parseGuard({ rules: [
    { left: 5, stop: true },
    { left: 10, stop: true, except_accounts: ['me@'] },
  ] })
  const at9 = evaluate(g, facts(9, { account: 'team@example.com' }))
  const at4 = evaluate(g, facts(4, { account: 'team@example.com' }))
  expect([at9.stop?.rule.id, at4.stop?.rule.id]).toEqual(['r1', 'r1'])
  // A more depleted window still gives the reason.
  const week = parseGuard({ rules: [{ left: 10, stop: true }, { left: 20, window: 'week', stop: true }] })
  expect(evaluate(week, facts(9, { week: 3 })).stop?.window).toBe('week')
})

test('0.11.0: when a stop lets go, and when a queued prompt needs its cache kept warm', () => {
  const g = parseGuard({ rules: [
    { left: 10, stop: true, hours: '04:00-17:00 mon-fri', tz: 'Asia/Kuala_Lumpur' },
    { left: 10, stop: true },
  ] })
  // Tuesday 10:00 in Kuala Lumpur: the hours end at 17:00, before a reset 9 hours out.
  const hoursRule = evaluate({ ...g, rules: [g.rules[0]!] }, facts(9, { resetsIn: 9 * HOUR })).stop!
  expect(liftsAt(hoursRule, TUE_10_KL)).toBe(TUE_10_KL + 7 * HOUR * 1000)
  const plainRule = evaluate({ ...g, rules: [g.rules[1]!] }, facts(9, { resetsIn: 2 * HOUR })).stop!
  expect(liftsAt(plainRule, TUE_10_KL)).toBe(TUE_10_KL + 2 * HOUR * 1000)
  const now = 1_000_000
  const base = { now, expiresAt: now + 200, sendAt: now + 3600, left: 5, bridges: 0, prefix: 90_000 }
  expect(bridgeDue(base)).toBe(true)
  expect(bridgeDue({ ...base, expiresAt: now + 600 })).toBe(false)
  expect(bridgeDue({ ...base, sendAt: now + 100 })).toBe(false)
  expect(bridgeDue({ ...base, left: 0 })).toBe(false)
  expect(bridgeDue({ ...base, bridges: 2 })).toBe(false)
  expect(bridgeDue({ ...base, prefix: 5_000 })).toBe(false)
  expect(bridgeDue({ ...base, expiresAt: undefined })).toBe(false)
  expect(stopText(plainRule, TUE_10_KL, 480, false, { queued: { at: '12:00', cache: 'bridge' } }))
    .toBe('g-line held this: 9% of the 5-hour window left, at or under your 10% stop. Lifts at 12:00, in 2h. Queued for about 12:00, cache kept warm; Enter again sends it now.')
  expect(parseGuard({ queue: true }).queue).toBe(true)
  expect(parseGuard({}).queue).toBeUndefined()
})

test('time windows: day lists and ranges, past midnight, and the machine\'s own zone when none is named', () => {
  expect(parseHours('9-17 sat,sun')).toEqual({ from: 540, to: 1020, days: [0, 6] })
  expect(parseHours('22:00-06:00')).toEqual({ from: 1320, to: 360, days: [0, 1, 2, 3, 4, 5, 6] })
  expect(parseHours('fri-mon 10:00')).toBeUndefined()
  const night = parseHours('22:00-06:00 fri')!
  expect(inHours(night, { day: 5, minute: 23 * 60 })).toBe(true)
  expect(inHours(night, { day: 6, minute: 5 * 60 })).toBe(true)
  expect(inHours(night, { day: 6, minute: 23 * 60 })).toBe(false)
  expect(localTime(TUE_10_KL, 'Asia/Kuala_Lumpur')).toEqual({ day: 2, minute: 600 })
  expect(localTime(TUE_10_KL, undefined, 8 * 60)).toEqual({ day: 2, minute: 600 })
  expect(localTime(TUE_10_KL, 'Nowhere/Else')).toBeUndefined()
})

test('a rule can watch the weekly window instead', () => {
  const week = parseGuard({ rules: [{ left: 15, window: 'week', effort: 'low' }] })
  expect(evaluate(week, facts(80, { week: 10 })).effort).toBe('low')
  expect(evaluate(week, facts(5, { week: 40 })).effort).toBeUndefined()
  expect(evaluate(week, facts(5)).effort).toBeUndefined()
})

test('missing figures decide nothing', () => {
  expect(evaluate(RULES, { nowMs: TUE_10_KL, windows: {} }).rules).toEqual([])
  expect(evaluate(RULES, { nowMs: TUE_10_KL, windows: { '5h': { left: Number.NaN } } }).rules).toEqual([])
  expect(evaluate({ ...RULES, on: false }, facts(1)).rules).toEqual([])
})

test('effort only ever goes down, and keeps the cache only where Claude Code says it does', () => {
  expect(cappedEffort('xhigh', 'medium')).toBe('medium')
  expect(cappedEffort('medium', 'medium')).toBeUndefined()
  expect(cappedEffort('low', 'medium')).toBeUndefined()
  expect(cappedEffort(3, 'medium')).toBeUndefined()
  expect(cappedEffort('high', undefined)).toBeUndefined()
  expect(effortKeepsCache('claude-opus-5-5[1m]', {})).toBe(true)
  expect(effortKeepsCache('claude-fable-5-1', {})).toBe(true)
  expect(effortKeepsCache('claude-opus-5', {})).toBe(false)
  expect(effortKeepsCache('claude-opus-5-5', { bedrock: true })).toBe(false)
  expect(effortKeepsCache('claude-sonnet-5-5', { noBetas: true })).toBe(false)
})

test('a subagent moves only to a cheaper model: never a fork, never up', () => {
  // A general-purpose agent runs on its parent's model, here Opus.
  const spawn = { known: 'claude-opus-5-5', fork: false }
  expect(agentModel('sonnet', spawn)).toBe('sonnet')
  expect(agentModel('sonnet', { ...spawn, model: 'opus' })).toBe('sonnet')
  expect(agentModel('sonnet', { ...spawn, model: 'haiku' })).toBeUndefined()
  expect(agentModel('sonnet', { ...spawn, known: 'claude-haiku-5-5' })).toBeUndefined()
  expect(agentModel('sonnet', { ...spawn, fork: true })).toBeUndefined()
  expect(agentModel('sonnet', { ...spawn, known: 'claude-sonnet-5-5' })).toBeUndefined()
  // A type whose own definition picks its model (a plugin's agent pinned to Haiku, say) is left alone: never moved up.
  expect(agentModel('sonnet', { fork: false })).toBeUndefined()
  expect(agentModel('mystery', spawn)).toBeUndefined()
  expect(agentModel(undefined, spawn)).toBeUndefined()
})

test('what the guard says: the stop, what started and ended, line 2', () => {
  const stop = evaluate(RULES, facts(4))
  const text = stopText(stop.stop!, TUE_10_KL, 8 * 60)
  // The rule waits in the window's last hour (`unless_reset_within`), so it lifts an hour before the reset.
  expect(text).toBe('g-line held this: 4% of the 5-hour window left, at or under your 5% stop. Lifts at 12:00, in 2h. Enter again sends it anyway.')
  expect(changeText(undefined, evaluate(RULES, facts(20)))).toBe('◆ guard · effort medium')
  expect(changeText(evaluate(RULES, facts(20)), stop)).toBe('◆ guard · held: 4% of 5h left · agents on sonnet')
  expect(changeText(stop, evaluate(RULES, facts(90, { resetsIn: 5 * HOUR }), stop.active)))
    .toBe('◆ guard · prompts go through again · effort is yours again · agents pick their own model again')
  expect(changeText(stop, stop)).toBeUndefined()
  expect(guardForms(stop)).toEqual({ forms: ['guard: held, 4% of 5h left', 'guard: held', 'guard: held'], tone: 'bad' })
  expect(guardForms(stop, 0, '13:00')?.forms).toEqual(['guard: held till 13:00, 4% of 5h left', 'guard: held till 13:00', 'guard: held'])
  expect(guardForms(evaluate(RULES, facts(9)))).toEqual({ forms: ['guard: effort medium, agents sonnet', 'guard on'], tone: 'warn' })
  expect(guardForms(stop, 1800)).toEqual({ forms: ['guard paused 30m', 'guard paused'], tone: 'dim' })
  // A long pause keeps its hours, in line 2's spelling.
  expect(guardForms(stop, 8 * HOUR + 45 * 60)?.forms[0]).toBe('guard paused 8h 45m')
  // On a machine in another zone the refusal says whose clock the lift is on.
  expect(stopText(stop.stop!, TUE_10_KL, 8 * 60, false, { zone: 'UTC+8' }))
    .toBe('g-line held this: 4% of the 5-hour window left, at or under your 5% stop. Lifts at 12:00 UTC+8, in 2h. Enter again sends it anyway.')
  expect(guardForms(evaluate(RULES, facts(50)))).toBeUndefined()
  expect(ruleText(RULES.rules[3]!)).toBe('at 10% of 5h left, on accounts "team@", 09:00-17:00 Mon,Tue,Wed,Thu,Fri (Asia/Kuala_Lumpur): stop new prompts')
  expect(ruleText(RULES.rules[2]!)).toBe('at 5% of 5h left, unless it resets within 1h: stop new prompts')
})

test('keep-warm: only an idle, warm, hour-long cache worth keeping, a bounded number of times', () => {
  const k = RULES.keepWarm
  const base: WarmFacts = { now: 10_000 + 46 * 60, lastAt: 10_000, ttl: '1h', prefix: 120_000, compacted: false, compactionCovers: false,
    done: 0, thisHour: 0, fiveHourLeft: 60, stopped: false, busy: false, jitter: 0 }
  expect(warmDue(k, base).due).toBe(true)
  expect(warmDue(undefined, base).due).toBe(false)
  expect(warmDue(k, { ...base, now: 10_000 + 40 * 60 }).why).toBe('not idle long enough')
  expect(warmDue(k, { ...base, jitter: 120 }).why).toBe('not idle long enough')
  expect(warmDue(k, { ...base, now: 10_000 + 59 * 60 }).why).toBe('the cache has lapsed')
  // The latest `after` (55 minutes) plus the most spread (3 minutes) still leaves a minute to re-read in.
  const late = { ...k!, after: 55 * 60 }
  expect(warmDue(late, { ...base, now: 10_000 + 57 * 60, jitter: 179 }).due).toBe(true)
  expect(warmDue(k, { ...base, ttl: '5m' }).due).toBe(false)
  expect(warmDue(k, { ...base, prefix: 30_000 }).due).toBe(false)
  expect(warmDue(k, { ...base, compactionCovers: true }).why).toBe('Claude Code compacts this conversation itself when idle')
  expect(warmDue(k, { ...base, compacted: true }).due).toBe(false)
  expect(warmDue(k, { ...base, done: 2 }).due).toBe(false)
  expect(warmDue(k, { ...base, thisHour: 6 }).due).toBe(false)
  expect(warmDue(k, { ...base, stopped: true }).due).toBe(false)
  // A hold mustn't cost the cache: one that lifts within the re-reads left is bridged; one lasting days isn't.
  expect(warmDue(k, { ...base, stopped: true, liftsIn: 30 * 60 }).due).toBe(true)
  expect(warmDue(k, { ...base, stopped: true, liftsIn: 3 * 86_400 }).why).toBe('held for longer than keep-warm can bridge')
  expect(warmDue(k, { ...base, fiveHourLeft: 10 }).due).toBe(false)
  // No reading yet (or an account without a five-hour window) isn't a low window.
  expect(warmDue(k, { ...base, fiveHourLeft: undefined }).due).toBe(true)
  expect(warmDue(k, { ...base, fiveHourLeft: 10 }).code).toBe('five-hour')
  expect(warmDue(k, { ...base, busy: true }).due).toBe(false)
  expect(warmDue(k, { ...base, now: 10_000 + 59 * 60 }).code).toBe('lapsed')
  expect(warmDue(k, base).code).toBe('idle')
})

test('keep-warm compacts when its own limits end the re-reads, while the cache is still warm', () => {
  const k = RULES.keepWarm!
  const idle = 46 * 60
  for (const code of ['max', 'hourly', 'five-hour', 'held'] as const) expect(compactDue(k, code, idle, 0, 15)).toBe(true)
  // Anything else keeps the cache or says it isn't worth keeping: no compaction.
  for (const code of ['idle', 'busy', 'ttl', 'compacted', 'small', 'leased', 'early', 'lapsed', 'off'] as const) expect(compactDue(k, code, idle, 0, 60)).toBe(false)
  expect(compactDue(k, 'max', 40 * 60, 0, 60)).toBe(false)
  expect(compactDue(k, 'max', 59 * 60, 0, 60)).toBe(false)
  expect(compactDue(k, 'max', idle, 120, 60)).toBe(false)
  // A spent 5-hour window can't take the compaction's request either; an unknown one isn't spent.
  expect(compactDue(k, 'five-hour', idle, 0, 0)).toBe(false)
  expect(compactDue(k, 'max', idle, 0, undefined)).toBe(true)
  // Nothing without the rule, or with `compact: false`.
  expect(compactDue(undefined, 'max', idle, 0, 60)).toBe(false)
  expect(compactDue({ ...k, compact: false }, 'max', idle, 0, 60)).toBe(false)
})

test('Claude Code\'s idle-compaction point: 90% of the hour from the answer, plus grace, never past the lapse', () => {
  expect(IDLE_COMPACTION_AT).toBe(54 * 60)
  expect(idleCompactionDue(0)).toBe(56 * 60)
  expect(idleCompactionDue(30)).toBe(56 * 60 + 30)
  // A long answer moves Claude Code's point, but a re-read still gets a minute before the cache may lapse.
  expect(idleCompactionDue(10 * 60)).toBe(57 * 60)
  expect(idleCompactionDue(-5)).toBe(56 * 60)
  expect(idleCompactionDue(Number.NaN)).toBe(56 * 60)
})

test('the automatic cache lifetime counts only plan windows, and a reset window as fresh', () => {
  const now = 10_000
  expect(automaticTtl(undefined, now)).toBe('5m')
  expect(automaticTtl([{ kind: 'five_hour', percentUsed: 40, resetsAt: now + 3600 }], now)).toBe('1h')
  expect(automaticTtl([{ kind: 'five_hour', percentUsed: 100, resetsAt: now + 60 }], now)).toBe('5m')
  // A 100% reading from before the reset doesn't hold the cache at five minutes after it.
  expect(automaticTtl([{ kind: 'five_hour', percentUsed: 100, resetsAt: now - 60 }], now)).toBe('1h')
  expect(automaticTtl([{ kind: 'seven_day', percentUsed: 100 }], now)).toBe('5m')
  // A spent extra-usage cap leaves plan requests on the plan: still an hour.
  expect(automaticTtl([{ kind: 'five_hour', percentUsed: 30 }, { kind: 'spend_limit', percentUsed: 100 }], now)).toBe('1h')
  expect(automaticTtl([{ kind: 'spend_limit', percentUsed: 10 }], now)).toBe('5m')
})

test('a cache lives as long as it was written for, not as the windows stand now', () => {
  const now = 10_000
  const full = [{ kind: 'five_hour', percentUsed: 100, resetsAt: now + 3600 }]
  expect(cacheTtl({ written: '1h' }, undefined, full, now)).toBe('1h')
  expect(cacheTtl({}, undefined, full, now)).toBe('5m')
  expect(cacheTtl(undefined, undefined, full, now)).toBe('5m')
  // What a hit or miss taught, then the setting, beat the lifetime it was written with.
  expect(cacheTtl({ written: '1h', learned: '5m' }, undefined, full, now)).toBe('5m')
  expect(cacheTtl({ written: '5m' }, '1h', full, now)).toBe('1h')
  // Before the first reading nothing is recorded, so the lifetime follows the readings when they come.
  expect(writtenTtl(undefined, now)).toBeUndefined()
  expect(writtenTtl([{ kind: 'spend_limit', percentUsed: 10 }], now)).toBeUndefined()
  expect(writtenTtl(full, now)).toBe('5m')
  expect(writtenTtl([{ kind: 'five_hour', percentUsed: 40, resetsAt: now + 3600 }], now)).toBe('1h')
})

test('keep-warm reads a five-hour window that reset since its reading as all left', () => {
  expect(fiveHourLeftOf({ percentUsed: 92, resetsAt: 5000 }, 4000)).toBe(8)
  expect(fiveHourLeftOf({ percentUsed: 92, resetsAt: 5000 }, 5000)).toBe(100)
  expect(fiveHourLeftOf({ percentUsed: 92 }, 9e9)).toBe(8)
  expect(fiveHourLeftOf(undefined, 4000)).toBeUndefined()
  expect(fiveHourLeftOf({ percentUsed: Number.NaN, resetsAt: 5000 }, 4000)).toBeUndefined()
  // Every reason keep-warm can give has the few words a cold receipt shows.
  for (const label of Object.values(WARM_MISS)) expect(label.length > 0 && label.length <= 32).toBe(true)
})

test('times and sizes as people write them', () => {
  expect([seconds('45m'), seconds('1h'), seconds('1h30m'), seconds('90s'), seconds(30), seconds('soon'), seconds('3d')]).toEqual([2700, 3600, 5400, 90, 1800, undefined, 259_200])
  expect([tokenCount('50k'), tokenCount('1.5m'), tokenCount(2000), tokenCount('lots')]).toEqual([50_000, 1_500_000, 2000, undefined])
})

test('0.7.1: a reading from before the window reset decides nothing; re-reads, leases and the account\'s share', () => {
  // The 5-hour window reset ten minutes ago, but the last reading (96% used) is from before it.
  const stale: Facts = { nowMs: TUE_10_KL, windows: { '5h': { left: 4, resetsAt: Math.floor(TUE_10_KL / 1000) - 600 } } }
  expect(evaluate(RULES, stale).rules).toEqual([])
  expect(readBack(100_000, { cache_read_input_tokens: 100_000, cache_creation_input_tokens: 2000 })).toBe(true)
  expect(readBack(100_000, { cache_read_input_tokens: 0, cache_creation_input_tokens: 100_000 })).toBe(false)
  expect(readBack(100_000, { cache_read_input_tokens: 90_000, cache_creation_input_tokens: 9000 })).toBe(false)
  expect(readBack(100_000, undefined)).toBe(false)
  expect(accountKey('Team@Example.com (via manager)')).toBe('team@example.com')
  // A note that changes while the account stays (its quota, its plan) doesn't make it another account.
  expect(accountKey('account team@example.com (82% left)')).toBe(accountKey('team@example.com (79% left)'))
  expect(accountIdentity('account team@example.com (Max)')).toBe('team@example.com')
  expect(accountKey(null)).toBe('machine')
  expect(accountKey('machine')).not.toBe(accountKey(null))
  expect(accountKey('team/a')).not.toBe(accountKey('team_a'))
  expect(accountKey('a'.repeat(80) + 'x')).not.toBe(accountKey('a'.repeat(80) + 'y'))
  expect(leaseFree(undefined, 's1', 0)).toBe(true)
  expect(leaseFree({ holder: 's2', until: 5000 }, 's1', 1000)).toBe(false)
  expect(leaseFree({ holder: 's2', until: 5000 }, 's1', 6000)).toBe(true)
  expect(leaseFree({ holder: 's1', until: 5000 }, 's1', 1000)).toBe(true)
  expect(warmForms(2, 0.18)).toEqual(['kept warm 2× · $0.18', 'kept warm 2×'])
  expect(warmForms(1)).toEqual(['kept warm 1×'])
  expect(warmForms(0)).toEqual([])
})

test('0.7.1: keep-warm stands down after an account or model change, and keeps only the last-typed session per account', () => {
  const k = RULES.keepWarm!
  const base: WarmFacts = { now: 10_000 + 46 * 60, lastAt: 10_000, ttl: '1h', prefix: 120_000, compacted: false, compactionCovers: false,
    done: 0, thisHour: 0, fiveHourLeft: 60, stopped: false, busy: false, jitter: 0 }
  expect(warmDue(k, { ...base, accountChanged: true }).why).toBe('the account changed')
  expect(warmDue(k, { ...base, modelChanged: true }).why).toBe('the model changed')
  expect(warmDue(k, { ...base, notLastTouched: true }).why).toBe('you typed in another session on this account last')
  expect(warmDue({ ...k, sessions: 'all' }, { ...base, notLastTouched: true }).due).toBe(true)
  expect(warmDue(k, { ...base, leased: true }).why).toBe('another session on this account is re-reading')
  expect(warmDue(k, { ...base, leaseUnknown: true }).code).toBe('unsure')
  expect(warmDue(k, { ...base, leaseUnknown: true }).why).toMatch(/lock file can't be read/)
  expect(parseGuard({ keep_warm: { sessions: 'all' } }).keepWarm?.sessions).toBe('all')
})

test('0.7.1: a simulated reading replaces one window for the guard alone, for a while', () => {
  const f = facts(60)
  const sim = simulated(f, { window: '5h', used: 96, until: TUE_10_KL + 60_000 })
  expect(sim.windows['5h']?.left).toBe(4)
  expect(sim.windows['5h']?.resetsAt).toBe(f.windows['5h']?.resetsAt)
  expect(evaluate(RULES, sim).stop?.rule.id).toBe('r2')
  expect(simulated(f, { window: '5h', used: 96, until: TUE_10_KL - 1 })).toBe(f)
  const none = simulated({ nowMs: TUE_10_KL, windows: {} }, { window: 'week', used: 90, until: TUE_10_KL + 1 })
  expect(none.windows.week).toEqual({ left: 10, resetsAt: Math.floor(TUE_10_KL / 1000) + 7200 })
})

// Off switches: an account held outright, whatever its readings, until a time.
const OFF = parseGuard({
  groups: { team: ['team@'] },
  rules: [{ left: 10, stop: true, groups: ['team'] }],
  off: [
    { accounts: ['shared@example.com'], until: '2026-11-03T01:00:00Z', why: 'reserved for the team' },
    { groups: ['team'], until: '2026-10-19T00:00:00Z' },
  ],
})

test('off: an entry parses into a stop that ends turns, and a malformed one is said, not guessed', () => {
  expect(OFF.errors).toEqual([])
  expect(OFF.rules.map(r => r.id)).toEqual(['off0', 'off1', 'r0'])
  expect(OFF.rules[0]).toMatchObject({ stop: true, endTurn: true, accounts: ['shared@example.com'], off: { until: Date.parse('2026-11-03T01:00:00Z'), why: 'reserved for the team' } })
  expect(parseGuard({ off: [{ accounts: ['a@'], end_turn: false }] }).rules[0]?.endTurn).toBeUndefined()
  const bad = parseGuard({ off: [{ until: '2026-11-03' }, { accounts: ['a@'], until: 'soon' }, { accounts: ['a@'], why: '' }, 'a@', { groups: ['nope'] }] })
  expect(bad.rules).toEqual([])
  expect(bad.errors).toEqual([
    'off 1: name "accounts" or "groups": an off switch never covers every account',
    'off 2: "until" is a time such as "2026-11-16T09:00:00+08:00"',
    'off 3: "why" is a few words, such as "reserved for the team"',
    'off 4: an object such as {"accounts": ["team@"], "until": "2026-11-16T09:00:00+08:00"}',
    'off 5: no group named "nope" in "guard.groups"',
  ])
  // Without an off entry nothing is switched off.
  expect(evaluate(parseGuard({ rules: [] }), facts(90, { account: 'shared@example.com' })).stop).toBeUndefined()
})

test('off: holds the named account with no reading at all, only until its time, and over any threshold', () => {
  const none: Facts = { nowMs: TUE_10_KL, account: 'shared@example.com', windows: {} }
  const v = evaluate(OFF, none)
  expect(v.stop?.rule.id).toBe('off0')
  expect(v.end?.rule.id).toBe('off0')
  expect(liftsAt(v.stop!, TUE_10_KL)).toBe(Date.parse('2026-11-03T01:00:00Z'))
  expect(evaluate(OFF, facts(90, { account: 'other@example.com' })).stop).toBeUndefined()
  expect(evaluate(OFF, { ...none, nowMs: Date.parse('2026-11-03T01:00:00Z') }).stop).toBeUndefined()
  // A past time switches nothing off; the team's threshold still applies on its own.
  expect(evaluate(OFF, facts(90, { account: 'team@example.com' })).stop).toBeUndefined()
  expect(evaluate(OFF, facts(5, { account: 'team@example.com' })).stop?.rule.id).toBe('r0')
  // On an account both switched off and under a threshold, the switch is the reason.
  const both = parseGuard({ rules: [{ left: 10, stop: true }], off: [{ accounts: ['shared@'] }] })
  expect(evaluate(both, facts(3, { account: 'shared@example.com' })).stop?.rule.id).toBe('off0')
  expect(liftsAt(evaluate(both, facts(3, { account: 'shared@example.com' })).stop!, TUE_10_KL)).toBeUndefined()
  // Even when a weekly threshold has less left than the switched-off account's 5-hour reading.
  const week = parseGuard({ rules: [{ window: 'week', left: 10, stop: true }], off: [{ accounts: ['shared@'] }] })
  expect(evaluate(week, facts(70, { account: 'shared@example.com', week: 3 })).stop?.rule.id).toBe('off0')
})

test('off: said in the refusal, on line 2, in the toast, in why, and in the rule list', () => {
  const v = evaluate(OFF, facts(70, { account: 'shared@example.com' }))
  const text = stopText(v.stop!, TUE_10_KL, 480, false, { account: 'shared@example.com' })
  expect(text).toBe('g-line held this: shared@example.com is switched off: reserved for the team. It comes back on 3 Nov 09:00. Enter again sends it anyway.')
  expect(stopText(evaluate(parseGuard({ off: [{ accounts: ['shared@'] }] }), facts(70, { account: 'shared@example.com' })).stop!, TUE_10_KL, 0))
    .toBe('g-line held this: this account is switched off. It stays off until the switch is turned back on. Enter again sends it anyway.')
  expect(guardForms(v, undefined, '3 Nov')?.forms).toEqual(['guard: account off till 3 Nov, reserved for the team', 'guard: account off till 3 Nov', 'account off'])
  expect(changeText(undefined, v)).toBe('◆ guard · account switched off: reserved for the team')
  expect(endText(v.end!, TUE_10_KL, 480)).toContain('this account is switched off: reserved for the team.')
  expect(ruleText(OFF.rules[0]!)).toBe('accounts "shared@example.com": switched off until 2026-11-03 01:00 UTC (reserved for the team), running turns end')
  const why = whyLines(OFF, { ...facts(70, { account: 'shared@example.com' }), offsetMinutes: 480 }, v)
  expect(why).toContain('accounts "shared@example.com": switched off until 2026-11-03 01:00 UTC (reserved for the team), running turns end: in force.')
  expect(why).toContain('group team: switched off until 2026-10-19 00:00 UTC, running turns end: its time has passed.')
  expect(why.at(-1)).toBe('Held: this account is switched off (reserved for the team). It comes back on 3 Nov 09:00.')
})

test('off: a switched-off account is neither re-read nor compacted', () => {
  const k = RULES.keepWarm
  const base: WarmFacts = { now: 10_000 + 46 * 60, lastAt: 10_000, ttl: '1h', prefix: 120_000, compacted: false, compactionCovers: false,
    done: 0, thisHour: 0, fiveHourLeft: 60, stopped: true, liftsIn: 600, busy: false, jitter: 0 }
  expect(warmDue(k, base).due).toBe(true)
  const off = warmDue(k, { ...base, switchedOff: true })
  expect(off).toEqual({ due: false, why: 'this account is switched off', code: 'switched-off' })
  expect(WARM_MISS['switched-off']).toBe('account switched off')
  expect(compactDue({ ...k!, compact: true }, off.code, 46 * 60, 0, 60)).toBe(false)
})

test('0.25.0: the guard spells a span exactly as line 2 does (guard.ts imports nothing, so it keeps its own copy)', () => {
  for (const seconds of [0, 59, 60, 61, 3599, 3600, 3660, 8 * 3600 + 45 * 60, 86_399, 86_400, 90_061, 4 * 86_400 + 10 * 3600 + 5, 9 * 86_400]) {
    expect(span(seconds)).toBe(duration(seconds))
  }
})

// Windows (0.28): an off switch with a start, an end and hours of the week in a zone. The cases are
// a file any other reader of the same policy can run too, so two readers can't drift.
import corpus from './fixtures/off-windows'

type WindowCase = { name: string; policy: string; account: string; now: string; held: boolean; lift: string | null; why?: string }

test('windows: every case in the shared corpus is held, or not, with the lift it names', () => {
  const policies = corpus.policies as Record<string, unknown>
  for (const c of corpus.cases as WindowCase[]) {
    const guard = parseGuard(policies[c.policy])
    expect(guard.errors, c.name).toEqual([])
    const nowMs = Date.parse(c.now)
    // A box in Berlin: the entry's own zone decides, never the machine's.
    const v = evaluate(guard, { nowMs, account: c.account, windows: {}, offsetMinutes: 60 })
    expect(Boolean(v.stop?.rule.off), c.name).toBe(c.held)
    const lift = v.stop ? liftsAt(v.stop, nowMs, 60) : undefined
    expect(lift === undefined ? null : new Date(lift).toISOString().replace('.000Z', 'Z'), c.name).toBe(c.lift)
    if (c.why !== undefined) expect(v.stop?.rule.off?.why, c.name).toBe(c.why)
  }
  expect((corpus.cases as WindowCase[]).length).toBeGreaterThanOrEqual(30)
})

const WINDOW = {
  windows: [{
    accounts: ['programmes@example.com'], from: '2026-11-30T00:00:00+08:00', until: '2026-12-05T00:00:00+08:00',
    hours: '14:00-18:00 mon-fri', tz: 'Asia/Kuala_Lumpur', why: 'kept for the programme team', end_turn: false,
  }],
}
// Monday 30 Nov 2026, 15:00 in Kuala Lumpur.
const MON_15_KL = Date.parse('2026-11-30T07:00:00Z')

test('windows: parsed with the off parser, after the plain switches, and a running turn finishes when the entry says so', () => {
  const g = parseGuard({ ...WINDOW, off: [{ accounts: ['web@'] }], rules: [{ left: 10, stop: true }] })
  expect(g.errors).toEqual([])
  expect(g.rules.map(r => r.id)).toEqual(['off0', 'win0', 'r0'])
  expect(g.rules[1]).toMatchObject({
    stop: true, accounts: ['programmes@example.com'], tz: 'Asia/Kuala_Lumpur', hours: { from: 840, to: 1080, days: [1, 2, 3, 4, 5] },
    off: { from: Date.parse('2026-11-29T16:00:00Z'), until: Date.parse('2026-12-04T16:00:00Z'), why: 'kept for the programme team' },
  })
  expect(g.rules[1]?.endTurn).toBeUndefined()
  const v = evaluate(g, { nowMs: MON_15_KL, account: 'programmes@example.com', windows: {} })
  expect(v.stop?.rule.id).toBe('win0')
  expect(v.end).toBeUndefined()
  // The same fields in `off` read the same way.
  expect(parseGuard({ off: WINDOW.windows }).rules[0]).toMatchObject({ id: 'off0', hours: { from: 840, to: 1080 }, off: { from: Date.parse('2026-11-29T16:00:00Z') } })
  // A malformed window is left out whole and said: a half-read one would hold the seat all day.
  const bad = parseGuard({ windows: [
    { accounts: ['a@'], hours: 'afternoons' }, { accounts: ['a@'], tz: 'Mars/Olympus' }, { accounts: ['a@'], from: 'monday' },
    { accounts: ['a@'], from: '2026-12-05T00:00:00Z', until: '2026-12-01T00:00:00Z' }, { hours: '14:00-18:00' },
  ] })
  expect(bad.rules).toEqual([])
  expect(bad.errors).toEqual([
    'window 1: "hours" is like "14:00-18:00 mon-fri"',
    'window 2: unknown time zone "Mars/Olympus"',
    'window 3: "from" is a time such as "2026-11-16T09:00:00+08:00"',
    'window 4: "from" comes before "until"',
    'window 5: name "accounts" or "groups": an off switch never covers every account',
  ])
})

test('windows: said with the end of today\'s hours, and in the rule list with its start, end and hours', () => {
  const g = parseGuard(WINDOW)
  const f: Facts = { nowMs: MON_15_KL, account: 'programmes@example.com', windows: {}, offsetMinutes: 60 }
  const v = evaluate(g, f)
  // Read in Berlin (UTC+1): 18:00 in Kuala Lumpur is 11:00 there.
  expect(stopText(v.stop!, MON_15_KL, 60, false, { account: 'programmes@example.com' }))
    .toBe('g-line held this: programmes@example.com is switched off: kept for the programme team. It comes back on 30 Nov 11:00. Enter again sends it anyway.')
  const text = 'accounts "programmes@example.com": switched off from 2026-11-29 16:00 UTC until 2026-12-04 16:00 UTC, Mon-Fri 14:00-18:00 Kuala Lumpur time (kept for the programme team)'
  expect(ruleText(g.rules[0]!)).toBe(text)
  const why = whyLines(g, f, v)
  expect(why).toContain(`${text}: in force.`)
  expect(why.at(-1)).toBe('Held: this account is switched off (kept for the programme team). It comes back on 30 Nov 11:00.')
  const before = { ...f, nowMs: Date.parse('2026-11-27T07:00:00Z') }
  expect(whyLines(g, before, evaluate(g, before))).toContain(`${text}: not started yet.`)
  const evening = { ...f, nowMs: Date.parse('2026-11-30T12:00:00Z') }
  expect(whyLines(g, evening, evaluate(g, evening))).toContain(`${text}: not this account or outside its hours.`)
  const after = { ...f, nowMs: Date.parse('2026-12-07T07:00:00Z') }
  expect(whyLines(g, after, evaluate(g, after))).toContain(`${text}: its time has passed.`)
})

// ------------------------------------------------------------------ 0.29

test('0.29: a reset that moves a second keeps a rule in force and a held prompt\'s epoch; a minute and more is a new window', () => {
  expect(sameWindow(null, null)).toBe(true)
  expect(sameWindow(undefined, undefined)).toBe(true)
  expect(sameWindow(null, 100)).toBe(false)
  expect(sameWindow(100, 160)).toBe(true)
  expect(sameWindow(100, 161)).toBe(false)
  const g = parseGuard({ rules: [{ window: 'week', left: 10, stop: true }] })
  const R = Math.floor(TUE_10_KL / 1000) + 4 * 86_400
  const at = (left: number, resetsAt: number): Facts => ({ nowMs: TUE_10_KL, account: 'team@example.com', windows: { week: { left, resetsAt } } })
  const held = evaluate(g, at(9, R))
  expect(held.stop?.rule.id).toBe('r0')
  // 11% is inside the 2-point margin: the rule holds on, though the reset now reads a second later.
  const moved = evaluate(g, at(11, R + 1), held.active)
  expect(moved.stop?.rule.id).toBe('r0')
  expect(moved.active.r0).toBe(R)
  expect(epochOf('team@example.com', moved.stop)).toBe(epochOf('team@example.com', held.stop))
  // 61 seconds off is another window: the rule starts over, and 11% is past its threshold.
  expect(evaluate(g, at(11, R + 61), held.active).stop).toBeUndefined()
  // Small moves don't add up: the reset the rule began in stands, so a drift past a minute from it is a new window.
  let active = held.active
  for (const step of [1, 30, 59]) {
    const v = evaluate(g, at(11, R + step), active)
    expect(v.stop).toBeDefined()
    active = v.active
  }
  expect(active.r0).toBe(R)
  expect(evaluate(g, at(11, R + 90), active).stop).toBeUndefined()
  // stableResets keeps the earlier reset while the new one is within a minute, so an epoch made without `before` matches too.
  const prev: Facts['windows'] = { week: { left: 9, resetsAt: R }, '5h': { left: 50, resetsAt: R - 86_000 } }
  const steady = stableResets(prev, { week: { left: 9, resetsAt: R + 1 }, '5h': { left: 50 } })
  expect(steady.week?.resetsAt).toBe(R)
  expect(steady['5h']).toEqual({ left: 50 })
  expect(stableResets(prev, { week: { left: 9, resetsAt: R + 61 } }).week?.resetsAt).toBe(R + 61)
  expect(stableResets(undefined, { week: { left: 9, resetsAt: R + 1 } }).week?.resetsAt).toBe(R + 1)
  const fresh = evaluate(g, { ...at(9, R), windows: steady })
  expect(epochOf('team@example.com', fresh.stop)).toBe(epochOf('team@example.com', held.stop))
})

test('0.29: an account is matched by its whole name, in any case, on the address and not its note', () => {
  const g = parseGuard({
    groups: { mine: ['me@', 'not logged in'], team: ['team@'], domain: ['@corp.example'] },
    rules: [{ accounts: ['team@example.com'], left: 10, stop: true }, { except_accounts: ['me@'], left: 20, effort: 'medium' }],
    off: [{ accounts: ['lab@example.com'], why: 'reserved for the team' }],
  })
  expect(g.errors).toEqual([])
  expect(groupOf(g.groups, 'acme@corp.com')?.name).toBe('other')
  expect(groupOf(g.groups, 'me@example.com')?.name).toBe('mine')
  expect(groupOf(g.groups, 'account me@example.com (via my-accounts)')?.name).toBe('mine')
  expect(groupOf(g.groups, 'not logged in')?.name).toBe('mine')
  expect(groupOf(g.groups, 'steam@valve.com')?.name).toBe('other')
  expect(groupOf(g.groups, 'team@anything.tld')?.name).toBe('team')
  expect(groupOf(g.groups, 'TEAM@Example.com')?.name).toBe('team')
  expect(groupOf(g.groups, 'ops@corp.example')?.name).toBe('domain')
  expect(groupOf(g.groups, 'ops@corp.example.net')?.name).toBe('other')
  // The note in brackets is not the account: a word in it picks nothing.
  expect(groupOf(g.groups, 'solo@example.com (shared with me@)')?.name).toBe('other')
  expect(groupOf(g.groups, '')).toBeUndefined()
  expect(accountMatches('Team@Example.com', 'team@example.com')).toBe(true)
  expect(accountMatches('account team@example.com (82% left)', 'team@example.com')).toBe(true)
  expect(accountMatches('lab@example.com.au', 'lab@example.com')).toBe(false)
  expect(accountMatches('o\'brien.lab@example.com', 'lab@example.com')).toBe(false)
  expect(accountMatches('x <lab@example.com>', 'lab@example.com')).toBe(true)
  // An off switch for one address leaves an address that merely ends with it alone.
  const off = (account: string) => evaluate(g, { nowMs: TUE_10_KL, account, windows: {} }).stop?.rule.id
  expect(off('collab@example.com')).toBeUndefined()
  expect(off('matlab@example.com')).toBeUndefined()
  expect(off('lab@example.com')).toBe('off0')
  expect(off('Lab@Example.com')).toBe('off0')
  // A rule's accounts and except_accounts read the same way.
  const f = (account: string) => ({ ...facts(5), account })
  expect(inScope(g, g.rules[1]!, f('account Team@Example.com (via my-accounts)'))).toBe(true)
  expect(inScope(g, g.rules[1]!, f('myteam@example.com'))).toBe(false)
  expect(inScope(g, g.rules[2]!, f('acme@corp.com'))).toBe(true)
  expect(inScope(g, g.rules[2]!, f('me@example.com'))).toBe(false)
})

test('0.29: a stop that waits near the reset (unless_reset_within) says it lifts that long before the reset', () => {
  const g = parseGuard({ groups: { team: ['team@'] }, rules: [{ groups: ['team', 'other'], window: 'week', left: 10, stop: true, end_turn: true, unless_reset_within: '72h' }] })
  // Tue 1 Dec 2026, 12:00 in Kuala Lumpur; 8% of the week left, which resets in 5 days.
  const now = Date.parse('2026-12-01T04:00:00Z')
  const reset = now / 1000 + 5 * 86_400
  const f: Facts = { nowMs: now, account: 'team@example.com', offsetMinutes: 480, windows: { week: { left: 8, resetsAt: reset } } }
  const v = evaluate(g, f)
  expect(v.stop?.rule.id).toBe('r0')
  const lift = liftsAt(v.stop!, now, 480)
  expect(lift).toBe(now + 48 * 3_600_000)
  // It does let go then: 72 hours before the reset the rule waits.
  expect(evaluate(g, { ...f, nowMs: lift! }, v.active).stop).toBeUndefined()
  expect(evaluate(g, { ...f, nowMs: lift! - 60_000 }, v.active).stop).toBeDefined()
  expect(stopText(v.stop!, now, 480, false, { account: 'team@example.com' }))
    .toBe('g-line held this: team@example.com has 8% of its weekly window left; g-line keeps the last 10% for the team group. Lifts at Thu 12:00, in 2d. Enter again sends it anyway.')
  // Without it, the reset is the lift.
  const plain = parseGuard({ rules: [{ window: 'week', left: 10, stop: true }] })
  expect(liftsAt(evaluate(plain, f).stop!, now, 480)).toBe(reset * 1000)
})

test('0.29: a queued prompt is promised a warm cache only when the bridges can reach the lift', () => {
  const now = 1_000_000
  expect(queueCache(now + 3000, now + 1000, 30)).toBe('warm')
  expect(queueCache(now + 600, now + 3600, 30)).toBe('bridge')
  expect(queueCache(now + 600, now + 600 + BRIDGE_REACH, 30)).toBe('bridge')
  expect(queueCache(now + 600, now + 601 + BRIDGE_REACH, 30)).toBe('cold')
  // A weekly hold days away is beyond any two re-reads.
  expect(queueCache(now + 600, now + 4 * 86_400, 30)).toBe('cold')
  // No room in the window, or a cache too small to bridge: cold.
  expect(queueCache(now + 600, now + 3600, 1)).toBe('cold')
  expect(queueCache(now + 600, now + 3600, 30, 10_000)).toBe('cold')
  expect(queueCache(undefined, now + 3600, 30)).toBeUndefined()
  expect(queueCache(now + 600, undefined, 30)).toBeUndefined()
})

// The owner's keep-warm: 45 minutes, three re-reads, every session.
const KW = parseGuard({ keep_warm: { after: '45m', max: 3, min_context: '30k', min_left: 20, sessions: 'all', per_hour: 12 } }).keepWarm as KeepWarm

/**
 * An idle stretch, beat by beat, as the mod runs it: keep-warm re-reads, holds Claude Code's
 * one idle-compaction try off while it holds the cache, hands over, and compacts as the
 * fallback. Claude Code tries its compaction once, IDLE_COMPACTION_AT after the answer.
 */
function stretch(k: KeepWarm, o: { jitter?: number; prefix?: number; autoCompactAt?: number; typedElsewhereAt?: number; failsFrom?: number } = {}): string[] {
  const jitter = o.jitter ?? 90
  const answered = 60
  const out: string[] = []
  const min = (t: number) => `${Math.round(t / 6) / 10}m`
  let lastAt = 0
  let done = 0
  let failures = 0
  let rested: WarmCode | undefined
  let heldThrough: number | undefined
  let ccTried = false
  for (let t = 0; t <= 4 * 3600; t += 15) {
    if (!ccTried && t >= IDLE_COMPACTION_AT + answered) {
      ccTried = true
      if (heldThrough !== undefined && heldThrough >= t) out.push(`claude code deferred ${min(t)}`)
      else return [...out, `claude code compacts ${min(t)}`]
    }
    const f: WarmFacts = { now: t, lastAt, ttl: '1h', prefix: o.prefix ?? 875_000, compacted: false, compactionCovers: false, done, thisHour: 0,
      fiveHourLeft: 66, stopped: false, busy: false, jitter, notLastTouched: o.typedElsewhereAt !== undefined && t >= o.typedElsewhereAt,
      ...(o.autoCompactAt !== undefined ? { autoCompactAt: o.autoCompactAt } : {}) }
    const due = rested ? { due: false, code: rested } : warmDue(k, f)
    if (deferDue(k, { code: due.code, done, resting: rested !== undefined, off: false })) heldThrough = t + 120
    if (due.due) {
      if (o.failsFrom !== undefined && done >= o.failsFrom) {
        failures += 1
        if (failures >= 3) rested = 'failed'
        continue
      }
      done += 1
      lastAt = t
      out.push(`re-read ${done} ${min(t)}`)
      continue
    }
    const handedFor = Math.max(0, idleCompactionDue(answered) - t)
    const owed = deferralOwed(heldThrough, 0, answered)
    if (compactDue(k, due.code, t - lastAt, jitter, 66, handedFor, owed)) return [...out, `g-line compacts ${min(t)} (${due.code})`]
    if (t - lastAt > 3600) return [...out, `cache lapsed ${min(lastAt + 3600)} (${due.code})`]
  }
  return [...out, 'still idle']
}

test('0.29: deferDue holds Claude Code\'s idle compaction off only while keep-warm will re-read again or compact', () => {
  const on = { code: 'early' as WarmCode, done: 1, resting: false, off: false }
  expect(deferDue(KW, on)).toBe(true)
  expect(deferDue(KW, { ...on, code: 'idle' })).toBe(true)
  expect(deferDue(KW, { ...on, code: 'leased' })).toBe(true)
  // Nothing without keep_warm, or with keep-warm that never compacts.
  expect(deferDue(undefined, on)).toBe(false)
  expect(deferDue(parseGuard({ rules: [] }).keepWarm, on)).toBe(false)
  expect(deferDue({ ...KW, compact: false }, on)).toBe(false)
  // Not before the first re-read, nor after the last one, nor once the stretch rested or keep-warm stopped.
  expect(deferDue(KW, { ...on, done: 0 })).toBe(false)
  expect(deferDue(KW, { ...on, done: 3 })).toBe(false)
  expect(deferDue(KW, { ...on, resting: true })).toBe(false)
  expect(deferDue(KW, { ...on, off: true })).toBe(false)
  for (const code of ['max', 'held', 'five-hour', 'hourly', 'not-last', 'near-full', 'busy', 'switched-off'] as const) expect(deferDue(KW, { ...on, code })).toBe(false)
  // Owed: the hold file reached the point Claude Code tries its compaction (IDLE_COMPACTION_AT after the answer).
  expect(deferralOwed(1000 + 60 + IDLE_COMPACTION_AT, 1000, 60)).toBe(true)
  expect(deferralOwed(1000 + 59 + IDLE_COMPACTION_AT, 1000, 60)).toBe(false)
  expect(deferralOwed(undefined, 1000, 60)).toBe(false)
  expect(deferralOwed(undefined, undefined, 60, true)).toBe(true)
})

test('0.29: a stretch that deferred Claude Code\'s compaction owes one: another session typed in, or failed re-reads', () => {
  const idle = 46 * 60
  for (const code of ['not-last', 'failed'] as const) {
    expect(compactDue(KW, code, idle, 0, 60)).toBe(false)
    expect(compactDue(KW, code, idle, 0, 60, 0, true)).toBe(true)
    expect(compactDue(KW, code, idle, 0, 60, 120, true)).toBe(false)
    expect(compactDue(KW, code, idle, 0, 0, 0, true)).toBe(false)
  }
  // Another session's lease: only once it has outlasted this one's chance to re-read.
  expect(compactDue(KW, 'leased', idle, 0, 60, 0, true)).toBe(false)
  expect(compactDue(KW, 'leased', 56 * 60, 0, 60, 0, true)).toBe(true)
  expect(compactDue(KW, 'leased', 56 * 60, 0, 60, 0, false)).toBe(false)
  // Esc, a model or account change, a switched-off account: never.
  for (const code of ['esc', 'model', 'account', 'switched-off'] as const) expect(compactDue(KW, code, idle, 0, 60, 0, true)).toBe(false)
  // As a stretch: before 0.29 the cache of a conversation typed away from lapsed after the deferral.
  expect(stretch({ ...KW, sessions: 'last' }, { typedElsewhereAt: 3600 })).toEqual([
    're-read 1 46.5m', 'claude code deferred 55m', 'g-line compacts 93m (not-last)',
  ])
  expect(stretch(KW, { failsFrom: 1 })).toEqual([
    're-read 1 46.5m', 'claude code deferred 55m', 'g-line compacts 100.8m (failed)',
  ])
})

test('0.29: later re-reads wait until the cache is near lapsing, so three cover more idle time; the first still beats Claude Code', () => {
  expect(warmWait(KW, 0, 90)).toBe(45 * 60 + 90)
  expect(warmWait(KW, 1, 90)).toBe(3600 - 120 - 180 - 90)
  expect(warmWait({ ...KW, after: 55 * 60 }, 2, 0)).toBe(3600 - 120 - 180)
  expect(warmWait({ ...KW, after: 10 * 60 }, 1, 0)).toBe(3600 - 120 - 180)
  const s = stretch(KW)
  expect(s).toEqual(['re-read 1 46.5m', 'claude code deferred 55m', 're-read 2 100m', 're-read 3 153.5m', 'g-line compacts 200m (max)'])
  // The first lands before Claude Code's idle-compaction point, so it can be held off.
  expect(46.5 * 60).toBeLessThan(IDLE_COMPACTION_AT)
  // Three re-reads now keep the cache to 213.5m idle; at 45-minute steps they kept it to 199.5m.
  const lastReRead = 153.5 * 60
  expect(lastReRead + 3600).toBeGreaterThan(3 * (45 * 60 + 90) + 3600)
  const base: WarmFacts = { now: 10_000 + 50 * 60, lastAt: 10_000, ttl: '1h', prefix: 120_000, compacted: false, compactionCovers: false,
    done: 1, thisHour: 0, fiveHourLeft: 60, stopped: false, busy: false, jitter: 0 }
  expect(warmDue(KW, base).code).toBe('early')
  expect(warmDue(KW, { ...base, now: 10_000 + 55 * 60 }).due).toBe(true)
  expect(warmDue(KW, { ...base, done: 0 }).due).toBe(true)
})

test('0.29: near its auto-compact point a conversation is not re-read or deferred: handed to Claude Code, then compacted', () => {
  const base: WarmFacts = { now: 46 * 60, lastAt: 0, ttl: '1h', prefix: 875_000, compacted: false, compactionCovers: false,
    done: 0, thisHour: 0, fiveHourLeft: 66, stopped: false, busy: false, jitter: 0, autoCompactAt: 967_000 }
  const near = warmDue(KW, base)
  expect(near).toEqual({ due: false, code: 'near-full', why: 'the conversation is close to compacting anyway' })
  expect(WARM_MISS['near-full']).toBe('close to compacting anyway')
  expect(deferDue(KW, { code: near.code, done: 1, resting: false, off: false })).toBe(false)
  // Claude Code's own idle compaction may still come: handed on; past its point, g-line compacts.
  expect(compactDue(KW, near.code, 46 * 60, 0, 66, 600)).toBe(false)
  expect(compactDue(KW, near.code, 57 * 60, 0, 66, 0)).toBe(true)
  // Claude Code's context figure counts too, the larger of the two.
  expect(warmDue(KW, { ...base, prefix: 700_000, contextTokens: 800_000 }).code).toBe('near-full')
  // 500k of the same threshold, or no threshold known: as before.
  expect(warmDue(KW, { ...base, prefix: 500_000 }).due).toBe(true)
  expect(warmDue(KW, { ...base, autoCompactAt: undefined }).due).toBe(true)
  // With `compact: false` nothing would stand in for the re-reads, so they come as they did:
  // standing aside there would let the whole cache lapse.
  expect(warmDue({ ...KW, compact: false }, base).due).toBe(true)
  // And `near_full: false` keeps a nearly full conversation warm like any other.
  expect(warmDue({ ...KW, nearFull: false }, base).due).toBe(true)
  expect(parseGuard({ keep_warm: { near_full: false } }).keepWarm?.nearFull).toBe(false)
  expect(parseGuard({ keep_warm: true }).keepWarm?.nearFull).toBe(true)
  // As a stretch: no re-read, Claude Code's own compaction runs at its point, nothing deferred.
  expect(stretch(KW, { autoCompactAt: 967_000 })).toEqual(['claude code compacts 55m'])
  expect(stretch(KW, { autoCompactAt: 967_000, prefix: 500_000 })[0]).toBe('re-read 1 46.5m')
})

test('0.29.1: an effort rule applies on the models that keep their cache across an effort change, the current ones included', () => {
  // The list named the one release it was written against: Fable 5.2 fell outside it, and an effort
  // rule then waited for a cold cache that a busy or kept-warm session never has.
  for (const id of ['claude-fable-5-1', 'claude-fable-5-2', 'claude-fable-5-2[1m]', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5',
    'claude-mythos-5-1', 'claude-opus-5-6', 'claude-opus-5-6[1m]', 'claude-sonnet-5-6', 'claude-fable-6', 'claude-opus-6-1']) expect(effortKeepsCache(id, {})).toBe(true)
  for (const id of ['claude-opus-5', 'claude-sonnet-5-20260901', 'claude-haiku-4-5', 'gpt-oss', undefined]) expect(effortKeepsCache(id, {})).toBe(false)
  // Another provider, or experimental betas off: never assumed.
  expect(effortKeepsCache('claude-fable-5-2', { bedrock: true })).toBe(false)
  expect(effortKeepsCache('claude-fable-5-2', { noBetas: true })).toBe(false)
})

test('0.29.1: a week that is used up gets no re-read; one with anything left, or unknown, does', () => {
  const base: WarmFacts = { now: 46 * 60, lastAt: 0, ttl: '1h', prefix: 200_000, compacted: false, compactionCovers: false,
    done: 0, thisHour: 0, fiveHourLeft: 66, stopped: false, busy: false, jitter: 0 }
  expect(warmDue(KW, { ...base, weekLeft: 0 })).toEqual({ due: false, code: 'week', why: 'the week is used up' })
  expect(warmDue(KW, { ...base, weekLeft: 2 }).due).toBe(true)
  expect(warmDue(KW, base).due).toBe(true)
  // Nothing stands in for it: with the week gone a compaction couldn't run either.
  expect(OUT_OF_REREADS.includes('week')).toBe(false)
  expect(WARM_MISS.week).toBe('the week was used up')
})

test('0.30: a held prompt\'s bridge keeps to keep-warm\'s limits: its 5-hour floor, its hourly count and a used-up week', () => {
  const f = { now: 1000, expiresAt: 1100, sendAt: 5000, left: 50, bridges: 0, prefix: 100_000 }
  const k = { minLeft: 20, perHour: 6 }
  expect(bridgeDue(f)).toBe(true)
  expect(bridgeDue({ ...f, fiveHourLeft: 50, weekLeft: 40, thisHour: 5 }, k)).toBe(true)
  expect(bridgeDue({ ...f, fiveHourLeft: 10 }, k)).toBe(false)
  expect(bridgeDue({ ...f, fiveHourLeft: Number.NaN }, k)).toBe(false)
  expect(bridgeDue({ ...f, thisHour: 6 }, k)).toBe(false)
  expect(bridgeDue({ ...f, weekLeft: 0 }, k)).toBe(false)
})

test('0.30.1: the fallback compaction is a request too: none from a used-up week', () => {
  const k = parseGuard({ keep_warm: true }).keepWarm
  expect(compactDue(k, 'max', 50 * 60, 0, 60)).toBe(true)
  expect(compactDue(k, 'max', 50 * 60, 0, 60, 0, false, 30)).toBe(true)
  expect(compactDue(k, 'max', 50 * 60, 0, 60, 0, false, 0)).toBe(false)
  expect(compactDue(k, 'near-full', 50 * 60, 0, 60, 0, false, 0)).toBe(false)
})

test('0.30: a lease is spelt as a lock file\'s link target, and read back only in that form', () => {
  expect(leaseText('session-1', 1_760_000_000_123.7)).toBe('session-1@1760000000123')
  expect(leaseOf('session-1@1760000000123\n')).toEqual({ holder: 'session-1', until: 1_760_000_000_123 })
  for (const bad of ['', 'session-1', '@123', 'a b@123', 'session-1@', 'session-1@12x', '../x@1']) expect(leaseOf(bad)).toBeUndefined()
  expect(leaseFile('lease:warm:me@example.com')).toBe('warm_me@example.com')
  expect(leaseFile('lease:resume:machine')).toBe('resume_machine')
  expect(leaseFile('lease:warm:../../etc')).not.toContain('/')
})
