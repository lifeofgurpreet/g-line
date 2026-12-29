// The session the page plays. It keeps the figures Claude Code would hand the mod (requests, tokens,
// the clock) and draws them with the mod's own functions from ../../hooks, so the page can't show a
// line g-line wouldn't draw. The session is made up; the prices are Anthropic's. No DOM here: the
// page, the build and the tests all use it.

import { SEP, alerts, width } from '../../hooks/core'
import type { Payload, Placed, Segment, Tone, Window } from '../../hooks/core'
import { deck, nextRoom, nextRows } from '../../hooks/deck'
import {
  adaptiveParts, cacheHit, costRatio, fitParts, forecast, forecastSegment, loopWarning,
  nearCompactSegment, receiptText, spinnerParts, turnLength, turnLineWidth,
} from '../../hooks/extras'
import { WARM_MISS } from '../../hooks/guard'
import { joined, tailRoom } from '../../hooks/inline'
import type { Receipt } from '../../types'

// ------------------------------------------------------------------ prices

/** Claude Opus 5.6, dollars per million tokens, from Anthropic's price list on 29 December 2026. */
export const PRICE = { read: 0.2, write: 8, output: 20 } as const
export const CACHE_SECONDS = 3600
export const WINDOW = 1_000_000
/** Where Claude Code compacts this conversation on its own, as its context view reported it (2.1.358). */
export const COMPACTS_AT = 400_000

export type Usage = { read: number; write: number; output: number }
export const dollars = (u: Usage) => (u.read * PRICE.read + u.write * PRICE.write + u.output * PRICE.output) / 1e6

// ----------------------------------------------------------------- drawing

export type Paint = 'dim' | 'rule' | 'white' | 'code' | 'mode' | 'you' | Tone
/** A run of text: its colour, weight, and the figure it is (so a tap can explain it). */
export type Span = { t: string; c?: Paint; b?: boolean; k?: string; fresh?: boolean }
export type Line = Span[]

export type Entry =
  | { kind: 'you'; text: string }
  | { kind: 'tool'; text: string; out?: string; bad?: boolean; live?: boolean }
  | { kind: 'say'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'close'; word: string; ms: number; receipt: Receipt; fresh?: boolean }

type Live = {
  word: string; tools: number; agents: number; failures: number; failedTool?: string; failedTarget?: string; inTime: boolean
  startedAt: number; from: number; usage: Usage; out: number; cold: boolean; cacheWrite: number
  compacted?: { before: number; after: number }
}

export type Zone = (atSeconds: number) => number

/** Splits text into rows of at most `room` columns, at spaces. `backticks` paint as code. */
export function wrap(text: string, room: number): Line[] {
  const rows: Line[] = []
  let row: Line = []
  let used = 0
  let code = false
  for (const piece of text.split(/(`| )/)) {
    if (piece === '`') { code = !code; continue }
    if (!piece) continue
    if (piece === ' ') { if (used && used < room) { row.push({ t: ' ' }); used += 1 } continue }
    const w = width(piece)
    if (used && used + w > room) { rows.push(row); row = []; used = 0 }
    row.push(code ? { t: piece, c: 'code' } : { t: piece })
    used += w
  }
  if (row.length) rows.push(row)
  return rows
}

const indent = (rows: Line[], first: Line, rest: string): Line[] => rows.map((row, i) => (i ? [{ t: rest }, ...row] : [...first, ...row]))

/** The closing line of a turn, the way the mod lays its receipt after Claude Code's own words. */
export function closing(word: string, ms: number, r: Receipt, columns: number, time: (ms: number) => string): Line {
  const done = time(r.endAt)
  const own = turnLineWidth(word, ms, done)
  const line: Line = [{ t: `✻ ${word} for ${turnLength(ms)}${SEP}done ${done}`, c: 'dim' }]
  for (const part of fitParts(adaptiveParts(r), columns - own - 1)) {
    const loud = part.tone === 'accent' || part.tone === 'warn' || part.tone === 'bad'
    line.push({ t: SEP, c: 'dim' }, { t: part.text, c: loud ? part.tone : 'dim', b: loud, k: 'receipt' })
  }
  return line
}

/** Line 2's parts in the mod's colours. */
export const painted = (row: Placed[]): Line => row.flatMap((part, i): Line => [
  ...(i ? [{ t: SEP, c: 'dim' as Paint }] : []),
  { t: part.text, c: part.tone ?? 'dim', b: part.tone === 'bad', k: part.key },
])

const CYCLE = '(shift+tab to cycle)'
const STOP = 'esc to interrupt'
/** Under this width a running turn's hint line keeps only `esc to interrupt` (Claude Code 2.1.358). */
const NARROW = 60

/** Cuts a line at the screen's edge with an ellipsis, as Claude Code does. */
function clip(line: Line, columns: number): Line {
  let room = columns
  const out: Line = []
  for (const span of line) {
    const w = width(span.t)
    if (w <= room) { out.push(span); room -= w; continue }
    if (room > 0) out.push({ ...span, t: `${span.t.slice(0, room - 1)}…` })
    break
  }
  return out
}

/** Claude Code's hint line with g-line's tail, then g-line's own rows. */
export function footer(p: Payload, now: number, zone: Zone, columns: number, extras: Segment[], running = false): Line[] {
  const hint = !running ? CYCLE : columns < NARROW ? STOP : `${CYCLE}${SEP}${STOP}`
  const d = deck(p, { now, utcOffsetMinutes: zone }, { now: tailRoom(columns, hint), next: nextRoom(columns), rows: nextRows(columns) }, extras)
  const tail = joined(d.now)
  const first: Line = [{ t: '  ' }, { t: '⏵⏵ auto mode on', c: 'mode' }, { t: hint === STOP ? SEP : ' ', c: 'dim' }, { t: hint, c: 'dim' }]
  if (tail) d.now.forEach(part => first.push({ t: SEP, c: 'dim' }, { t: part.text, c: 'dim', k: part.key }))
  return [clip(first, columns), ...[d.next, ...d.more].filter(row => row.length).map(row => [{ t: '  ' }, ...painted(row)])]
}

// ----------------------------------------------------------------- session

/** The next Friday 16:00 on the visitor's clock, or three days on when that is too near or too far to read well. */
export function weekEnd(now: number, zone: Zone): number {
  const offset = zone(now) * 60
  const local = new Date((now + offset) * 1000)
  const at = (days: number) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, 16) / 1000 - offset
  const friday = at((5 - local.getUTCDay() + 7) % 7)
  const left = friday - now
  return left > 1.5 * 86400 && left < 5.5 * 86400 ? friday : at(3)
}

/** What one percent of each made-up plan window is worth, in API dollars. */
const PLAN = { five: 0.75, week: 9 }

export type Beat = { wait: number; secs?: number; run?: () => void }
/** What the paper under the screen prints: a turn's whole receipt, and a sentence about it. */
export type Told = { say: string; line?: string; sum?: string }

export class Session {
  entries: Entry[] = []
  typed = ''
  live?: Live
  toast?: string
  told: Told = { say: '' }
  turns = 0
  spent = 0
  ctx = 148_200
  cacheAt: number
  five = 31.2
  fiveResets: number
  week: number
  weekResets: number
  growth = [6_200, 4_900]
  costs = [0.19, 0.22, 0.24, 0.21, 0.2]
  private script = 0
  private warned = false

  constructor(public now: number, public zone: Zone) {
    this.cacheAt = now - 40
    this.fiveResets = now + 2 * 3600 + 47 * 60
    this.weekResets = weekEnd(now, zone)
    // Ahead of an even pace, so the week fills about six tenths of the way to its reset.
    const gone = now - (this.weekResets - 7 * 86400)
    this.week = Math.round((100 * gone) / (gone + 0.6 * (this.weekResets - now)))
  }

  get warmFor(): number { return this.cacheAt + CACHE_SECONDS - this.now }
  get cold(): boolean { return this.warmFor <= 0 }

  payload(): Payload {
    // Claude Code hears how full the windows are with each response, so while nobody asks anything the readings age.
    const window = (used: number, resets_at: number): Window => ({ used_percentage: Math.floor(used), resets_at, observed_at: this.cacheAt, source: 'engine' })
    return {
      model: { id: 'claude-opus-5-6', display_name: 'Opus 5.6' }, effort: { level: 'high' },
      context_window: { used_percentage: (this.ctx / WINDOW) * 100, context_window_size: WINDOW, total_input_tokens: this.ctx },
      rate_limits: { five_hour: window(this.five, this.fiveResets), seven_day: window(this.week, this.weekResets) },
      prompt_cache: { caching_observed: true, warm: !this.cold, ttl: '1h', expires_at: this.cacheAt + CACHE_SECONDS, recache_tokens_if_cold: this.ctx },
    }
  }

  extras(): Segment[] {
    const growing = forecastSegment(forecast(this.ctx, COMPACTS_AT, this.growth)) ?? nearCompactSegment(this.ctx, COMPACTS_AT)
    return growing ? [growing] : []
  }

  /** Moves the clock, and raises the mod's own heads-up when the cache is about to go cold. */
  pass(seconds: number): void {
    this.now += seconds
    if (this.fiveResets <= this.now) { this.fiveResets += 5 * 3600; this.five = 0 }
    const heads = alerts(this.payload(), { now: this.now, utcOffsetMinutes: this.zone }).find(a => a.id.startsWith('cache:'))
    if (heads && !this.warned) { this.warned = true; this.toast = heads.text }
  }

  /** One request to the model: the whole conversation read from the cache, or written again when it has gone cold. */
  private ask(adds: number, output: number): void {
    const live = this.live!
    const cold = this.cold
    const usage: Usage = cold ? { read: 0, write: this.ctx + adds, output } : { read: this.ctx, write: adds, output }
    if (cold) { live.cold = true; live.cacheWrite = usage.write }
    live.usage.read += usage.read
    live.usage.write += usage.write
    live.usage.output += output
    live.out += output
    this.ctx += adds + output
    this.bill(dollars(usage))
    this.cacheAt = this.now
    this.warned = false
  }

  private extra = 0
  private bill(usd: number): void {
    this.extra += usd
    this.five += usd / PLAN.five
    this.week += usd / PLAN.week
  }

  /** The newest receipt has been seen. Drawing it again must not light it up again. */
  seen(): void { for (const e of this.entries) if (e.kind === 'close') e.fresh = false }

  private begin(prompt: string, word: string, say = 'Running. The spinner counts its tools, its context and your 5h window.'): void {
    this.told = { say }
    this.typed = ''
    this.toast = undefined
    this.extra = 0
    this.seen()
    this.entries.push({ kind: 'you', text: prompt })
    this.live = { word, tools: 0, agents: 0, failures: 0, inTime: this.warned && !this.cold, startedAt: this.now, from: this.ctx, usage: { read: 0, write: 0, output: 0 }, out: 0, cold: false, cacheWrite: 0 }
    if (this.ctx >= COMPACTS_AT * 0.97) {
      const before = this.ctx
      this.bill(dollars({ read: this.ctx, write: 0, output: 5_200 }))
      this.ctx = 30_600
      this.live.compacted = { before, after: this.ctx }
      this.live.from = this.ctx
      this.bill(dollars({ read: 0, write: this.ctx, output: 0 }))
      this.cacheAt = this.now
      this.growth = []
      this.entries.push({ kind: 'note', text: 'Conversation compacted' })
    }
  }

  private tool(text: string, out: string, o: { adds?: number; output?: number; bad?: boolean; name?: string; on?: string } = {}): void {
    const live = this.live!
    this.settle()
    this.entries.push({ kind: 'tool', text, out, bad: o.bad, live: true })
    live.tools += 1
    if (o.bad) { live.failures += 1; live.failedTool = o.name; live.failedTarget = o.on }
    this.ask(o.adds ?? 1_400, o.output ?? 420)
  }

  private settle(): void {
    for (const e of this.entries) if (e.kind === 'tool') e.live = false
  }

  private end(past: string, text: string, output = 520): Receipt {
    const live = this.live!
    this.settle()
    this.ask(600, output)
    const cost = this.extra
    const u = live.usage
    const receipt: Receipt = {
      cost, context: this.ctx - live.from, window: WINDOW, tools: live.tools, agents: live.agents, output: live.out,
      cacheHit: cacheHit({ input_tokens: 0, cache_read_input_tokens: u.read, cache_creation_input_tokens: u.write }),
      endAt: this.now * 1000, durationMs: (this.now - live.startedAt) * 1000, background: false, overlap: false,
      cacheWrite: live.cacheWrite, warmBefore: !live.cold, cold: live.cold, coldWhy: live.cold ? WARM_MISS.off : undefined, failures: live.failures, failedTool: live.failedTool,
      compacted: live.compacted, ratio: costRatio(cost, false, this.costs),
    } as Receipt
    this.entries.push({ kind: 'say', text })
    this.entries.push({ kind: 'close', word: past, ms: receipt.durationMs, receipt, fresh: true })
    if (!live.compacted) this.growth.push(Math.max(0, receipt.context ?? 0))
    this.costs.push(cost)
    this.turns += 1
    this.spent += cost
    this.live = undefined
    const late = cost + (live.from * (PRICE.write - PRICE.read)) / 1e6
    this.told = {
      line: receiptText(receipt, 'adaptive').slice(SEP.length),
      say: live.inTime ? `You replied in time. After the hour, the same turn would have cost ${usd(late)}, with the whole conversation written again.`
        : tell(receipt, this.extras().length > 0),
    }
    return receipt
  }

  /** Typing a prompt, letter by letter. */
  private *type(text: string): Generator<Beat> {
    for (let i = 3; i < text.length + 3; i += 3) yield { wait: 26, run: () => { this.typed = text.slice(0, i) } }
    yield { wait: 240 }
  }

  *turn(): Generator<Beat> {
    const s = this
    const t = TURNS[this.script++ % TURNS.length]!
    yield* s.type(t.ask)
    yield { wait: 80, run: () => s.begin(t.ask, t.doing) }
    yield { wait: 420 }
    for (const [text, out, adds] of t.tools) {
      yield { wait: 300, secs: 1, run: () => s.tool(text, out, { adds }) }
      for (let i = 0; i < 2; i++) yield { wait: 260, secs: 1 }
    }
    yield { wait: 120, run: () => { s.end(t.done, t.say) } }
  }

  *fails(): Generator<Beat> {
    const s = this
    const ask = 'Rename the hour column to time.'
    yield* s.type(ask)
    yield { wait: 80, run: () => s.begin(ask, 'Tinkering', 'Running. Watch the spinner count the edits that miss.') }
    yield { wait: 380, secs: 1 }
    for (let i = 1; i <= 3; i++) {
      yield { wait: 420, secs: 1, run: () => {
        s.tool('Edit(src/table.ts)', 'Error: String to replace not found in file.', { bad: true, name: 'Edit', on: 'table.ts', adds: 500, output: 380 })
        if (i === 3) s.toast = loopWarning('Edit', 'table.ts', 3)
      } }
      yield { wait: 420, secs: 1 }
    }
    yield { wait: 1500, secs: 1 }
    yield { wait: 420, secs: 1, run: () => s.tool('Read(src/table.ts)', 'Read 48 lines', { adds: 900 }) }
    yield { wait: 420, secs: 1, run: () => { s.toast = undefined; s.tool('Edit(src/table.ts)', 'Updated 1 line', { adds: 500 }) } }
    yield { wait: 420, secs: 1 }
    yield { wait: 120, run: () => { s.end('Cooked', 'Renamed. The file had changed since I last read it, so my first three edits missed.') } }
  }

  *reads(): Generator<Beat> {
    const s = this
    const ask = 'Why did last night\'s replay drift? Read the log.'
    yield* s.type(ask)
    yield { wait: 80, run: () => s.begin(ask, 'Perusing', 'Running. Claude is reading 9,214 lines, and the spinner shows what they add to the context.') }
    yield { wait: 420, secs: 1 }
    yield { wait: 500, secs: 2, run: () => s.tool('Read(logs/replay.ndjson)', 'Read 9,214 lines', { adds: 88_000 }) }
    for (let i = 0; i < 4; i++) yield { wait: 260, secs: 1 }
    yield { wait: 120, run: () => { s.end('Crunched', 'The replay fell behind at 02:14, when the gauge sent the same hour twice.', 900) } }
  }

  /** An hour and ten minutes away. The clock runs; the cache runs out. With a cache already cold there is no warning to wait for. */
  *lunch(): Generator<Beat> {
    const s = this
    s.toast = undefined
    s.seen()
    if (s.cold) {
      s.told = { say: 'Another hour away. A cold cache stays cold until a turn rebuilds it. Run one and read its receipt.' }
      for (let i = 0; i < 24; i++) yield { wait: 60, secs: 150 }
      return
    }
    s.told = { say: 'You left for lunch. The cache countdown is running.' }
    while (s.warmFor > 330) yield { wait: 70, secs: Math.min(75, s.warmFor - 299) }
    while (!s.toast && !s.cold) yield { wait: 90, secs: 10 }
    yield { wait: 200, run: () => { s.told = { say: `Five minutes left, so g-line raises a notification. A reply now saves the cache. After that, the next turn writes all ${k(s.ctx)} tokens again.`, sum: 'reply' } } }
    for (let i = 0; i < 22; i++) yield { wait: 150, secs: 3 }
    yield { wait: 80, run: () => { s.toast = undefined } }
    while (!s.cold) yield { wait: 80, secs: 12 }
    s.told = { say: 'The cache has gone cold. Line 2 says what your next turn will rebuild. Run one and read its receipt.' }
    for (let i = 0; i < 12; i++) yield { wait: 60, secs: 55 }
  }

  /** The screen: the transcript's tail over the prompt box and the lines under it. */
  screen(columns: number, rows: number, time: (ms: number) => string): { lines: Line[]; toast?: Line[] } {
    const rule: Line = [{ t: '─'.repeat(columns), c: 'rule' }]
    const prompt = indent(wrap(this.typed, columns - 4), [{ t: '❯ ' }], '  ')
    if (!prompt.length) prompt.push([{ t: '❯ ' }])
    prompt.at(-1)!.push({ t: ' ', k: 'caret' })
    const under = footer(this.payload(), this.now, this.zone, columns, this.extras(), Boolean(this.live))
    const box = [rule, ...prompt, rule, ...under]
    const above: Line[] = []
    for (const e of this.entries) {
      if (e.kind === 'you') {
        above.push([], ...indent(wrap(e.text, columns - 4), [{ t: '❯ ', c: 'dim' }], '  ').map(row => row.map(span => ({ ...span, k: 'you' }))))
      } else if (e.kind === 'tool') {
        above.push([], [{ t: '● ', c: e.live ? 'white' : e.bad ? 'bad' : 'ok' }, { t: e.text, b: true }])
        if (e.out) above.push(...indent(wrap(e.out, columns - 6), [{ t: '  ⎿  ', c: 'dim' }], '     ').map(row => row.map(span => ({ ...span, c: e.bad ? 'bad' as Paint : 'dim' as Paint }))))
      } else if (e.kind === 'say') above.push([], ...indent(wrap(e.text, columns - 3), [{ t: '● ', c: 'white' }], '  '))
      else if (e.kind === 'note') above.push([], [{ t: `✻ ${e.text}`, c: 'dim' }])
      else above.push([], closing(e.word, e.ms, e.receipt, columns, time).map(span => (e.fresh && span.k ? { ...span, fresh: true } : span)))
    }
    if (this.live) above.push([], this.spinner(columns))
    above.push([])
    const room = rows - box.length
    const tail = above.slice(-room)
    while (tail.length < room) tail.unshift([])
    return { lines: [...tail, ...box], toast: this.toast ? toastBox(this.toast, columns) : undefined }
  }

  private spinner(columns: number): Line {
    const live = this.live!
    const took = Math.max(1, this.now - live.startedAt)
    const parts = spinnerParts({ tools: live.tools, agents: live.agents, failures: live.failures, failedTool: live.failedTool,
      failedTarget: live.failedTarget, contextGrowth: this.ctx - live.from }, Math.floor(this.five))
    const glyph = '✶✻✽✻'[took % 4]!
    const end = ` (${took}s)`
    let text = parts.length ? SEP + parts.join(SEP) : ''
    if (width(`${glyph} ${live.word}…${text}${end}`) > columns) text = text.slice(0, Math.max(0, columns - width(live.word) - 5 - end.length)) + '…'
    return [{ t: `${glyph} ${live.word}…`, c: 'accent' }, { t: text, c: 'accent', k: 'spinner' }, { t: end, c: 'dim' }]
  }
}

/** Claude Code's toast: a box at the top right, named for the plugin that raised it. */
export function toastBox(text: string, columns: number): Line[] {
  const inner = Math.min(40, columns - 6)
  const all = wrap(text, inner)
  // Three rows at most, the last one cut short.
  const rows = all.length > 3 ? [all[0]!, all[1]!, clip([...all[2]!, ...all[3]!, { t: ' '.repeat(inner) }], inner)] : all
  const pad = (row: Line): Line => {
    const used = row.reduce((n, span) => n + width(span.t), 0)
    return [{ t: '│ ', c: 'rule' }, ...row, { t: ' '.repeat(Math.max(0, inner - used)) }, { t: ' │', c: 'rule' }]
  }
  return [[{ t: `╭${'─'.repeat(inner + 2)}╮`, c: 'rule' }], pad([{ t: 'g-line', c: 'dim' }]), ...rows.map(row => pad(row)), [{ t: `╰${'─'.repeat(inner + 2)}╯`, c: 'rule' }]]
}

const usd = (n: number) => `$${n.toFixed(2)}`
const k = (n: number) => `${Math.round(n / 1000)}k`

/** What a receipt means, in a sentence or two for someone who has never seen one. */
export function tell(r: Receipt, soon = false): string {
  if (r.cold) return `An hour away let the cache go cold, so all ${k(r.cacheWrite ?? 0)} tokens were written again. Warm, that turn costs about 20 cents.`
  if (r.compacted) return 'Claude Code compacted the conversation on its way into this turn. The receipt keeps the size before and after.'
  if ((r.failures ?? 0) > 1) return 'Three edits failed in a row. The spinner said so while it happened, and the receipt still does when you scroll back.'
  if ((r.context ?? 0) >= 20_000) return `One log file put ${k(r.context ?? 0)} tokens into the conversation${soon ? '. Line 2 now counts the turns left before Claude Code compacts it (cmp)' : ', and the receipt marks the turn that read it'}.`
  return 'An ordinary turn: what it cost at API prices, and how much of its reading came from the prompt cache.'
}

type Script = { ask: string; doing: string; done: string; tools: [string, string, number][]; say: string }

const TURNS: Script[] = [
  { ask: 'A flat high tide counts twice. Fix turns().', doing: 'Baking', done: 'Baked',
    tools: [['Bash(bun test)', '1 fail, 11 pass', 900], ['Edit(src/tides.ts)', 'Added 6 lines, removed 2 lines', 1_300], ['Bash(bun test)', '12 pass', 700]],
    say: 'A flat top now counts once, at its first hour. All 12 tests pass.' },
  { ask: 'Print low water in the table too.', doing: 'Brewing', done: 'Brewed',
    tools: [['Read(src/table.ts)', 'Read 48 lines', 1_100], ['Edit(src/table.ts)', 'Added 9 lines', 1_200], ['Bash(bun test)', '14 pass', 600]],
    say: 'Each day now prints its lows beside its highs. I added two tests.' },
  { ask: 'Take the harbour from the command line.', doing: 'Cooking', done: 'Cooked',
    tools: [['Edit(src/cli.ts)', 'Added 11 lines', 1_500], ['Bash(bun src/cli.ts --harbour dover)', '4 turns today', 800]],
    say: '`--harbour` takes a name, and an unknown one lists the harbours it knows.' },
]
