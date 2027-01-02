// A session the page plays: the transcript, the prompt and what happens in it, on top of engine.ts. The
// lines g-line adds come from the mod itself. No DOM here.
import { width } from '../../hooks/core'
import { CACHE_SECONDS, COMPACTS_AT, EFFORTS, Engine, MODELS, dollars, plain } from './engine'
import type { Agent, Effort, Host, Machine, Mod, Model, Usage } from './engine'
import { clip, wide, wrap } from './screen'
import type { Line, Paint, Span } from './screen'

export type Entry =
  | { kind: 'you' | 'say' | 'note' | 'back'; text: string }
  | { kind: 'tool'; text: string; out?: string; bad?: boolean; live?: boolean }
  | { kind: 'close'; word: string; ms: number; done: string; line: string; fresh?: boolean; waits?: boolean }

/** What the paper under the screen prints: a turn's whole receipt, and a sentence about it. */
export type Told = { say: string; line?: string; sum?: 'reply'
  /** The terminal is too narrow for all of `line`, so the turn itself ends in less than this. */
  cut?: boolean }
export type Act = 'turn' | 'lunch' | 'fails' | 'reads' | 'agents' | 'compact' | 'day'
export type Screen = { lines: Line[]; pane?: { title: string; lines: Line[] }; menu: boolean }
export type Peer = { id: string; state: 'working' | 'waiting' | 'idle'; minutes: number; ctx: number; warm: number; model: string; effort: string }

export type Options = {
  mod: Mod; now: number; zone: string; machine?: Machine; host?: Host; id?: string; folder?: string
  /** A real wait between two frames; nothing in the tests. */
  hold?: (ms: number) => Promise<void>
  changed?: () => void
  config?: Record<string, unknown>
  /** Nothing of its own: no turns yet, as a session just opened. */
  bare?: boolean
  history?: boolean
  /** An ordinary turn on the screen when it opens. `away`: that was 70 minutes ago, and `comeback` runs the turn that pays for it. */
  shown?: boolean | 'away'
  breathe?: () => Promise<void>
  /** Words on closing lines and times come from here, so the build prints the same ones everywhere. */
  locale?: string
}

/** The next Friday 16:00 on the visitor's clock, or three days on when that is too near or too far to read well. */
export function weekEnd(now: number, zone: string): number {
  const offset = offsetOf(zone, now)
  const local = new Date(now + offset)
  const at = (days: number) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, 16) - offset
  const friday = at((5 - local.getUTCDay() + 7) % 7)
  const left = (friday - now) / 86_400_000
  return left > 1.5 && left < 5.5 ? friday : at(3)
}

/** Milliseconds east of UTC in `zone` at `ms`. */
export function offsetOf(zone: string, ms: number): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(ms).map(part => [part.type, Number(part.value)]))
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!) - Math.floor(ms / 1000) * 1000
}

const k = (n: number) => `${Math.round(n / 1000)}k`
const usd = (n: number) => `$${n.toFixed(2)}`
/** The hours a percent of the week is ahead of an even pace, so the week fills about six tenths of the way to its reset. */
const ahead = (now: number, resets: number) => { const gone = now - (resets - 7 * 86_400_000); return Math.round((100 * gone) / (gone + 0.6 * (resets - now))) }

/** Which figure a part of g-line's lines is. */
export function figure(text: string): string | undefined {
  const t = text.trim()
  if (/^(Opus|Sonnet|Haiku|Fable)/.test(t)) return 'model'
  if (/^(ctx|context)/.test(t)) return 'context'
  if (/cache/.test(t)) return 'cache'
  if (/^5h/.test(t)) return /reset|full/.test(t) ? 'five_hour_next' : 'five_hour'
  if (/^(wk|week)/.test(t)) return /reset|full/.test(t) ? 'seven_day_next' : 'seven_day'
  if (/^(compacts|cmp)/.test(t)) return 'compact'
  if (/^(agents|ag )/.test(t)) return 'agents'
  if (/others?\b|waiting/.test(t)) return 'others'
  if (/^⚠/.test(t)) return 'notices'
  if (/guard|effort capped|held|agents on/.test(t)) return 'guard'
  if (/@/.test(t)) return 'account'
  if (/^today/.test(t)) return 'today'
  if (/old$/.test(t)) return 'age'
  if (/^[\w./-]+\*?$/.test(t) && !t.startsWith('esc')) return 'git'
  return undefined
}

/** Everything this Claude Code answers at its prompt, and what the menu says of it. */
export const COMMANDS: readonly [string, string][] = [
  ['/g-line', 'open the pane'],
  ['/g-line settings', 'every setting, one key each'],
  ['/g-line card', 'a share card of this session'],
  ['/g-line audit', 'everything g-line did'],
  ['/g-line dashboard', 'two weeks on one page'],
  ['/g-line set pulse on', 'headlines under the prompt'],
  ['/g-line news', 'read them in the terminal'],
  ['/g-line set lines 1', 'one line instead of two'],
  ['/g-line set lines 2', 'two lines again'],
  ['/g-line set lines receipts', 'receipts only, no footer'],
  ['/g-line set receipt full', 'the long receipt'],
  ['/g-line set git on', 'the branch on line 2'],
  ['/g-line guard why', 'what your rules are doing'],
  ['/g-line guard simulate 5h 96', 'try them, spending nothing'],
  ['/g-line notices', 'heads-ups from your own command'],
  ['/g-line off', 'hide it'],
  ['/g-line on', 'show it again'],
  ['/g-line reset', 'back to the defaults'],
  ['/model sonnet', 'Sonnet 5.6'],
  ['/model opus', 'Opus 5.6'],
  ['/model haiku', 'Haiku 5.5'],
  ['/model fable', 'Fable 5.2'],
  ['/effort low', 'less thinking'],
  ['/effort max', 'the most'],
  ['/compact', 'summarise the conversation'],
  ['/clear', 'start a new one'],
]

export class Tape {
  entries: Entry[] = []
  told: Told = { say: '' }
  engine: Engine
  /** The running turn's spinner, when one runs. */
  live?: { word: string; at: number; from: number; out: number; fails: number; inTime: boolean; big?: string; compacted?: { before: number; after: number } }
  asking?: { tool: string; text: string; answer: (yes: boolean) => void }
  running?: Act | 'typed'
  peers: Peer[] = []
  turns = 0
  /** How wide the terminal stands, so that what is said of the lines is there to see. */
  columns = 120
  /** Set to finish what is playing at once. */
  rush = false
  warnedAt = 0
  /** Claude Code fell back to this model for the next turn. */
  served?: Model
  private script = 0
  private tail: Promise<void> = Promise.resolve()
  private heard = 0
  private opening = false
  /** What the last turn cost, when it rebuilt a cold cache. */
  private dear = 0
  /** What the last turn with a warm cache cost. */
  private usual = 0
  /** How many points of the 5-hour limit the last dear turn took. */
  took = 0
  private fiveFrom = 0
  /** The first turn the visitor sees. */
  private first = false
  /** The last turn's receipt, whole. */
  receipt = ''
  toast?: string
  private hold: (ms: number) => Promise<void>
  private readonly changed: () => void

  constructor(readonly options: Options) {
    this.hold = options.hold ?? (async () => {})
    this.changed = options.changed ?? (() => {})
    // What went on before the visitor came raises nothing on their screen.
    const host: Host = { ...options.host, notify: (text, title) => { this.warnedAt = this.engine.now; if (!this.opening) options.host?.notify?.(text, title) } }
    this.engine = new Engine(options.mod, options.now, options.zone, options.machine, host, options.id)
    const e = this.engine
    if (options.folder) e.folder = options.folder
    e.breathe = options.breathe
    e.weekResets = weekEnd(e.now, options.zone)
    e.week = ahead(e.now, e.weekResets)
    e.onPrompt = text => void this.enter(text)
    if (options.config) e.machine.write('~/.config/g-line/config.json', JSON.stringify(options.config), e.now)
  }

  /** Opens the session, with a turn or two behind it unless it is `bare`. */
  async open(): Promise<this> {
    const e = this.engine
    const away = this.options.shown === 'away' ? 70 * 60_000 : 0
    this.opening = true
    if (this.options.history) this.past()
    if (!this.options.bare) {
      e.now -= 31 * 60_000 + away
      e.hear(); e.cacheAt = e.now - 40_000; e.prefix = e.ctx = 126_000; e.cost = 0
      await e.start()
      // Five of them: g-line compares a turn with the last few only once it has that many.
      // Each as large a job as the one the page opens on, so that a turn's "7x recent" is 7 times what stands above it.
      const answers = 1_350, more = (answers - 700) * 15
      e.ctx -= more
      e.five -= dollars({ read: 0, write: more, output: more }, e.model) / e.allowance.five
      for (const [adds, minutes] of [[1_200, 5], [2_100, 7], [900, 4], [1_800, 8], [1_300, 6]] as const) {
        await e.turnStart('earlier')
        for (const one of [adds, 250, 250]) { await e.pass(8); await e.request(one, answers) }
        await e.pass(4)
        await e.turnEnd('done')
        await this.pass(minutes * 60 - 28)
      }
      e.now = this.options.now - away
    } else { e.hear(); await e.start() }
    await this.pass(1)
    if (this.options.shown) {
      const { hold } = this
      this.hold = async () => {}
      await this.turn()
      if (away) {
        await this.pass(70 * 60)
        this.told = { say: 'You are back after 70 minutes. The cache has gone cold meanwhile, so watch what one small question costs now.' }
      }
      this.hold = hold
      for (const entry of this.entries) if (entry.kind === 'close') entry.fresh = false
    }
    this.opening = false
    this.toast = undefined
    this.changed()
    return this
  }

  /** Thirteen earlier days on this machine, in the plugin store where g-line keeps them. */
  private past(): void {
    const { machine, now } = this.engine
    const offset = offsetOf(this.options.zone, now)
    const costs = [0, 14.8, 11.2, 0, 1.4, 9.7, 18.3, 12.9, 15.5, 8.2, 0, 0, 10.6, 13.1]
    const colds = [0, 3, 2, 0, 0, 1, 4, 2, 2, 1, 0, 0, 1, 2]
    costs.forEach((cost, back) => {
      if (cost) machine.put(`d:${new Date(now + offset - back * 86_400_000).toISOString().slice(0, 10)}:earlier`, { cost, turns: Math.round(cost * 4.6), tools: Math.round(cost * 21), colds: colds[back], agents: Math.round(cost / 3),
        ...(colds[back] ? { coldWhy: { 'keep-warm not set': colds[back] } } : {}) })
    })
  }

  time(ms: number): string { return new Date(ms).toLocaleTimeString(this.options.locale ?? [], { hour: 'numeric', minute: '2-digit', timeZone: this.options.zone }) }

  /** Moves the clock. The other sessions keep writing their heartbeats meanwhile. */
  async pass(seconds: number): Promise<void> {
    const { engine } = this
    for (const peer of this.peers) engine.machine.put(`s:${peer.id}`, { at: engine.now + seconds * 1000, state: peer.state, since: engine.now - peer.minutes * 60_000,
      ctx: peer.ctx, cacheUntil: Math.round(engine.seconds + peer.warm * 60), model: peer.model, effort: peer.effort })
    await engine.pass(seconds)
    this.listen()
  }

  private listen(): void {
    const last = this.engine.toasts.at(-1)
    if (this.engine.toasts.length > this.heard && last) { this.heard = this.engine.toasts.length; this.toast = last.text }
    // Hours go by in seconds here: a warning leaves with what it warned of.
    if (this.toast && /goes cold/.test(this.toast) && !this.cooling) this.toast = undefined
  }

  /** In the last minutes of the cache, and while the warning that says how many is still right. */
  get cooling(): boolean { return !this.engine.cold && this.engine.warmFor <= 330 && this.engine.now - this.warnedAt < 40_000 }

  /** Whether the lines under the prompt show this figure at the width the terminal has. */
  private async sees(key: string): Promise<boolean> { return (await this.says(key)) !== undefined }
  /** The figure's own words on those lines. */
  private async says(key: string): Promise<string | undefined> { return (await this.footer(this.columns)).flat().find(part => part.k === key)?.t.trim() }

  /** What a press in the terminal does, at once, whatever is playing. */
  async press(what: () => unknown): Promise<void> {
    await what()
    await this.engine.flush()
    this.listen()
    this.changed()
  }

  /** Nothing the page does to the session overlaps anything else it does. */
  private next<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(work)
    this.tail = run.then(() => undefined, () => undefined)
    return run
  }

  private async beat(wait: number, seconds = 0): Promise<void> {
    if (seconds) await this.pass(seconds)
    this.changed()
    if (!this.rush) await this.hold(wait)
  }

  /** The clock while nothing plays. */
  idle(seconds: number): Promise<void> {
    return this.next(async () => { if (!this.live) { await this.pass(seconds); this.changed() } })
  }

  /** Something is sent while you are away: the reply ends the lunch there and then. */
  private back = false

  play(act: Act): Promise<void> { this.rush = true; this.back ||= this.running === 'lunch' && act !== 'lunch'; return this.next(() => this.during(act, () => this[act]())) }

  private async during(act: Act | 'typed', work: () => Promise<void>): Promise<void> {
    this.rush = this.back = false
    this.running = act
    for (const entry of this.entries) if (entry.kind === 'close') entry.fresh = false
    try { await work() } finally { this.running = undefined; this.changed() }
  }

  /** Enter at the prompt. */
  enter(text: string): Promise<void> {
    this.rush = true
    this.back ||= this.running === 'lunch' && !text.startsWith('/')
    return this.next(() => this.during('typed', async () => {
      this.engine.typed = ''
      const said = text.trim()
      if (!said) return
      if (said.startsWith('/')) return this.command(said)
      const work = /^ship (it|the harbour table)/i.test(said) ? 'Shipped: the harbour table is out, and all 12 tests pass.' : undefined
      const known = work ?? KNOWN.find(([asks]) => asks.test(said))?.[1]
      await this.round({ ask: said, doing: 'Pondering', done: 'Pondered', tools: [['Read(README.md)', 'Read 62 lines', 700]],
        say: known ?? 'There is no model behind this page, but it can answer questions about g-line. Try `what is a prompt cache?`' })
      // On the paper as well: a narrow screen has room for only the end of an answer.
      if (known && !work && this.told.line !== undefined) this.told = { line: `❯ ${said}`, say: known }
    }))
  }

  /** A command from the page's own controls: what is typed at the prompt stays. */
  run(said: string): Promise<void> {
    this.rush = true
    return this.next(async () => { await this.command(said); this.changed() })
  }

  /** Changes something outside a turn (a switch on the page), in order with the rest. */
  change(work: (engine: Engine) => unknown): Promise<void> {
    return this.next(async () => { await work(this.engine); await this.pass(0.05); this.changed() })
  }

  private async command(said: string): Promise<void> {
    const e = this.engine
    const [name = '', ...rest] = said.slice(1).split(/\s+/)
    const args = rest.join(' ')
    if (name === 'g-line' || name === 'glanceline') await e.command(name, args)
    else if (name === 'model') {
      const model = (Object.keys(MODELS) as Model[]).find(one => args.toLowerCase().includes(one))
      if (!model) this.note('/model opus, sonnet, haiku or fable')
      else { e.model = model; await e.command('model', args); this.note(`Set model to ${MODELS[model].name}`) }
    } else if (name === 'effort') {
      const effort = EFFORTS.find(one => one === args.toLowerCase())
      if (!effort) this.note(`/effort ${EFFORTS.join(', ')}`)
      else { e.effort = effort; await e.command('effort', args); this.note(`Set effort to ${effort}`) }
    } else if (name === 'compact') return this.compact()
    else if (name === 'clear') { this.entries = []; await e.command('clear'); await e.clear(); this.told = { say: 'A new conversation. Nothing is cached yet, and the receipts start again.' } }
    else this.note(`/${name} isn't in this made-up Claude Code. Type / to see what is.`)
    await this.pass(0.2)
  }

  /** The visitor's first turn: one small question after 70 minutes away, under the bigger job that cost a seventh of it. */
  comeback(): Promise<void> {
    return this.next(() => this.during('turn', async () => {
      this.first = true
      this.engine.five = this.shownFive() + 0.1
      await this.type(SMALL.ask)
      await this.round(SMALL)
      this.first = false
      // Far from the next whole percent, so that the ordinary turn after it doesn't seem to move the limit more.
      this.engine.five = Math.floor(this.engine.five) + 0.15
    }))
  }

  note(text: string): void { this.entries.push({ kind: 'note', text }) }

  // ---- what can happen

  private async type(text: string): Promise<void> {
    for (let i = 3; i < text.length + 3 && !this.rush; i += 3) { this.engine.typed = text.slice(0, i); await this.beat(26) }
    if (!this.rush) await this.hold(220)
    this.engine.typed = ''
  }

  /** The 5-hour figure Claude Code last reported, which is the one on the line. */
  private shownFive(): number { return this.engine.told?.find(one => one.kind === 'five_hour')?.percentUsed ?? Math.floor(this.engine.five) }

  /** Sends a prompt. False when a guard rule held it. */
  private async begin(ask: string, word: string, say = 'Running. The spinner counts its tools, its context and your 5-hour limit.', line?: string): Promise<boolean> {
    const e = this.engine
    this.toast = undefined
    const sent = await e.submit(ask)
    this.entries.push({ kind: 'you', text: ask })
    if (sent.drop) {
      // Claude Code puts a refused prompt back in the box.
      this.engine.typed = ask
      this.entries.push({ kind: 'back', text: sent.drop })
      this.told = { say: 'The guard sent your prompt back before it cost anything. Enter it again and it goes through: your rule, your call.' }
      return false
    }
    this.told = { line, say }
    this.fiveFrom = this.shownFive()
    this.live = { word, at: e.now, from: e.ctx, out: 0, fails: 0, inTime: this.warnedAt > e.cacheAt && !e.cold }
    await e.turnStart(ask)
    if (e.ctx >= COMPACTS_AT * 0.97) {
      const before = e.ctx
      await e.compact('auto')
      this.live.compacted = { before, after: e.ctx }
      this.live.from = e.ctx
      this.note('Conversation compacted')
    }
    return true
  }

  private async tool(text: string, out: string, adds: number, o: { output?: number; bad?: boolean } = {}): Promise<boolean> {
    const e = this.engine
    const [, name = 'Bash', on = ''] = /^(\w+)\((.*)\)$/.exec(text) ?? []
    this.settle()
    const last = this.entries.at(-1)
    const went = await e.request(adds, o.output ?? 420, this.served)
    if (!went) return false
    // A request carries what the tool before it printed.
    if (adds >= 10_000 && last?.kind === 'tool') this.live!.big = last.text
    this.live!.out += o.output ?? 420
    this.entries.push({ kind: 'tool', text, out, bad: o.bad, live: true })
    await e.tool(name, name === 'Bash' ? { command: on } : { file_path: `/home/you/tide/${on}` }, o.bad)
    if (o.bad) this.live!.fails += 1
    return true
  }

  private settle(): void { for (const entry of this.entries) if (entry.kind === 'tool') entry.live = false }

  private async end(past: string, text: string, output = 520): Promise<void> {
    const e = this.engine
    const live = this.live!
    this.settle()
    await e.request(600, output, this.served)
    const turn = e.turn!
    const model = e.model
    const { line, ms } = await e.turnEnd(text)
    this.live = undefined
    this.turns += 1
    const done = this.time(e.now)
    const waits = this.waiting
    this.entries.push({ kind: 'say', text }, { kind: 'close', word: past, ms, done, line, fresh: true, waits })
    const five = Math.floor(e.five) - this.fiveFrom
    if (turn.cold) this.took = five
    const whole = plain((await this.close({ kind: 'close', word: past, ms, done, line, waits }, 400)))
    const receipt = whole.slice(waits ? WAITING.length : whole.indexOf(done) + done.length).replace(/ {2,}/g, ' ').trim().replace(/^· /, '')
    const filling = e.ctx > COMPACTS_AT * 0.6 && e.ctx - live.from >= 20_000
    this.told = { line: receipt, say: this.tell(receipt, live, turn, model) + (filling ? await this.sees('compact') ? ` Under the prompt, \`${await this.says('compact')}\` counts the turns left before Claude Code sums the conversation up.` : ' In a wider terminal the row under the prompt counts the turns left before Claude Code sums it up.' : '') }
    // What the terminal has room for, beside the whole.
    const here = await this.close({ kind: 'close', word: past, ms, done, line, waits }, this.columns)
    this.told.cut = here.filter(part => part.k === 'receipt').flatMap(part => part.t.split(' · ')).length < receipt.split(' · ').length
    this.receipt = receipt
    const spent = Number(/\$([\d.]+)/.exec(receipt)?.[1] ?? 0)
    this.dear = /cache cold/.test(receipt) ? spent : 0
    if (!this.dear && spent) this.usual = spent
  }

  /** Work of a background agent still going when the turn ended. */
  private get waiting(): boolean { return this.engine.agents.some(agent => agent.background && agent.status === 'running') }

  /** What a receipt means, in a sentence or two for someone who has never seen one. */
  private tell(receipt: string, live: NonNullable<Tape['live']>, turn: NonNullable<Engine['turn']>, model: Model): string {
    const warm = dollars({ read: turn.usage.read + turn.usage.write * 0.97, write: turn.usage.write * 0.03, output: turn.usage.output }, model)
    if (live.compacted) return 'Claude Code compacted the conversation on its way into this turn. The receipt keeps the size before and after.'
    if (this.served && turn.cold) return `You asked for ${MODELS[model].name} and ${MODELS[this.served].name} answered, as happens when a model is overloaded. Without the receipt you might never know, and its cache had to be written from nothing.`
    if (/guard: effort/.test(receipt)) return 'Your own rule lowered the effort for this turn, and the receipt says so. Nothing else about it changed.'
    if (turn.why === 'summary') return `The first turn after a compaction writes the summary into the cache, ${k(turn.usage.write)} tokens of it. From here on it is read again at a fraction of that.`
    if (turn.why === 'new') return 'The first turn of a conversation has no cache to read, so it writes one. The next turns read it.'
    const size = /rebuilt (\d+k)/.exec(receipt)?.[1] ?? k(turn.usage.write), little = warm < 1 ? `${Math.max(1, Math.round(warm * 100))} cents` : usd(warm)
    if (turn.cold && turn.why === 'model') return `Each model keeps a cache of its own, so all ${size} tokens were written again. From a warm cache, that turn costs about ${little}.`
    const cost = /\$[\d.]+/.exec(receipt)?.[0] ?? 'this much'
    if (turn.cold && this.first) return `One small question took ${this.took}% of your 5-hour limit, ${cost} at API prices. The bigger job before it took under 1%, ${usd(this.usual)}. Claude keeps a conversation in its prompt cache for an hour, and you were away for 70 minutes. So this turn wrote all of it again, ${size} tokens.`
    if (turn.cold) return `${/\$/.test(receipt) ? `This turn cost ${cost}, because it` : 'This turn'} came after the cache had gone cold. Claude keeps your conversation in a prompt cache for an hour. After that, the next turn writes all of it again, here ${size} tokens. From a warm cache it costs about ${little}.`
    if (live.fails > 1) return `${live.fails === 3 ? 'Three' : live.fails} edits failed in a row. The spinner said so while it happened, and the receipt still does when you scroll back.`
    if (live.inTime) return `You replied in time. After the hour, the same turn would have cost ${usd(dollars({ read: 0, write: live.from + turn.usage.write, output: turn.usage.output }, model))}, with the whole conversation written again.`
    const grew = this.engine.ctx - live.from
    if (grew >= 20_000) return `${live.big ? `${live.big} put` : 'This turn put'} ${k(grew)} tokens into the conversation, and every later turn reads them again. The receipt marks the turn that did it.${/acct Δ/.test(receipt) ? ' "acct Δ" is how far your account\'s limits moved meanwhile.' : ''}`
    if (this.waiting) return 'An agent is still at work in the background. Its cost can\'t be told apart from this turn\'s, so g-line gives no price rather than a guess.'
    if (/agent/.test(receipt)) return 'The agents this turn started are on its receipt, beside what it cost.'
    if (this.dear) return `With the cache warm again, ${this.running === 'typed' ? 'this turn cost' : 'a whole job costs'} ${/\$[\d.]+/.exec(receipt)?.[0] ?? 'far less'}, not ${usd(this.dear)}${this.took > 1 ? `, and ${this.running === 'typed' ? 'took' : 'takes'} under 1% of your 5-hour limit, not ${this.took}%` : ''}. On a flat plan nobody bills you the dollars. They show which turns eat into your limits.`
    return 'An ordinary turn: what it cost at API prices, and how much of its reading came from the prompt cache.'
  }

  private async round(t: Script): Promise<void> {
    if (!(await this.begin(t.ask, t.doing))) return
    await this.beat(420, 1)
    for (const [text, out, adds] of t.tools) {
      if (!(await this.tool(text, out, adds))) break
      for (let i = 0; i < 3; i++) await this.beat(260, 1)
    }
    if (!t.tools.length) for (let i = 0; i < 4; i++) await this.beat(260, 1)
    await this.end(t.done, t.say)
  }

  async turn(): Promise<void> {
    const t = TURNS[this.script++ % TURNS.length]!
    await this.type(t.ask)
    await this.round(t)
  }

  async fails(): Promise<void> {
    const ask = 'Rename the hour column to time.'
    await this.type(ask)
    if (!(await this.begin(ask, 'Tinkering', 'Running. Watch the spinner count the edits that miss.'))) return
    await this.beat(380, 1)
    for (let i = 1; i <= 3; i++) {
      await this.tool('Edit(src/table.ts)', 'Error: String to replace not found in file.', 500, { bad: true, output: 380 })
      await this.beat(420, 1); await this.beat(420, 1)
    }
    await this.beat(1500, 1)
    await this.tool('Read(src/table.ts)', 'Read 48 lines', 900)
    await this.beat(420, 1)
    await this.tool('Edit(src/table.ts)', 'Updated 1 line', 500)
    await this.beat(420, 1)
    // Gone by now, as Claude Code's toasts are: the receipt is where it stood.
    this.toast = undefined
    await this.end('Cooked', 'Renamed. The file had changed since I last read it, so my first three edits missed.')
  }

  async reads(): Promise<void> {
    const ask = 'Why did last night\'s replay drift? Read the log.'
    await this.type(ask)
    if (!(await this.begin(ask, 'Perusing', 'Running. Claude is reading 9,214 lines, and the spinner shows what they add to the context.'))) return
    await this.beat(420, 1)
    await this.tool('Read(logs/replay.ndjson)', 'Read 9,214 lines', 1_200)
    await this.beat(500, 2)
    await this.tool('Grep(02:14)', 'Found 3 lines', 88_000)
    for (let i = 0; i < 4; i++) await this.beat(260, 1)
    await this.end('Crunched', 'The replay fell behind at 02:14, when the gauge sent the same hour twice.', 900)
  }

  async agents(): Promise<void> {
    const e = this.engine
    const ask = 'Check all four harbours. Send agents, and leave one sweeping the old logs.'
    await this.type(ask)
    if (!(await this.begin(ask, 'Herding', 'Running. Two agents answer before the turn ends, and a third goes on after it.'))) return
    await this.beat(420, 1)
    await e.request(900, 620)
    const sweep = await e.spawn('Sweep the old logs', 'general-purpose', true)
    const pair = [await e.spawn('Check Dover and Cork', 'general-purpose', false), await e.spawn('Check Brest and Bergen', 'general-purpose', false)]
    // Another model than the session's own, where a guard rule chose it: named, as Claude Code does.
    const on = (agent: Agent) => { const named = Object.entries(MODELS).find(([short, one]) => agent.model === short || agent.model === one.id); return named && named[0] !== e.model ? ` · ${named[1].name}` : '' }
    for (const agent of [sweep, ...pair]) this.entries.push({ kind: 'tool', text: `Agent(${agent.description})`, out: `${agent === sweep ? 'Running in the background' : 'Running…'}${on(agent)}`, live: true })
    await this.pass(0.2)
    this.told = { say: `Three agents at work. The spinner counts them${await this.sees('agents') ? ', and so does the line under the prompt' : ''}.` }
    for (let i = 0; i < 9; i++) await this.beat(300, 2)
    for (const agent of pair) {
      await e.agentDone(agent)
      const row = this.entries.findLast(entry => entry.kind === 'tool' && entry.text.includes(agent.description))
      if (row?.kind === 'tool') { row.out = `Done (11 tool uses · 24k tokens · 18s)${on(agent)}`; row.live = false }
      await this.beat(620, 3)
    }
    await e.request(3_800, 520)
    await this.beat(300, 1)
    await this.end('Herded', 'All four harbours agree with their tables. The sweep is still going in the background.')
    await this.beat(2600, 20)
    await e.agentDone(sweep)
    const row = this.entries.findLast(entry => entry.kind === 'tool' && entry.text.includes(sweep.description))
    if (row?.kind === 'tool') { row.out = `Done (38 tool uses · 61k tokens · 52s)${on(sweep)}`; row.live = false }
    await this.beat(0, 1)
  }

  async compact(): Promise<void> {
    const e = this.engine
    const before = e.ctx
    await this.type('/compact')
    this.entries.push({ kind: 'you', text: '/compact' })
    this.live = { word: 'Compacting conversation', at: e.now, from: e.ctx, out: 0, fails: 0, inTime: false }
    for (let i = 0; i < 6; i++) await this.beat(240, 3)
    this.live = undefined
    await e.compact('manual')
    this.note('Conversation compacted')
    this.told = { say: `${k(before)} tokens became a summary of ${k(e.ctx)}. The row under the prompt says so, and the next turn's receipt keeps both sizes.` }
    await this.beat(0, 16)
  }

  /** An hour and ten minutes away. The clock runs; the cache runs out. */
  async lunch(): Promise<void> {
    const e = this.engine
    this.toast = undefined
    if (e.cold) {
      this.told = { say: 'Another hour away. A cold cache stays cold until a turn rebuilds it. Run one and read its receipt.' }
      for (let i = 0; i < 24; i++) await this.beat(60, 150)
      return
    }
    const warm = this.warms
    this.told = { say: 'You left for lunch. The cache countdown is running.' }
    while (e.warmFor > 330) { await this.beat(70, Math.min(75, e.warmFor - 299)); if (this.back) return; if (this.warms > warm) break }
    if (this.warms > warm) {
      this.told = { say: `Keep-warm re-read the ${k(e.ctx)} tokens for ${usd(dollars({ read: e.ctx, write: 0, output: 4 }, e.model))}, and the hour starts again. Your conversation stays warm while you eat.` }
      for (let i = 0; i < 24 && !this.back; i++) await this.beat(70, 60)
      return
    }
    while (this.warnedAt <= e.cacheAt && !e.cold) { await this.beat(90, 10); if (this.back) return }
    if (!e.cold) {
      this.told = { say: `Only minutes left, so g-line raises a notification. A reply now saves the cache. After that, the next turn writes all ${k(e.ctx)} tokens again.`, sum: 'reply' }
      for (let i = 0; i < 24; i++) { await this.beat(150, 1); if (this.back) return }
      while (!e.cold) { await this.beat(80, 12); if (this.back) return }
    }
    this.told = { say: 'The cache has gone cold, and the row under the prompt says what your next turn will write again. Run one and read its receipt.' }
    for (let i = 0; i < 12; i++) await this.beat(60, 55)
  }

  /** Re-reads keep-warm has made in this session: the cache was touched with no turn of ours. */
  private get warms(): number { return this.engine.warms }

  /** Eight hours in half a minute, for watching the figures run. */
  async day(): Promise<void> {
    const e = this.engine
    const from = { cost: e.cost, turns: this.turns, at: e.now }
    let colds = 0
    this.told = { say: 'A working day in half a minute. Watch the windows fill, the 5-hour one come back, and the cache run out over lunch.' }
    const gaps = [6, 11, 4, 18, 7, 72, 5, 9, 14, 6, 65, 8, 12, 5, 21, 7, 10, 62, 6, 9]
    for (const [i, gap] of gaps.entries()) {
      if (this.rush) break
      const t = i % 4 === 2 ? LOG : TURNS[i % TURNS.length]!
      if (!(await this.begin(t.ask, t.doing, this.told.say, this.told.line))) break
      for (const [text, out, adds] of t.tools) { await this.tool(text, out, t === LOG ? adds : adds * 3); await this.beat(90, 40 + i * 4) }
      await this.end(t.done, t.say, 1_100)
      if (this.dear) colds += 1
      this.told = { line: this.receipt, cut: this.told.cut, say: `Turn ${i + 1} of ${gaps.length}. ${this.dear ? 'It came after more than an hour away, so it wrote the whole conversation again.' : 'A working day in half a minute: watch the windows fill, and the 5-hour one come back.'}` }
      // The account's other sessions spend too.
      for (let m = 0; m < gap && !this.rush; m += 2) { e.five = Math.min(99, e.five + 0.36); e.week = Math.min(99, e.week + 0.05); await this.beat(34, 120) }
    }
    const hours = Math.round((e.now - from.at) / 3_600_000)
    this.told = { say: `${hours} hours: ${this.turns - from.turns} turns, ${usd(e.cost - from.cost)} at API prices, and ${colds} of them rebuilt a cold cache. Scroll back in a real session and every receipt is still on its turn.` }
  }

  // ---- the screen

  private async close(entry: Extract<Entry, { kind: 'close' }>, columns: number): Promise<Line> {
    const own = entry.waits ? WAITING : `✻ ${entry.word} for ${span(entry.ms)} · done ${entry.done}`
    const [line = []] = await this.engine.draw('TurnDuration', { word: entry.word, durationMs: entry.ms }, columns, () => [[{ t: own, c: 'dim' }]], entry.line)
    return clip(line, columns).map((part, i) => (i && part.t.trim() && part.t.trim() !== '·' ? { ...part, k: 'receipt', ...(entry.fresh ? { fresh: true } : {}) } : part))
  }

  /** Claude Code's hint line and the rows g-line puts under it. */
  async footer(columns: number): Promise<Line[]> {
    const working = Boolean(this.live)
    const hint = working ? (columns < 74 ? 'esc to interrupt' : '(shift+tab to cycle) · esc to interrupt') : '(shift+tab to cycle)'
    let modes: string[] = []
    await this.engine.draw('SessionMode', { modes: [] }, columns, p => { modes = p.modes; return [] })
    const lines = await this.engine.draw('PromptHint', { hint, isDraft: Boolean(this.engine.typed), isWorking: working }, columns - 4, p => {
      const line: Line = [{ t: '⏵⏵ auto mode on', c: 'warning' }, ...modes.map((mode: string): Span => ({ t: ` · ${mode}`, c: 'dim', k: figure(mode) })), { t: hint.startsWith('(') ? ' ' : ' · ', c: 'dim' }]
      const [lead, ...rest] = String(p.hint).split(' · ')
      line.push({ t: lead!, c: 'dim' })
      for (const part of [...rest, ...(p.tail ? String(p.tail).split(' · ') : [])]) line.push({ t: ' · ', c: 'dim' }, { t: part, c: 'dim', k: figure(part) })
      return [clip(line, columns - 2)]
    })
    return lines.map((line, i) => [{ t: '  ' }, ...(i ? line.map(part => (part.k || part.press ? part : { ...part, k: figure(part.t) })) : line)])
  }

  private async spinner(columns: number): Promise<Line> {
    const live = this.live!
    const took = Math.max(1, Math.round((this.engine.now - live.at) / 1000))
    const glyph = '✶✻✽✻'[took % 4]!
    const end = ` (${took}s${live.out ? ` · ↓ ${live.out >= 1000 ? `${(live.out / 1000).toFixed(1)}k` : live.out} tokens` : ''})`
    const [line = []] = await this.engine.draw('Spinner', { word: live.word, suffix: '…', mode: 'responding' }, columns, p => {
      const extra = String(p.suffix).replace(/^…/, '')
      const room = columns - width(live.word) - 3
      const tail = width(extra) + width(end) <= room ? end : width(extra) + 6 <= room ? ` (${took}s)` : ''
      return [[{ t: `${glyph} ${live.word}…`, c: 'claude' }, ...clip([{ t: extra, c: 'claude', k: 'spinner' }], room), { t: tail, c: 'dim' }]]
    })
    return line
  }

  /** The newest receipt, as wide as it gets. */
  async last(columns: number): Promise<Line | undefined> {
    const entry = this.entries.findLast(one => one.kind === 'close')
    if (entry?.kind !== 'close') return undefined
    const line = await this.close({ ...entry, fresh: false }, columns)
    return line.map(part => ({ ...part, t: part.t.replace(/^ {3,}$/, '') })).filter(part => part.t)
  }

  /** Starts a turn and leaves it running. */
  async work(ask: string, word: string, tool: string, out: string): Promise<void> {
    await this.next(async () => { if (await this.begin(ask, word)) { await this.beat(0, 1); await this.tool(tool, out, 900) } })
  }

  /** Lets time pass whatever is going on. */
  wait(seconds: number): Promise<void> { return this.next(async () => { await this.pass(seconds); this.changed() }) }

  /** Claude stops to ask before a command. Resolves with the answer. */
  async ask(text: string): Promise<boolean> {
    if (!this.live) await this.work('Ship it once the tests pass.', 'Stewing', 'Bash(bun test)', '14 pass')
    await this.engine.asks('Bash', { command: text })
    const yes = await new Promise<boolean>(done => { this.asking = { tool: 'Bash', text, answer: done }; this.changed() })
    this.asking = undefined
    await this.next(async () => {
      if (yes) await this.tool(`Bash(${text})`, 'Deployed in 4.1s', 700)
      else this.note('You said no')
      await this.beat(300, 2)
      await this.end('Stewed', yes ? 'Shipped. All 14 tests passed first.' : 'Left as it is. Nothing was shipped.')
      await this.beat(0, 16)
    })
    return yes
  }

  /** The commands that start with what is typed, while it starts with a slash. */
  menu(rows = 6): readonly [string, string][] {
    const { typed } = this.engine
    if (!typed.startsWith('/')) return []
    return COMMANDS.filter(([name]) => name.startsWith(typed.trimEnd()) && name !== typed.trimEnd()).slice(0, rows)
  }

  /** The screen: the transcript's tail over the prompt box and the lines under it. */
  async screen(columns: number, rows: number, press: { pick?: (text: string) => void; above?: number } = {}): Promise<Screen> {
    const e = this.engine
    const rule: Line = [{ t: '─'.repeat(columns), c: 'rule' }]
    const menu = this.menu()
    let box: Line[]
    if (this.asking) {
      const { tool, text, answer } = this.asking
      const yes = () => answer(true), no = () => answer(false)
      box = [[{ t: '─'.repeat(columns), c: 'permission' }], [{ t: ` ${tool} command`, c: 'permission', b: true }], [], [{ t: `   ${text}` }], [], [{ t: ' Do you want to proceed?' }],
        [{ t: ' ❯ ', c: 'permission', press: yes }, { t: '1. Yes', c: 'permission', press: yes }], [{ t: '   2. No', press: no }], []]
    } else {
      const typed = e.typed || ''
      const prompt = wrap([{ t: typed }], columns - 4).map((row, i): Line => [{ t: i ? '  ' : '❯ ' }, ...row])
      if (/ $/.test(typed)) prompt.at(-1)!.push({ t: ' ' })
      prompt.at(-1)!.push({ t: ' ', k: 'caret' })
      if (!typed && e.offered) prompt.at(-1)!.push({ t: e.offered, c: 'dim', press: () => press.pick?.(e.offered) })
      const under = menu.length
        ? menu.map(([name, what]): Line => { const go = () => press.pick?.(name); return clip([{ t: `  ${name}`.padEnd(Math.min(36, Math.floor(columns * 0.55))), c: 'permission', press: go }, { t: what, c: 'dim', press: go }], columns) })
        : await this.footer(columns)
      box = [rule, ...prompt, rule, ...under]
    }
    const room = press.above ?? Math.max(1, rows - box.length)
    // From the newest up, until the screen is full.
    let above: Line[] = [[]]
    if (this.live) above.unshift([], await this.spinner(columns))
    for (let i = this.entries.length - 1; i >= 0 && above.length < room; i--) above.unshift([], ...(await this.entry(this.entries[i]!, columns)))
    above = above.slice(-room)
    while (above.length < room) above.unshift([])
    return { lines: [...above, ...box], menu: menu.length > 0 }
  }

  /** The pane g-line opened, drawn for `columns`. */
  async pane(columns: number): Promise<{ title: string; lines: Line[] } | undefined> {
    const { pane } = this.engine
    if (!pane) return undefined
    return { title: pane.title, lines: await this.engine.draw('Pane', { bodyColumns: columns, scroll: { bodyRows: 26, offset: 0 } }, columns, () => [], pane.id) }
  }

  private async entry(entry: Entry, columns: number): Promise<Line[]> {
    const under = (text: string, lead: Span, c?: Paint) => wrap(code(text, c), columns - wide([lead]) - 1).map((row, i): Line => [i ? { t: ' '.repeat(wide([lead])) } : lead, ...row])
    switch (entry.kind) {
      case 'you': return under(entry.text, { t: '❯ ', c: 'dim' }).map(row => row.map(part => ({ ...part, k: 'you' })))
      case 'tool': return [clip([{ t: '● ', c: entry.live ? 'white' : entry.bad ? 'error' : 'success' }, { t: entry.text, b: true }], columns),
        ...(entry.out ? under(entry.out, { t: '  ⎿  ', c: 'dim' }, entry.bad ? 'error' : 'dim') : [])]
      case 'say': return under(entry.text, { t: '● ', c: 'white' })
      case 'note': return under(entry.text, { t: '✻ ', c: 'dim' }, 'dim')
      case 'back': return under(entry.text, { t: '  ⎿  ', c: 'dim' }, 'warning')
      default: return [await this.close(entry, columns)]
    }
  }
}

/** Backticks paint as code. */
const code = (text: string, c?: Paint): Line => text.split('`').map((part, i): Span => ({ t: part, ...(i % 2 ? { c: 'permission' as Paint } : c ? { c } : {}) })).filter(part => part.t)

/** A turn's length as Claude Code writes it. */
export function span(ms: number): string {
  const s = Math.floor(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

/** Claude Code's closing line while a background agent is still at work. */
const WAITING = '✻ Waiting for 1 background agent to finish'

/** Questions about g-line, answered at the made-up prompt. The first that matches. */
const KNOWN: readonly [RegExp, string][] = [
  [/privacy|private|\bsafe|secur|telemetry|track|my (code|prompts?|files)|\bdata\b|see my|read my|leaves?\b|network|(phone|call)s? home|send (my|any|it|stuff)|upload|collect|\bspy|malware|\btrust (it|this|you|g-?line)|permission/i, 'g-line draws its lines from figures Claude Code hands it: tokens, turns, tool calls. It never asks for your prompts, Claude\'s answers or your files, and as installed it sends nothing anywhere. Any plugin could read more, so look for yourself: the source is open. \`/g-line audit\` lists what it did.'],
  [/keep-?warm/i, 'Keep-warm re-reads your conversation while you are away, so its cache never runs out. Each re-read is a small request on your plan, which is why it stays off until you ask for it. Further down this page you can switch it on and wait.'],
  [/codex|cursor|gemini|copilot|aider|opencode|other (tools?|agents?|clis?)/i, 'No, only in Claude Code. g-line runs inside it and draws on its own lines.'],
  [/vs ?code|jetbrains|ide\b|editor|desktop|terminal|ghostty|iterm|tmux|windows\b(?! (run|end|reset|close))|\bmac|linux|\bweb\b|phone/i, 'It works in a terminal, including the one in your editor. Claude Code lets plugins draw on a turn\'s last line only there, so the Desktop app and the VS Code chat panel show no receipts. It is not tested on Windows.'],
  [/status ?line|hud\b|ccusage|powerline|(compare|different|better|versus|\bvs\b)/i, 'A status line is one row that changes. g-line also writes on each turn\'s own last line, so you can scroll back and see what it cost. If you have a status line, it stays, and g-line\'s lines go under it. The others are compared further down this page.'],
  [/slow|speed|lag\b|latency|performance|heavy/i, 'It doesn\'t hold up a turn. It reads figures Claude Code already has and writes them on lines already on your screen.'],
  [/(turn|switch) (it |them |this |the \w+ )?off|hide|disable|too much|less on/i, '`/g-line settings` turns each part on or off with one key. Try it here, or open the `Parts` tab.'],
  [/colou?r|theme|dark|light mode|look\b/i, 'It uses your Claude Code theme. Open the `Look` tab and pick another.'],
  [/recent\b|median|\b\d+x\b|outlier/i, '`7x recent` means this turn cost seven times what your recent turns usually do. It shows from three times up.'],
  [/(cheap|best|which|other|smaller).*model|sonnet|haiku|opus|fable/i, 'Open the `Model` tab, pick one and run the same turn. Its receipt shows the price on that model.'],
  [/today|this (week|month)|so far|history|yesterday|total|(have|did) i (spen[dt]|use)/i, '`/g-line` shows today and this week. `/g-line dashboard` shows two weeks, day by day. Try either here.'],
  [/\bguard|\brules?\b|budget|stop me|hold/i, 'You can write rules: at 20% left lower the effort, at 5% left hold my prompts. Without a rule g-line only watches. Further down this page you can write one and try it.'],
  [/pulse|news|headline/i, 'Pulse is one row of headlines under the prompt, off until you want it. `/g-line news` opens the reader.'],
  [/receipt/i, 'The receipt is the last line of a turn: what it cost, and what stood out. A quiet turn gets a short one. It stays in the scrollback, so you can find the dear turn later.'],
  [/\bagents?\b/i, 'While agents run, the lines count the ones at work and the ones that wait. A turn\'s price is left out when agents overlap it, because nobody can say whose it was. Press `Send agents`.'],
  [/uninstall|remove|get rid|delete it/i, 'Type `/plugin uninstall g-line`.'],
  [/\bupdat|upgrade|new(er|est)? version|latest/i, 'In your shell, `claude plugin update g-line@g-line`. Or open `/plugin`, go to Marketplaces and turn on auto-update for g-line.'],
  [/official|open.?source|anthropic|source code|github|who (made|wrote|built)/i, 'It is an independent project by lifeofgurpreet, not made or endorsed by Anthropic. The source is open, under the MIT licence: github.com/lifeofgurpreet/g-line.'],
  [/\bacct\b|account|Δ/i, '`acct Δ 5h ~+2%` is how far your account\'s 5-hour limit moved while that turn ran. It counts everything on the account, other sessions too, so it says `~`.'],
  [/api key|bedrock|vertex|foundry/i, 'Yes. With an API key there are no plan limits to show, so you get the price, the cache and the context. The cache then lasts five minutes by default, and g-line counts down the one you have.'],
  [/(claude|model) (see|read|know)/i, 'Only if you turn on `claude_reads`. Then Claude can look up g-line\'s figures: your limits, the cache, the context. Otherwise what g-line draws never reaches it.'],
  [/(use|cost|spend|burn|eat|take)s? .*\btokens?|tokens? .*(itself|g-?line)/i, 'No, g-line spends none of your tokens. Only an option you turn on does, such as keep-warm, and it says what each re-read cost.'],
  [/accura|exact|reliable|trust|correct|estimate/i, 'The figures are Claude Code\'s own, read as it reports them. A projection has a `~`. A price that agents overlapped is left out, not guessed.'],
  [/^(?!.*\bwhy\b).*(when|will|do).*run out/i, 'Line 2 says it: `wk full in ~1d 19h` is when the week\'s limit is used up at your rate so far, and `back Tue` is when it comes back. Drag the slider under "Will I run out" to try other weeks.'],
  [/install|set ?up|download|how do i (get|use|start)|get started/i, 'Type `/plugin install g-line --marketplace lifeofgurpreet/g-line` at the Claude Code prompt. The first receipt is on your next turn.'],
  [/\bcache/i, 'Every request sends Claude the whole conversation. The prompt cache keeps it ready for an hour, and re-reading it costs a fortieth of writing it. Stay away longer and your next turn writes all of it again. Press `Go to lunch` and see.'],
  [/\bfree\b|licen[cs]e|(g-?line|plugin|this|it) costs?\b|(price|cost|pay|buy) (of|for) (g-?line|this|it|the plugin)|how much (is|does) (g-?line|this|it)/i, 'g-line is free, under the MIT licence. The dollars on a receipt are what the turn would cost at API prices.'],
  [/\bpay|charge|bill|subscri|flat|\bplan\b|\bpro\b|\bmax\b|dollar|\$/i, 'On a subscription nobody bills you the dollars on a receipt. They are what the turn would cost at API prices, and they show which turns use up your limits fastest.'],
  [/expensive|dear|cost|price|why.*(much|high)/i, 'The receipt says why. Usually the cache went cold while you were away, a big file came in, or you changed the model. The price is at API rates: on a subscription nobody bills you that.'],
  [/context|\bctx\b|compact/i, '`ctx` is how full the conversation is. When it gets full, Claude Code sums it up and carries on from the summary. g-line counts the turns left before that.'],
  [/(stop|avoid|stretch|save|last|lower|reduce|cut|less|longer|change|tips?|advice|without|how (do|can|should) i).*(limit|week|quota|usage|tokens?|5h|wk)|(limit|week|quota|usage).*(last|longer|stretch)/i, 'Five things help most. Answer within the hour, or `/compact` before a long break, so the cache never goes cold on a big conversation. `/clear` when you start something new. Keep huge files out. Send fewer agents. Use a smaller model or a lower `/effort` for small jobs; a guard rule can do that for you when a limit runs low.'],
  [/(limit|week|quota|usage|5h|wk).*(fast|quick|soon|gone|burn|eat|drain)|(why|what|which).*(eats?|burns?|drains?|uses?|using)\b.*(limit|week|quota|usage)|why.*\b(run|ran|running) out/i, 'Your receipts say. `acct Δ` is how far your limits moved while that turn ran: `acct Δ 5h ~+2%`. The big ones are mostly a cache that went cold, a huge file, many agents or a dearer model. `/g-line` lists your last turns side by side.'],
  [/limit|\b5h\b|\bwk\b|weekly?|hour|reset|quota|usage/i, '`5h` and `wk` are your plan\'s two limits: how much is used, when each comes back, and whether you\'ll run out first at this rate.'],
  [/what('s| is| does| are)? (this|that|it|g-?line)|what can (you|it)|who (are|made)|^(hi|hello|hey|help|test)\b|explain/i, 'g-line is a free plugin for Claude Code. It writes what each turn cost on the turn\'s own last line, and keeps your cache, context and limits under the prompt.'],
]

export const TTL = CACHE_SECONDS

type Script = { ask: string; doing: string; done: string; tools: [string, string, number][]; say: string }

/** In the long day, a turn that reads something large. */
const LOG: Script = { ask: 'Read last night\'s log. Anything odd?', doing: 'Perusing', done: 'Perused',
  tools: [['Read(logs/gauge.ndjson)', 'Read 3,106 lines', 1_200], ['Grep(retry)', 'Found 2 lines', 26_000]],
  say: 'Two retries at 02:14, both answered. Nothing else.' }

/** What a cold cache makes dear: a question with no work in it. */
const SMALL: Script = { ask: 'Which harbour runs highest?', doing: 'Brewing', done: 'Brewed', tools: [], say: 'Brest, at 7.1 m on 4 March.' }

export const TURNS: Script[] = [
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
