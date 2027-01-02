import { expect, test } from 'claude-code/testing'

import { bankedSegment, folderName, mergeLimits, parseBanked, parseUsage, othersSegment, rosterOf, rosterRow, sameLimits, staleLimitsKeys, staleRosterKeys } from '../hooks/roster'
import { parseGuard, resumeAt } from '../hooks/guard'

const NOW = Date.parse('2026-10-21T06:00:00Z')

test('the roster: fresh, well-formed heartbeats only, newest first; one ten minutes old is cleared', () => {
  const entries = [
    { key: 's:a', value: { at: NOW - 5000, state: 'working', since: NOW - 180_000, ctx: 41, model: 'Opus 5.5', effort: 'high' } },
    { key: 's:b', value: { at: NOW - 1000, state: 'waiting', since: NOW - 90_000 } },
    { key: 's:quiet', value: { at: NOW - 75_000, state: 'idle' } },
    { key: 's:gone', value: { at: NOW - 120_000, state: 'idle' } },
    { key: 's:odd', value: { at: NOW, state: 'dancing' } },
    { key: 'd:2026-10-21:x', value: { at: NOW, state: 'idle' } },
    { key: 's:ancient', value: { at: NOW - 2 * 86_400_000, state: 'idle' } },
    { key: 's:ended', value: { at: NOW - 10 * 60_000, state: 'idle' } },
  ]
  expect(rosterOf(entries, NOW).map(e => e.id)).toEqual(['b', 'a', 'quiet'])
  expect(staleRosterKeys(entries, NOW)).toEqual(['s:ancient', 's:ended'])
})

test('a heartbeat carries the effort its last turn ran at, when it has run one', () => {
  const entries = [
    { key: 's:a', value: { at: NOW, state: 'working', since: NOW, model: 'Opus 5.5', effort: 'xhigh' } },
    { key: 's:b', value: { at: NOW - 1000, state: 'idle', since: NOW, model: 'Opus 5.5' } },
    { key: 's:c', value: { at: NOW - 2000, state: 'idle', since: NOW, effort: 7 } },
  ]
  expect(rosterOf(entries, NOW).map(e => e.effort)).toEqual(['xhigh', undefined, undefined])
  expect(rosterRow(rosterOf(entries, NOW)[0]!, NOW, false)).toBe('working <1m · Opus 5.5 xhigh')
})

test('line 2 says others only when there are some, and which wait on you', () => {
  expect(othersSegment([])).toBeUndefined()
  const idle = { id: 'a', at: NOW, state: 'idle' as const, since: NOW }
  expect(othersSegment([idle])).toEqual({ key: 'others', priority: 30, forms: ['1 other'] })
  expect(othersSegment([idle, { ...idle, id: 'b', state: 'waiting' }])).toEqual({ key: 'others', priority: 38, tone: 'warn', keep: 1, forms: ['2 others · 1 waiting', '1 waiting'] })
})

test('with names, line 2 says which one waits, up to two of them, and the pane row starts with it', () => {
  const entries = [
    { key: 's:a', value: { at: NOW, state: 'waiting', since: NOW - 60_000, name: 'harbour' } },
    { key: 's:b', value: { at: NOW - 1, state: 'idle', since: NOW - 60_000, name: 'tides' } },
  ]
  const two = rosterOf(entries, NOW)
  expect(othersSegment(two)).toEqual({ key: 'others', priority: 38, tone: 'warn', keep: 1, forms: ['2 others · harbour waiting', 'harbour waiting', '1 waiting'] })
  expect(rosterRow(two[0]!, NOW, false)).toBe('harbour · waiting on you 1m')
  const asking = { id: 'c', at: NOW, state: 'waiting' as const, since: NOW }
  expect(othersSegment([...two, { ...asking, name: 'atlas' }])?.forms[0]).toBe('3 others · atlas, harbour waiting')
  // One without a name, or three: the count says it.
  expect(othersSegment([...two, asking])?.forms).toEqual(['3 others · 2 waiting', '2 waiting'])
  expect(othersSegment([two[0]!, { ...asking, name: 'x' }, { ...asking, name: 'y' }])?.forms).toEqual(['3 others · 3 waiting', '3 waiting'])
})

test('a folder\'s name is its last part, cleaned and cut', () => {
  expect(folderName('/work/harbour/')).toBe('harbour')
  expect(folderName('C:\\work\\tides')).toBe('tides')
  expect(folderName('/work/a\u001b[31mb')).toBe('a[31mb')
  expect(folderName('/work/' + 'x'.repeat(40))).toBe('x'.repeat(23) + '…')
  expect(folderName('/')).toBeUndefined()
  expect(folderName(undefined)).toBeUndefined()
})

test('a pane row: what it does and for how long, context, cache, model, account', () => {
  expect(rosterRow({ id: 'a', at: NOW, state: 'working', since: NOW - 180_000, ctx: 41.4, cacheUntil: NOW / 1000 + 2520, model: 'Opus 5.5', account: 'team@example.com' }, NOW, false))
    .toBe('working 3m · ctx 41% · cache ~42m · Opus 5.5 · team@example.com')
  expect(rosterRow({ id: 'b', at: NOW, state: 'waiting', since: NOW - 30_000, cacheUntil: NOW / 1000 - 10 }, NOW, true))
    .toBe('waiting on you <1m (this one) · cache cold')
})

test('resume: after the latest reset of every full window, plus the jitter; nothing when no window is full', () => {
  const s = Math.floor(NOW / 1000)
  expect(resumeAt([{ kind: 'five_hour', percentUsed: 100, resetsAt: s + 3600 }], NOW, 120)).toEqual({ at: (s + 3600 + 120) * 1000, window: '5h' })
  expect(resumeAt([{ kind: 'five_hour', percentUsed: 100, resetsAt: s + 3600 }, { kind: 'seven_day', percentUsed: 100, resetsAt: s + 86_400 }], NOW, 0))
    .toEqual({ at: (s + 86_400) * 1000, window: 'week' })
  expect(resumeAt([{ kind: 'five_hour', percentUsed: 97, resetsAt: s + 3600 }], NOW, 0)).toBeUndefined()
  expect(resumeAt([{ kind: 'five_hour', percentUsed: 100 }], NOW, 0)).toBeUndefined()
  expect(resumeAt([{ kind: 'five_hour', percentUsed: 100, resetsAt: s - 60 }], NOW, 0)).toBeUndefined()
  expect(parseGuard({ resume: true }).resume).toEqual({ text: 'continue', jitter: 300 })
  expect(parseGuard({ resume: { text: 'Carry on with the plan.', jitter: '2m' } }).resume).toEqual({ text: 'Carry on with the plan.', jitter: 120 })
  expect(parseGuard({}).resume).toBeUndefined()
})

test('sessions on one account share usage: the higher percent in the same window, the later window across a reset', async () => {
  const now = 1_000_000
  const own = [{ kind: 'five_hour', percentUsed: 84, resetsAt: now + 3600 }, { kind: 'seven_day', percentUsed: 29, resetsAt: now + 86_400 }]
  expect(mergeLimits(own, [{ kind: 'five_hour', percentUsed: 88, resetsAt: now + 3600.6 }], now))
    .toEqual([{ kind: 'five_hour', percentUsed: 88, resetsAt: now + 3600 }, own[1]])
  // A lower shared reading in the same window changes nothing; order doesn't matter.
  expect(mergeLimits(own, [{ kind: 'five_hour', percentUsed: 80, resetsAt: now + 3600 }], now)).toEqual(own)
  // After a reset the newer window wins; a shared window already past its reset is ignored.
  expect(mergeLimits(own, [{ kind: 'five_hour', percentUsed: 3, resetsAt: now + 5 * 3600 }], now)[0]?.percentUsed).toBe(3)
  expect(mergeLimits([{ kind: 'five_hour', percentUsed: 3, resetsAt: now + 5 * 3600 }], [{ kind: 'five_hour', percentUsed: 90, resetsAt: now - 10 }], now)[0]?.percentUsed).toBe(3)
  // Junk from the store is skipped; a window only the other session saw is taken.
  expect(mergeLimits(own, 'junk', now)).toEqual(own)
  expect(mergeLimits([], [{ kind: 'seven_day', percentUsed: 40, resetsAt: now + 100 }, { kind: 1 }], now)).toEqual([{ kind: 'seven_day', percentUsed: 40, resetsAt: now + 100 }])
})

test('in the same window the newest observation wins, so a stale or wrong figure heals', () => {
  const now = 1_000_000
  const w = now + 86_400
  // A newer, lower reading replaces an older, higher one: a figure that was wrong, or a reset given early.
  expect(mergeLimits([{ kind: 'seven_day', percentUsed: 21, resetsAt: w, at: now }], [{ kind: 'seven_day', percentUsed: 100, resetsAt: w, at: now - 3600 }], now))
    .toEqual([{ kind: 'seven_day', percentUsed: 21, resetsAt: w, at: now }])
  // A newer shared reading replaces this session's older one.
  expect(mergeLimits([{ kind: 'seven_day', percentUsed: 30, resetsAt: w, at: now - 600 }], [{ kind: 'seven_day', percentUsed: 33, resetsAt: w, at: now }], now))
    .toEqual([{ kind: 'seven_day', percentUsed: 33, resetsAt: w, at: now }])
  // A timed reading beats an untimed one from before 0.19.1, whichever side it's on.
  expect(mergeLimits([{ kind: 'seven_day', percentUsed: 21, resetsAt: w, at: now }], [{ kind: 'seven_day', percentUsed: 100, resetsAt: w }], now)[0]?.percentUsed).toBe(21)
  expect(mergeLimits([{ kind: 'seven_day', percentUsed: 100, resetsAt: w }], [{ kind: 'seven_day', percentUsed: 21, resetsAt: w, at: now }], now)[0]?.percentUsed).toBe(21)
  // The same time: the higher percent. A time that isn't a number counts as none.
  expect(mergeLimits([{ kind: 'five_hour', percentUsed: 10, resetsAt: w, at: now }], [{ kind: 'five_hour', percentUsed: 12, resetsAt: w, at: now }], now)[0]?.percentUsed).toBe(12)
  expect(mergeLimits([{ kind: 'seven_day', percentUsed: 21, resetsAt: w, at: now }], [{ kind: 'seven_day', percentUsed: 90, resetsAt: w, at: 'soon' }], now)[0]?.percentUsed).toBe(21)
})

test('parseUsage takes a window\'s observed_at; without one, or one from a wrong clock, its age is unknown', () => {
  const line = '{"seven_day":{"used_percentage":21,"resets_at":"2026-10-28T00:00:00Z","observed_at":"2026-10-26T02:56:48.625Z"}}'
  expect(parseUsage(line, Date.parse('2026-10-26T03:00:00Z') / 1000)).toEqual([{ kind: 'seven_day', percentUsed: 21,
    resetsAt: Date.parse('2026-10-28T00:00:00Z') / 1000, at: Math.floor(Date.parse('2026-10-26T02:56:48.625Z') / 1000), src: 'command' }])
  // The time the command ran says when it printed, not when the figure was measured.
  expect(parseUsage('{"seven_day":{"used_percentage":21,"resets_at":"2026-10-28T00:00:00Z"}}', 1234)?.[0]?.at).toBeUndefined()
  // A reading from more than five minutes ahead is a wrong clock, not a fresh figure.
  expect(parseUsage(line, Date.parse('2026-10-26T02:50:00Z') / 1000)?.[0]?.at).toBeUndefined()
  expect(parseUsage(line, Date.parse('2026-10-26T02:53:00Z') / 1000)?.[0]?.at).toBeUndefined()
})

test('parseUsage reads the first line as JSON and nothing else', () => {
  const line = '{"five_hour":{"used_percentage":42.5,"resets_at":"2026-10-23T12:00:00Z"},"seven_day":{"used_percentage":70,"resets_at":"2026-10-27T00:00:00Z"}}'
  expect(parseUsage(line + '\nignored')).toEqual([
    { kind: 'five_hour', percentUsed: 42.5, resetsAt: Date.parse('2026-10-23T12:00:00Z') / 1000, src: 'command' },
    { kind: 'seven_day', percentUsed: 70, resetsAt: Date.parse('2026-10-27T00:00:00Z') / 1000, src: 'command' },
  ])
  expect(parseUsage('not json')).toBeUndefined()
  expect(parseUsage('')).toBeUndefined()
  expect(parseUsage('{"five_hour":{"used_percentage":"9","resets_at":"2026-10-23T12:00:00Z"}}')).toBeUndefined()
  expect(parseUsage('{"five_hour":{"used_percentage":9,"resets_at":"soon"}}')).toBeUndefined()
  // A negative percent is a broken reading, not an empty window; past 100 reads full.
  expect(parseUsage('{"five_hour":{"used_percentage":-3,"resets_at":"2026-10-23T12:00:00Z"}}')).toBeUndefined()
  expect(parseUsage('{"five_hour":{"used_percentage":104,"resets_at":"2026-10-23T12:00:00Z"}}')?.[0]?.percentUsed).toBe(100)
})

test('mergeLimits takes a reading whole: its percent, time and source travel together', () => {
  const now = 1_800_000_000
  const w = now + 3600
  const mine = [{ kind: 'five_hour', percentUsed: 30, resetsAt: w, at: now - 600, src: 'engine' as const }]
  // A newer command reading wins, and says it came from the command; the reset first read stays.
  expect(mergeLimits(mine, [{ kind: 'five_hour', percentUsed: 33, resetsAt: w + 20, at: now - 60, src: 'command' }], now))
    .toEqual([{ kind: 'five_hour', percentUsed: 33, resetsAt: w, at: now - 60, src: 'command' }])
  // An older one leaves this session's own, source and all.
  expect(mergeLimits(mine, [{ kind: 'five_hour', percentUsed: 33, resetsAt: w, at: now - 900, src: 'command' }], now)).toEqual(mine)
  // An unknown source is dropped from the reading, not trusted.
  expect(mergeLimits([], [{ kind: 'five_hour', percentUsed: 5, resetsAt: w, at: now, src: 'oracle' }], now))
    .toEqual([{ kind: 'five_hour', percentUsed: 5, resetsAt: w, at: now }])
  // The same reading any order: whoever writes last, sessions agree.
  const a = { kind: 'seven_day', percentUsed: 40, resetsAt: w, at: now - 30, src: 'engine' as const }
  const b = { kind: 'seven_day', percentUsed: 38, resetsAt: w, at: now - 10, src: 'command' as const }
  expect(mergeLimits([a], [b], now)).toEqual(mergeLimits([b], [a], now))
})

test('parseBanked reads the banked resets beside the windows, or nothing', () => {
  const windows = '"seven_day":{"used_percentage":21,"resets_at":"2026-10-28T00:00:00Z"}'
  expect(parseBanked(`{${windows},"banked_resets":{"available":3,"next_expires_at":"2026-11-06T22:00:00Z"}}`))
    .toEqual({ count: 3, expiresAt: Date.parse('2026-11-06T22:00:00Z') / 1000 })
  expect(parseBanked('{"banked_resets":{"available":0}}')).toEqual({ count: 0 })
  expect(parseBanked('{"banked_resets":{"available":2,"next_expires_at":"soon"}}')).toEqual({ count: 2 })
  // The windows still parse with the extra key beside them.
  expect(parseUsage(`{${windows},"banked_resets":{"available":3}}`, 1)?.length).toBe(1)
  for (const bad of [`{${windows}}`, '{"banked_resets":3}', '{"banked_resets":{"available":"3"}}', '{"banked_resets":{"available":-1}}',
    '{"banked_resets":{"available":1.5}}', 'not json', '']) {
    expect(parseBanked(bad)).toBeUndefined()
  }
})

test('line 2 says how many resets are banked and when the next one expires; highlighted inside three days', () => {
  const now = NOW / 1000
  expect(bankedSegment({ count: 3, expiresAt: now + 16 * 86400 + 3 * 3600 + 120 }, now)).toEqual(
    { key: 'banked', priority: 28, forms: ['3 resets banked · next expires in 16d 3h', '3 resets banked', '3 resets'] })
  expect(bankedSegment({ count: 1, expiresAt: now + 2 * 86400 }, now)).toEqual(
    { key: 'banked', priority: 45, tone: 'accent', forms: ['1 reset banked · expires in 2d', '1 reset banked', '1 reset'] })
  // No expiry, or one already past: the count alone.
  expect(bankedSegment({ count: 2 }, now)?.forms).toEqual(['2 resets banked', '2 resets'])
  expect(bankedSegment({ count: 2, expiresAt: now - 60 }, now)?.forms).toEqual(['2 resets banked', '2 resets'])
  // None banked, or none reported: nothing on the line.
  expect(bankedSegment({ count: 0 }, now)).toBeUndefined()
  expect(bankedSegment(undefined, now)).toBeUndefined()
})

test('0.29: of two windows, both readings timed, the one observed last is the account\'s; a later reset alone doesn\'t win', () => {
  const now = 1_800_000_000
  // This session's own reading, just now: 81%, resetting in an hour. The shared entry holds another
  // account's window (30%, resetting in four hours), written under this name while a switch went unnoticed.
  const own = [{ kind: 'five_hour', percentUsed: 81, resetsAt: now + 3600, at: now }]
  const stale = [{ kind: 'five_hour', percentUsed: 30, resetsAt: now + 4 * 3600, at: now - 900 }]
  expect(mergeLimits(own, stale, now)).toEqual(own)
  // The other way round the same reading wins: sessions converge whoever writes last.
  expect(mergeLimits(stale, own, now)).toEqual(own)
  // A window that rolled over is read later than the one before it, and wins as it did.
  const rolled = [{ kind: 'five_hour', percentUsed: 2, resetsAt: now + 5 * 3600, at: now + 30 }]
  expect(mergeLimits(own, rolled, now + 30)).toEqual(rolled)
  // A reset the provider gave early: the newer reading resets sooner, and it is still the one that's right.
  const early = [{ kind: 'seven_day', percentUsed: 1, resetsAt: now + 6 * 86400, at: now }]
  const before = [{ kind: 'seven_day', percentUsed: 93, resetsAt: now + 7 * 86400, at: now - 3600 }]
  expect(mergeLimits(before, early, now)).toEqual(early)
  // With a reading that carries no time, the later window still wins, as before 0.29.
  expect(mergeLimits([{ kind: 'five_hour', percentUsed: 81, resetsAt: now + 3600 }], stale, now)).toEqual(stale)
})

test('sameLimits: a reset a second apart is the same reading, so sessions don\'t rewrite the shared entry every beat', () => {
  const now = 1_800_000_000
  const a = [{ kind: 'five_hour', percentUsed: 40, resetsAt: now + 9000, at: now, src: 'engine' as const }]
  expect(sameLimits(a, [{ ...a[0], resetsAt: now + 9001 }])).toBe(true)
  expect(sameLimits(a, [{ ...a[0], resetsAt: now + 9090 }])).toBe(false)
  expect(sameLimits(a, [{ ...a[0], percentUsed: 41 }])).toBe(false)
  expect(sameLimits(a, [{ ...a[0], src: 'command' }])).toBe(false)
  expect(sameLimits(a, [])).toBe(false)
  expect(sameLimits(a, 'junk')).toBe(false)
})

test('0.33: a live anchored reading replaces an unanchored full window', () => {
  const next = { kind: 'five_hour', percentUsed: 5, resetsAt: 6030, at: 6000 }
  expect(mergeLimits([{ kind: 'five_hour', percentUsed: 98, at: 5900 }], [next], 6000)).toEqual([next])
})

test('0.33: a reset within jitter tolerance cannot revive an expired anchor', () => {
  const next = { kind: 'five_hour', percentUsed: 5, resetsAt: 6030, at: 6000 }
  expect(mergeLimits([{ kind: 'five_hour', percentUsed: 98, resetsAt: 5999, at: 5900 }], [next], 6000)).toEqual([next])
})

test('0.33.3: shared usage rows a day old are cleared, except each account\'s newest', () => {
  const P = 'g-line-limits:v2:'
  const entries = [
    { key: `${P}a@x.io:s1:w1`, value: { subject: 'a@x.io', at: NOW - 3 * 86_400_000, limits: [] } },
    { key: `${P}a@x.io:s2:w2`, value: { subject: 'a@x.io', at: NOW - 2 * 86_400_000, limits: [] } },
    { key: `${P}a@x.io:s3:w3`, value: { subject: 'a@x.io', at: NOW - 3_600_000, limits: [] } },
    { key: `${P}b@x.io:s4:w4`, value: { subject: 'b@x.io', at: NOW - 5 * 86_400_000, limits: [] } },
    { key: `${P}b@x.io:s5:w5`, value: 'garbled' },
    { key: `${P}a@x.io:s6:w6`, value: { subject: 'a@x.io', at: NOW - 4 * 86_400_000,
      limits: [{ kind: 'seven_day', percentUsed: 20, resetsAt: NOW / 1000 + 1 }] } },
    { key: 's:a', value: { at: NOW - 9 * 86_400_000 } },
  ]
  // Keep a's current weekly window; b's only readable row stays, however old.
  expect(staleLimitsKeys(entries, NOW)).toEqual([`${P}a@x.io:s1:w1`, `${P}a@x.io:s2:w2`, `${P}b@x.io:s5:w5`])
})
