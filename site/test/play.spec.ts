import { beforeAll, expect, test } from 'bun:test'
import { width } from '../../hooks/core'
import { SETTINGS } from '../../hooks/settings'
import { buildMod } from '../mod'
import { DRAWS, GUARD, bill, billRows } from '../src/draws'
import { COMPACTS_AT, Machine, dollars, plain } from '../src/engine'
import type { Mod } from '../src/engine'
import { crib, receiptCrib } from '../src/crib'
import { PARTS, flip, put, standing, written } from '../src/parts'
import { CASES, guarded, main, news, notice, openTrio, receipt, trio, warm } from '../src/scenes'
import { Fragment, h } from '../src/screen'
import { COMMANDS, Tape } from '../src/tape'
import type { Act, Options } from '../src/tape'
import { rowsHtml } from '../src/term'

// The page runs in the visitor's own zone; here both are UTC.
process.env.TZ = 'UTC'
const NOW = Date.parse('2026-12-29T14:20:00Z')
let mod: Mod
beforeAll(async () => {
  await buildMod()
  mod = (await import('../src/gen/mod.js')).mod(h, Fragment)
})
const stage = () => ({ mod, now: NOW, zone: 'UTC', locale: 'en-GB' })
const open = (more: Partial<Options> = {}) => new Tape({ ...stage(), ...more }).open()
const text = async (tape: Tape, columns = 100, rows = 26) => (await tape.screen(columns, rows)).lines.map(plain).join('\n')
const footer = async (tape: Tape, columns = 200) => (await tape.footer(columns)).map(plain).join('\n')
/** Plays with `each` called on every frame. */
const watched = (each: (tape: Tape) => unknown, more: Partial<Options> = {}) => {
  let tape: Tape | undefined
  return open({ ...more, hold: async () => { if (tape) await each(tape) } }).then(made => (tape = made))
}

test('an ordinary turn closes with its cost and its cache share', async () => {
  const tape = await open()
  await tape.play('turn')
  expect(await text(tape)).toMatch(/✻ Baked for \d+s · done 14:20 · API \$0\.\d\d · cache read 9\d%/)
})

test('lunch raises the heads-up, goes cold, and the next receipt says what it rebuilt', async () => {
  const notes: string[] = []
  const tape = await open({ host: { notify: note => notes.push(note) } })
  await tape.play('turn')
  await tape.play('lunch')
  expect(notes.join()).toMatch(/^Prompt cache \(15\dk\) goes cold in (4|5)m\. Reply before then, or the next turn rebuilds it\.$/)
  expect(await text(tape)).toMatch(/cache cold(, next turn rebuilds)? 15\dk/)
  await tape.play('turn')
  const whole = /cache cold · rebuilt 15\dk · keep-warm not set · API \$1\.\d\d · \d+x recent/
  expect(await text(tape, 120)).toMatch(whole)
  // The paper has the whole receipt at any width, and a phone's screen has the reason and the price.
  expect(tape.told.line).toMatch(whole)
  expect(await text(tape, 80)).toMatch(/cache cold · rebuilt 15\dk · API \$1\.\d\d/)
  expect(await text(tape, 56)).toMatch(/cache cold · (API )?\$1\.\d\d/)
})

test('the buttons end in any order, and nothing g-line does in them fails', async () => {
  const acts: Act[] = ['turn', 'lunch', 'fails', 'reads', 'agents', 'compact']
  for (const a of acts) {
    const tape = await open()
    for (const b of acts) { await tape.play(a); await tape.play(b) }
    expect(tape.engine.faults).toEqual([])
    expect(tape.running).toBeUndefined()
  }
}, 60_000)

test('a press while something plays finishes it first and is never lost', async () => {
  const tape = await open({ hold: () => new Promise(done => setTimeout(done, 1)) })
  await Promise.all([tape.play('turn'), tape.play('lunch'), tape.play('turn'), tape.enter('Tidy up.')])
  expect(tape.entries.filter(entry => entry.kind === 'close').length).toBe(3)
  expect(tape.told.line).toContain('API $')
})

test('lunch with a cold cache says it is still cold', async () => {
  const tape = await open()
  await tape.play('lunch')
  const left = tape.engine.now
  await tape.play('lunch')
  expect(tape.engine.now - left).toBe(3_600_000)
  expect(tape.told.say).toMatch(/^Another hour away\. A cold cache stays cold/)
  expect(tape.engine.cold).toBe(true)
})

test('a reply before the cache lapses keeps the turn cheap', async () => {
  let replied: Promise<void> | undefined
  const tape = await watched(one => { if (one.told.sum === 'reply') replied ??= one.play('turn') })
  await tape.play('lunch')
  await replied
  expect(await text(tape)).not.toContain('cache cold')
  expect(tape.told.say).toMatch(/^You replied in time\. After the hour, the same turn would have cost \$1\.\d\d,/)
})

test('the lines of the bill add up to its total', () => {
  const at = { now: NOW / 1000, zone: () => 0, time: () => '14:20' }
  for (const minutes of [12, 70]) for (let k = 20; k <= 200; k++) {
    // Last comes what the same turn would have cost the other way.
    const [, total, ...lines] = [...billRows(bill(minutes, k * 1000, at)).matchAll(/\$([\d.]+)/g)].map(m => Number(m[1])).reverse()
    expect(Math.abs(lines.reduce((sum, usd) => sum + usd, 0) - total!)).toBeLessThan(0.0075)
  }
})

test('failed edits show on the spinner, in a toast and on the receipt', async () => {
  const seen = new Set<string>()
  const tape = await watched(async one => { seen.add(await text(one)); if (one.toast) seen.add(one.toast) })
  await tape.play('fails')
  const all = [...seen].join('\n')
  expect(all).toContain('⚠ 3× Edit failures on table.ts')
  expect(all).toContain('⚠ 3× Edit failures in a row on table.ts · worth a look')
  expect(await text(tape)).toContain('3 failed Edit calls')
})

test('reading logs counts down to a compaction, then the receipt keeps before and after', async () => {
  const tape = await open()
  await tape.play('reads')
  expect(await text(tape)).toMatch(/\+9\dk context/)
  await tape.play('reads')
  expect(await text(tape, 130)).toMatch(/compacts in ~\d turns|compacts soon/)
  while (tape.engine.ctx < COMPACTS_AT * 0.97) await tape.play('reads')
  await tape.play('turn')
  expect(await text(tape)).toMatch(/compacted 4\d\dk → 31k/)
})

test('nothing is ever wider than the screen, at any width a visitor can choose', async () => {
  for (const columns of [44, 46, 52, 56, 72, 80, 100, 120, 150]) {
    // Most rows stay from one beat to the next, so each distinct row is measured once.
    const rows = new Set<string>()
    const tape = await watched(async one => {
      const { lines } = await one.screen(columns, 26)
      expect(lines.length).toBe(26)
      for (const line of lines) rows.add(plain(line))
      for (const line of (await one.pane(columns))?.lines ?? []) rows.add(plain(line))
    })
    for (const act of ['turn', 'fails', 'agents', 'reads', 'lunch', 'turn'] as const) await tape.play(act)
    for (const command of ['/g-line', '/g-line settings', '/g-line card', '/g-line audit']) {
      await tape.enter(command)
      for (const line of (await tape.pane(columns))!.lines) rows.add(plain(line))
    }
    expect(rows.size).toBeGreaterThan(50)
    expect([...rows].filter(row => width(row) > columns)).toEqual([])
  }
}, 60_000)

test('the week is always on pace to run out before its reset, on any day', async () => {
  for (let day = 0; day < 7; day++) for (const hour of [0, 7, 15, 23]) {
    const tape = await open({ now: NOW + (day * 24 + hour) * 3_600_000, zone: 'Asia/Kuala_Lumpur' })
    expect(await text(tape)).toMatch(/wk \d+%!.*\n[^]*wk full (in )?~.*back \w{3} 16:00/)
  }
}, 30_000)

test('a prompt under the stop is sent back with what is left, when it lifts and the way past, and goes the second time', async () => {
  const tape = await guarded(stage(), GUARD).open()
  tape.engine.five = 96
  tape.engine.hear()
  await tape.engine.measure()
  await tape.wait(16)
  await tape.enter('Ship it.')
  expect((await text(tape)).replace(/\s+/g, ' ')).toContain('g-line held this: 4% of the 5-hour window left, at or under your 5% stop. Lifts at 16:07, in 1h 46m. Enter again sends it anyway.')
  expect(tape.engine.typed).toBe('Ship it.')
  await tape.enter('Ship it.')
  expect(tape.told.line).toContain('guard: effort medium')
  // Between the second rule and the third, a new agent starts on the cheaper model.
  tape.engine.five = 92
  tape.engine.hear()
  await tape.engine.measure()
  await tape.play('agents')
  expect(await text(tape, 100, 40)).toMatch(/Agent\(Sweep the old logs\)\n.* · Sonnet 5\.6/)
})

test('prices: forty times more to write a token than to read it', () => {
  expect(dollars({ read: 1e6, write: 0, output: 0 })).toBeCloseTo(0.2)
  expect(dollars({ read: 0, write: 1e6, output: 0 })).toBeCloseTo(8)
})

test('while you are away the usage readings age, as they do in a real session', async () => {
  const tape = await open()
  await tape.wait(3 * 60)
  expect(await text(tape, 120)).not.toContain(' old')
  await tape.wait(38 * 60)
  expect(await text(tape, 120)).toMatch(/5h last 31% · 4\dm old/)
  expect(await text(tape, 120)).not.toContain('full in')
})

test('a receipt lights up once, and not again while the clock runs', async () => {
  let away = false
  const tape = await watched(async one => { if (away) expect(rowsHtml((await one.screen(120, 26)).lines)).not.toContain('fresh') })
  await tape.play('turn')
  expect(rowsHtml((await tape.screen(120, 26)).lines)).toMatch(/<span class="[^"]*fresh"[^>]* data-k="receipt">API/)
  away = true
  await tape.play('lunch')
}, 20_000)

test('every switch turns its part on and off again, and all that shows is on the lines or in the pane', async () => {
  const tape = await main(stage()).open()
  const e = tape.engine
  for (const part of PARTS) {
    const was = standing(e).on(part.key)
    await tape.change(engine => flip(engine, part.key, !was))
    expect([part.key, standing(e).on(part.key)]).toEqual([part.key, !was])
  }
  await tape.wait(60)
  expect(await footer(tape)).toContain('flat-tides*')
  expect(await footer(tape)).toContain('you@example.com')
  expect(await footer(tape)).toMatch(/today \$\d\.\d\d of \$50/)
  expect(JSON.parse(written(standing(e).config))).toEqual(standing(e).config as never)
  for (const part of PARTS) await tape.change(engine => flip(engine, part.key, SETTINGS.some(one => one.key === part.key && ['spinner', 'footer_labels', 'short_hints', 'roster', 'toasts', 'notify.cache', 'notify.reset'].includes(one.key))))
  await tape.wait(60)
  expect(await footer(tape)).not.toMatch(/flat-tides|you@example|today/)
  await tape.run('/g-line reset')
  await tape.change(engine => put(engine, {}))
  expect(written(standing(e).config)).toBe('{}')
  expect(e.faults).toEqual([])
})

test('the model and effort pickers change what line 2 says, and another model starts a cache of its own', async () => {
  const tape = await open()
  await tape.run('/model sonnet')
  await tape.run('/effort max')
  await tape.play('turn')
  expect(await footer(tape)).toContain('Sonnet 5.6 max')
  expect(tape.told.say).toContain('Each model keeps a cache of its own')
})

test('layouts: two lines, one line, receipts only, and the long receipt', async () => {
  const tape = await open()
  expect((await footer(tape)).split('\n').length).toBe(2)
  await tape.enter('/g-line set lines 1')
  expect((await footer(tape)).split('\n').length).toBe(1)
  expect(await footer(tape)).toContain('cache')
  await tape.enter('/g-line set lines receipts')
  expect(await footer(tape)).not.toMatch(/cache|ctx/)
  await tape.enter('/g-line set receipt full')
  await tape.play('turn')
  expect(tape.told.line).toMatch(/API .* context · 3 tools/)
})

test('every command the menu offers does something, and what it does is g-line\'s own', async () => {
  const opened: string[] = []
  const tape = await main(stage(), { open: url => opened.push(url), fetch: async () => ({ ok: true, text: FEED }) }).open()
  for (const [command] of COMMANDS) {
    const before = JSON.stringify([tape.entries.length, tape.engine.toasts.length, tape.engine.pane, standing(tape.engine).config, tape.engine.now])
    await tape.enter(command)
    expect([command, before === JSON.stringify([tape.entries.length, tape.engine.toasts.length, tape.engine.pane, standing(tape.engine).config, tape.engine.now])]).toEqual([command, false])
  }
  expect(opened.some(url => url.endsWith('/g-line/dashboard.html'))).toBe(true)
  expect(tape.engine.machine.read(opened[0]!)).toContain('History, last 14 days')
  expect(tape.engine.faults).toEqual([])
})

test('three sessions on one machine hear when one of them waits, and when it goes on', async () => {
  const tapes = trio(stage())
  await openTrio(tapes)
  const all = async (seconds: number) => { for (let i = 0; i < seconds / 8; i++) for (const tape of tapes) await tape.wait(8) }
  expect(await footer(tapes[0]!)).toContain('2 others')
  const went = tapes[1]!.ask('bun run deploy')
  while (!tapes[1]!.asking) await new Promise(done => setTimeout(done, 1))
  await all(80)
  expect(await footer(tapes[0]!)).toContain('2 others · harbour waiting')
  expect(await footer(tapes[2]!)).toContain('2 others · harbour waiting')
  tapes[1]!.asking!.answer(true)
  expect(await went).toBe(true)
  await all(96)
  for (const tape of tapes) expect(await footer(tape)).not.toContain('waiting')
}, 20_000)

test('keep-warm re-reads an idle conversation before its hour is up, and only when it is on', async () => {
  const off = await warm(stage()).open()
  await off.wait(65 * 60)
  expect(off.engine.warms).toBe(0)
  expect(off.engine.cold).toBe(true)
  const on = await warm(stage()).open()
  await on.change(engine => flip(engine, 'keep', true))
  await on.wait(65 * 60)
  expect(on.engine.warms).toBe(1)
  expect(on.engine.cold).toBe(false)
  expect(await footer(on)).toContain('kept warm')
})

test('a receipt for every reason the page prints', async () => {
  const says: Record<(typeof CASES)[number], RegExp> = { plain: /cache read 99%/, log: /\+92k context/, fails: /3 failed Edit calls/, model: /model changed · rebuilt 1\d\dk/, served: /answered by Sonnet 5\.6/, compact: /compacted 4\d\dk → 31k/,
    agents: /Waiting for 1 background agent/, guard: /guard: effort medium/ }
  for (const what of CASES) {
    const { line, told } = await receipt(stage(), what)
    expect(plain(line)).toMatch(says[what])
    expect(told.say.length).toBeGreaterThan(40)
  }
}, 20_000)

const FEED = JSON.stringify({ schema: 1, generated_at: new Date(NOW - 3_600_000).toISOString(), items: [
  { id: 'one', source: 'A weblog', title: 'A headline of a test', url: 'https://example.com/one', published_at: new Date(NOW - 7_200_000).toISOString(), score: 9 },
] })

test('Pulse asks for its file only once it is on, and a headline then sits under line 2', async () => {
  const asked: string[] = []
  const tape = await news(stage(), { fetch: async url => { asked.push(url); return { ok: true, text: FEED } } }).open()
  await tape.wait(600)
  expect(asked).toEqual([])
  await tape.change(engine => flip(engine, 'pulse', true))
  await tape.wait(20)
  expect(asked).toEqual(['https://raw.githubusercontent.com/lifeofgurpreet/g-line/pulse/pulse.json'])
  expect(await footer(tape, 56)).toContain('A headline')
})

test('a warning typed on the page lands on line 2', async () => {
  const said = { text: 'Nightly backup is 2 days late', level: 'warn', n: 0 }
  const tape = await notice(stage(), said).open()
  expect(await footer(tape)).not.toContain('⚠')
  said.n = 1
  await tape.wait(75)
  expect(await footer(tape)).toContain('⚠ 1')
  expect(tape.engine.toasts.at(-1)!.text).toContain('Nightly backup')
})

test('the sessions of one machine share its store, and another machine\'s does not', async () => {
  const machine = new Machine()
  const [a, b, c] = [await open({ machine, id: 'a' }), await open({ machine, id: 'b' }), await open({ id: 'c' })]
  for (let i = 0; i < 10; i++) for (const tape of [a, b, c]) await tape!.wait(8)
  expect(await footer(a!)).toContain('1 other')
  expect(await footer(c!)).not.toContain('other')
})

test('the cache drawn in the sections: warm, nearly out, cold', () => {
  const at = { now: NOW / 1000, zone: () => 0, time: () => '' }
  expect(['cache-12', 'cache-56', 'cache-70'].map(name => DRAWS[name]!(80, at).map(plain).join())).toEqual(['cache warm ~48m (148k)', 'cache warm ~4m (148k)', 'cache cold, next turn rebuilds 148k'])
})

test('the plain-words key has a row for every figure on the lines, and says which ones need more width', async () => {
  const tape = await main(stage()).open()
  for (const part of ['git', 'account', 'budget']) await tape.change(engine => flip(engine, part, true))
  await tape.wait(60)
  const rows = await crib(tape, 200)
  expect(rows.map(row => row.keys[0])).toEqual(expect.arrayContaining(['model', 'context', 'cache', 'five_hour', 'seven_day', 'git', 'account', 'today']))
  for (const row of rows) expect([row.shown.length > 0, row.means.length > 10, /undefined|NaN/.test(row.shown + row.means)]).toEqual([true, true, false])
  expect(rows.every(row => row.seen)).toBe(true)
  const narrow = await crib(tape, 46)
  const shown = await footer(tape, 46)
  expect(narrow.find(row => row.keys[0] === 'git')!.seen).toBe(shown.includes('flat-tides'))
  expect(narrow.filter(row => ['model', 'context', 'cache', 'five_hour', 'seven_day'].includes(row.keys[0]!)).every(row => row.seen)).toBe(true)
})

test('the key follows the cache: warm with both prices, then cold with what the next turn costs', async () => {
  const tape = await open()
  const cache = async () => (await crib(tape, 120)).find(row => row.keys[0] === 'cache')!.means
  expect(await cache()).toMatch(/^Reply within \d+ minutes and Claude re-reads the conversation for \$0\.0\d\. Later, it costs \$1\.\d\d\.$/)
  await tape.play('lunch')
  expect(await cache()).toMatch(/^You were away too long\. The next turn writes all 1\d\dk tokens again, for \$1\.\d\d\.$/)
})

test('the line says which session waits only with names on', async () => {
  const machine = new Machine()
  const tapes = [await open({ machine, id: 'a', folder: 'tide' }), await open({ machine, id: 'b', folder: 'harbour' })]
  const went = tapes[1]!.ask('bun run deploy')
  while (!tapes[1]!.asking) await new Promise(done => setTimeout(done, 1))
  for (let i = 0; i < 12; i++) for (const tape of tapes) await tape.wait(8)
  expect(await footer(tapes[0]!)).toMatch(/1 (other )?waiting/)
  expect(await footer(tapes[0]!)).not.toContain('harbour')
  tapes[1]!.asking!.answer(true)
  await went
})

test('the key reads right in every layout and state: no half sentences, and the reason for a cold cache', async () => {
  for (const lines of ['2', '1']) {
    const tape = await main(stage()).open()
    const means = async () => (await crib(tape, 120)).map(row => `${row.shown} | ${row.means}`).join('\n')
    await tape.comeback()
    await tape.run(`/g-line set lines ${lines}`)
    expect(await means()).toMatch(/Reply within 59 minutes .*\n.*3[56]% of your 5-hour limit is used\. It starts again (at 17:07|in 2 hours 4\d minutes)\.\n.*comes back Fri 16:00\./)
    await tape.wait(56 * 60)
    expect(await means()).toMatch(/Reply within 3 minutes/)
    expect(await means()).toMatch(/3[56]% of your 5-hour limit was used at the last response/)
    await tape.wait(20 * 60)
    expect(await means()).toMatch(/You were away too long\. The next turn writes all 15\dk tokens again, for \$1\.\d\d\./)
    await tape.play('turn')
    await tape.run('/model sonnet')
    expect(await means()).toMatch(/Each model keeps a cache of its own\. The next turn writes all 1\d\dk/)
    await tape.play('turn')
    tape.engine.five = 100
    tape.engine.hear()
    await tape.engine.measure()
    await tape.wait(20)
    expect(await means()).toMatch(/5h (full, back in|limit reached).*All of your 5-hour limit is used\. It comes back (at 17:07|in 1 hour \d+ minutes)\./)
    expect(await means()).not.toMatch(/undefined|\)\.$|again resets/m)
  }
  const bare = await main(stage()).open()
  await bare.run('/g-line set lines receipts')
  expect((await crib(bare, 120)).map(row => row.shown)).toEqual(['Nothing under the prompt'])
})

test('a question typed at the prompt is answered, and one about anything else is turned down', async () => {
  const tape = await main(stage()).open()
  const ask = async (words: string) => { await tape.enter(words); return (await text(tape, 120, 40)).replace(/\n\s*/g, ' ') }
  expect(await ask('what is a prompt cache?')).toMatch(/keeps it ready for an hour/)
  expect(await ask('am I charged this on my Max plan?')).toMatch(/On a subscription nobody bills you/)
  expect(await ask('can it see my code')).toMatch(/never asks for your prompts/)
  expect(await ask('how do I install it')).toMatch(/plugin install g-line --marketplace lifeofgurpreet\/g-line/)
  expect(await ask('how do I uninstall it')).toMatch(/plugin uninstall g-line/)
  expect(await ask('is it free?')).toMatch(/MIT licence/)
  expect(await ask('why was that turn so expensive')).toMatch(/Usually the cache went cold/)
  expect(await ask('what is this')).toMatch(/free plugin for Claude Code/)
  expect(await ask('write me a poem about boats')).toMatch(/no model behind this page/)
})

test('a turn that leaves an agent at work closes the way Claude Code closes it', async () => {
  const seen: string[] = []
  const tape = await watched(async one => { seen.push(await text(one, 120)) })
  await tape.play('agents')
  expect(seen.join('\n')).toMatch(/^✻ Waiting for 1 background agent to finish/m)
  expect(seen.join('\n')).not.toMatch(/done .*Waiting for/)
})

test('the page opens 70 minutes after a turn; one small question then costs several times the bigger job before it', async () => {
  const notes: string[] = []
  const tape = await main(stage(), { notify: note => notes.push(note) }).open()
  tape.columns = 56
  expect(tape.told).toEqual({ say: expect.stringMatching(/^You are back after 70 minutes\. The cache has gone cold/) })
  expect(await text(tape, 120)).toMatch(/cache cold, next turn rebuilds 15\dk/)
  // What happened before the visitor came is over: no notification, no toast.
  expect(notes).toEqual([])
  expect(tape.toast).toBeUndefined()
  await tape.comeback()
  expect(tape.told.line).toMatch(/^cache cold · rebuilt 15\dk · keep-warm not set · API \$1\.\d\d · \d+x recent$/)
  expect(tape.told.say).toMatch(/^One small question took 3% of your 5-hour limit, \$1\.\d\d at API prices\. The bigger job before it took under 1%, \$0\.1\d\..*for an hour.*70 minutes.*15\dk tokens/)
  // What the paper says the turn took is what the line went up by.
  expect(await text(tape, 120)).toMatch(/5h 3[56]%/)
  // Both receipts on a phone's first screen, and the paper says that it holds more than the screen does.
  expect(await text(tape, 56, 15)).toMatch(/API \$0\.1\d[^]*cache cold · (API )?\$1\.\d\d/)
  expect(tape.told.cut).toBe(true)
  await tape.play('turn')
  expect(tape.told.say).toMatch(/^With the cache warm again, a whole job costs \$0\.1\d, not \$1\.\d\d, and takes under 1% of your 5-hour limit, not 3%\. On a flat plan nobody bills you/)
  expect(receiptCrib('cache cold · rebuilt 153k · keep-warm not set · API $1.37 · 10x recent · acct Δ 5h ~+1%').map(row => row.shown)).toHaveLength(6)
})

test('the paper says it holds the whole receipt only where the screen shows less of it', async () => {
  const tape = await main(stage()).open()
  tape.columns = 200
  await tape.comeback()
  expect(tape.told.cut).toBe(false)
  tape.columns = 46
  await tape.play('agents')
  expect(tape.told.cut).toBe(true)
})

test('a session is as old as the audit says, and its cold turns have their reasons', async () => {
  const tape = await main(stage()).open()
  const usage = await tape.engine.$.session.usage()
  expect(tape.engine.now - usage.startedAt).toBeGreaterThan(70 * 60_000)
  const days = tape.engine.kept<Record<string, { colds?: number; coldWhy?: Record<string, number> }>>('days') ?? {}
  for (const day of Object.values(days)) if (day.colds) expect(Object.values(day.coldWhy ?? {}).reduce((t, n) => t + n, 0)).toBe(day.colds)
})

test('what people ask about limits gets an answer about limits', async () => {
  const tape = await main(stage()).open()
  for (const [ask, answer] of [['why is my weekly limit going so fast?', /acct Δ/], ['what eats my limits?', /acct Δ/], ['when does my limit reset?', /two limits/], ['how do I stop hitting my weekly limit?', /`\/compact` before a long break/], ['what should I change to last the week', /`\/compact` before a long break/], ['is this safe?', /sends nothing anywhere/], ['is this safe to install?', /sends nothing anywhere/], ['does it phone home?', /sends nothing anywhere/], ['does it send data anywhere', /sends nothing anywhere/], ['can I trust it', /sends nothing anywhere/], ['does it work on my phone?', /VS Code|terminal/], ['how do I install it', /\/plugin install/],
    ['does it work in VS Code?', /no receipts/], ['what does 7x recent mean', /seven times/], ['why did my week run out?', /acct Δ/], ['why does my limit always run out', /acct Δ/], ['does it cost tokens?', /none of your tokens/], ['will this slow Claude down?', /hold up a turn/], ['how do I update it', /plugin update g-line@g-line/],
    ['when will I run out?', /used up at your rate/], ['can it stop me before I run out', /You can write rules/], ['how much have I spent today', /today and this week/], ['who made this?', /not made or endorsed by Anthropic/], ['does it work with Codex?', /only in Claude Code/], ['does it work with an API key?', /no plan limits/], ['can Claude see the cost?', /claude_reads/], ['how accurate is the cost', /left out, not guessed/]] as const) {
    await tape.enter(ask)
    expect(tape.told.say).toMatch(answer)
  }
})

test('the long day counts what its receipts say, and the card never has fewer', async () => {
  const tape = await main(stage()).open()
  await tape.comeback()
  await tape.play('day')
  const colds = Number(/(\d+) of them rebuilt/.exec(tape.told.say)?.[1])
  const closes = tape.entries.filter(entry => entry.kind === 'close').length
  expect(colds).toBe(3)
  await tape.run('/g-line card')
  const card = (await tape.pane(70))!.lines.map(plain).join('\n')
  expect(card).toMatch(new RegExp(`${colds + 1} cold-cache rebuilds`))
  expect(card).toMatch(new RegExp(`8h \\d+m · ${closes + 5} turns`))
  // A turn that only ran tests never claims to have read a log.
  expect(tape.entries.some(entry => entry.kind === 'tool' && entry.text.startsWith('Read(logs/'))).toBe(true)
})

test('every part of every receipt the page can print has its plain words', async () => {
  for (const what of CASES) {
    const { told } = await receipt(stage(), what)
    for (const part of told.line!.split(' · ')) expect([part, receiptCrib(part).length]).toEqual([part, 1])
  }
})

test('on a phone the lines under the prompt hold still while a turn runs', async () => {
  const seen = new Set<string>()
  // Which figure stands on which row, whatever its number: the engine's own hint words aside.
  const shape = (rows: string) => rows.replace(/ \(shift\+tab to cycle\)| · esc to interrupt/, '').replace(/\d+/g, 'N')
  const tape = await watched(async one => { if (one.running) seen.add(shape(await footer(one, 56))) })
  await tape.play('turn')
  seen.add(shape(await footer(tape, 56)))
  expect([...seen]).toHaveLength(1)
})

test('/clear starts the card again from nothing, and the day keeps its total', async () => {
  const tape = await main(stage()).open()
  await tape.play('turn')
  const today = async () => { await tape.run('/g-line card'); return (await tape.pane(70))!.lines.map(plain).join('\n') }
  const before = /today: (\$[\d.]+)/.exec(await today())![1]
  await tape.enter('/clear')
  const after = await today()
  expect(after).toMatch(/0 turns/)
  expect(after).toContain(`today: ${before}`)
  expect(tape.engine.faults).toEqual([])
  // And it goes on from there.
  await tape.play('turn')
  expect(await today()).toMatch(/1 turn\b/)
})

test('what a compaction spent is in the day as well as in the session', async () => {
  const tape = await main(stage()).open()
  await tape.enter('/compact')
  await tape.run('/g-line card')
  const card = (await tape.pane(70))!.lines.map(plain).join('\n')
  const [session, today] = [/\$([\d.]+) at API/, /today: \$([\d.]+)/].map(what => Number(what.exec(card)![1]))
  expect(today).toBeGreaterThanOrEqual(session!)
})

test('three sessions on one account show one set of limits', async () => {
  const tapes = trio(stage())
  await openTrio(tapes)
  const seen = await Promise.all(tapes.map(async tape => /5h \d+%.*?wk \d+%/.exec(await footer(tape))?.[0]))
  expect(new Set(seen).size).toBe(1)
  expect(seen[0]).toBeTruthy()
})

test('the bill for 148k tokens written again is what the two prices beside it make', () => {
  const at = { now: NOW / 1000, zone: () => 0, time: (ms: number) => new Date(ms).toISOString().slice(11, 16) }
  expect(billRows(bill(70, 148_000, at))).toContain('<span>148k tokens written again</span><span>$1.184</span>')
})

test('after enough lunches the 5-hour window has started again, and the page says so', async () => {
  const tape = await main(stage()).open()
  await tape.comeback()
  // The dear turn compares with the whole job above it the way the page does.
  expect(tape.told.line).toContain('7x recent')
  for (let i = 0; i < 3; i++) await tape.play('lunch')
  const five = (await crib(tape, 120)).find(row => row.keys.includes('five_hour'))!
  expect(five.shown).toMatch(/^5h reset/)
  expect(five.means).toMatch(/has started again/)
  // What the next turn takes counts in the new window, not in the one that ended.
  await tape.play('turn')
  expect(await footer(tape)).toMatch(/5h 3%/)
})
