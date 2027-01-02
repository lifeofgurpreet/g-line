// A small, made-up Claude Code: enough of one to run g-line's own hooks/register.tsx, unchanged, in a
// browser. It keeps what Claude Code keeps (the clock, the context, the cache, the plan windows, the
// plugin store, the files g-line reads), answers the calls a mod may make, and sends the events a real
// session sends. What g-line then draws, says and holds back is g-line's doing, not the page's.
// No DOM here: the page, the build and the tests all use it.
import { raw, rows } from './screen'
import type { Line, Span, Tree } from './screen'

// ------------------------------------------------------------------ models

/** Dollars per million tokens from Anthropic's price list, read 2 January 2027: cache read, one-hour cache write, output. */
export const MODELS = {
  opus: { id: 'claude-opus-5-6', name: 'Opus 5.6', read: 0.2, write: 8, output: 20 },
  sonnet: { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', read: 0.1, write: 4, output: 10 },
  // Haiku 5.5's price for prompts over 100,000 tokens; shorter ones cost a fifth of it.
  haiku: { id: 'claude-haiku-5-5', name: 'Haiku 5.5', read: 0.05, write: 1, output: 2.5 },
  fable: { id: 'claude-fable-5-2', name: 'Fable 5.2', read: 0.2, write: 16, output: 40 },
} as const
export type Model = keyof typeof MODELS
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]
/** How much more or less this made-up session writes at each effort. */
const TALK: Record<Effort, number> = { low: 0.5, medium: 0.75, high: 1, xhigh: 1.5, max: 2.2 }

export type Usage = { read: number; write: number; output: number }
export function dollars(u: Usage, model: Model = 'opus'): number {
  const p = MODELS[model]
  const cut = model === 'haiku' && u.read + u.write <= 100_000 ? 0.2 : 1
  return (cut * (u.read * p.read + u.write * p.write + u.output * p.output)) / 1e6
}

export const CACHE_SECONDS = 3600
export const WINDOW = 1_000_000
/** Where Claude Code compacts this conversation on its own, as its context view reported it (2.1.358). */
export const COMPACTS_AT = 400_000
/** What one percent of each made-up plan window is worth, in API dollars. */
const PLAN = { five: 0.75, week: 9 }

// ----------------------------------------------------------------- machine

type Held = { value: unknown; version: number }
/** What sessions on one machine share: Claude Code's plugin store, the files, the lock files. */
export class Machine {
  store = new Map<string, Held>()
  files = new Map<string, { text: string; at: number }>()
  links = new Map<string, string>()
  versions = 0
  home = '/home/you'

  put(key: string, value: unknown): number {
    this.store.set(key, { value: value === undefined ? undefined : JSON.parse(JSON.stringify(value)), version: ++this.versions })
    return this.versions
  }

  write(path: string, text: string, at: number): void { this.files.set(path.replace(/^~/, this.home), { text, at }) }
  read(path: string): string | undefined { return this.files.get(path.replace(/^~/, this.home))?.text }
}

// ------------------------------------------------------------------ engine

type Hook = { event: string; match?: Record<string, unknown>; run: (...args: any[]) => any; rescue?: (...args: any[]) => any }
type Timer = { at: number; every?: number; run: () => unknown }
type Ran = { exitCode: number; stdout: string; stderr: string }
export type Agent = { id: string; description: string; type: string; status: string; model?: string; background?: boolean }
export type Toast = { text: string; ms: number; at: number }
export type Register = (on: (...args: any[]) => unknown, options: Record<string, unknown>) => void
/** One fresh copy of the mod: each session on the page has its own, as each Claude Code process has. */
export type Mod = () => { register: Register }

export type Host = {
  /** A network request the mod makes: Pulse's one file. */
  fetch?: (url: string) => Promise<{ ok: boolean; text: string }>
  open?: (url: string) => void
  copy?: (text: string) => void
  notify?: (text: string, title?: string) => void
}

const fits = (match: Record<string, unknown> | undefined, e: Record<string, unknown>) =>
  !match || Object.entries(match).every(([key, want]) => (want instanceof RegExp ? want.test(String(e[key])) : e[key] === want))

/** Waits until everything promised so far has run. */
const settle = (() => {
  const waiting: (() => void)[] = []
  const channel = typeof MessageChannel === 'undefined' ? undefined : new MessageChannel()
  if (!channel) return () => new Promise<void>(done => setTimeout(done, 0))
  channel.port1.onmessage = () => waiting.shift()?.()
  // Bun keeps a process alive for an open port; the page doesn't mind.
  ;(channel.port1 as unknown as { unref?: () => void }).unref?.()
  return () => new Promise<void>(done => { waiting.push(done); channel.port2.postMessage(0) })
})()

export class Engine {
  // ---- what Claude Code knows
  id: string
  model: Model = 'opus'
  effort: Effort = 'high'
  ctx: number
  cost = 0
  cacheAt = 0
  /** Tokens in the cache, and the model it belongs to. */
  prefix = 0
  cacheModel: Model = 'opus'
  five = 31
  week = 52
  /** Dollars at API prices that one percent of each window holds: smaller on a smaller plan. */
  allowance = PLAN
  fiveResets: number
  weekResets: number
  /** The windows as the last response reported them. */
  told: { kind: string; percentUsed: number; resetsAt: string }[] = []
  agents: Agent[] = []
  settings: Record<string, unknown> = {}
  /** An API key has no plan windows to report. */
  plan = true
  env: Record<string, string | undefined>
  /** Answers to the person's own commands (`account_command`, `notices_command`), by what they run. */
  commands: Record<string, () => string> = {}
  branch = 'flat-tides'
  /** The folder the session was started in. */
  folder = 'tide'
  dirty = true
  /** The conversation was compacted since its last request. */
  compacted = false
  /** Re-reads the mod's keep-warm has made. */
  warms = 0
  // ---- what is on the screen
  typed = ''
  offered = ''
  pane?: { id: string; title: string }
  toasts: Toast[] = []
  faults: string[] = []
  copied?: string
  opened?: string
  /** Lets the page draw in the middle of a long stretch. */
  breathe?: () => Promise<void>
  /** Called with the text when the mod sends a prompt itself (the guard's held prompt, a "continue"). */
  onPrompt?: (text: string) => void

  private hooks: Hook[] = []
  private timers: Timer[] = []
  private state = new Map<string, Held>()
  private versions = 0
  private ids = 0
  private pending = new Set<Promise<unknown>>()
  readonly $: Record<string, any>

  private began: number
  constructor(mod: Mod, public now: number, readonly zone: string, readonly machine = new Machine(), readonly host: Host = {}, id = 'tide') {
    this.id = id
    this.ctx = 148_200
    this.env = { HOME: machine.home, TERM: 'xterm-256color', TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.5.0', LC_TERMINAL: 'iTerm2' }
    this.began = now
    this.fiveResets = now + (2 * 3600 + 47 * 60) * 1000
    this.weekResets = now + 3 * 86_400_000
    this.$ = this.calls()
    mod().register((event: string, ...rest: any[]) => {
      const hook: Hook = { event, run: rest.at(-1), ...(rest.length > 1 ? { match: rest[0] } : {}) }
      this.hooks.push(hook)
      return { catch: (rescue: Hook['rescue']) => { hook.rescue = rescue } }
    }, {})
  }

  get seconds(): number { return this.now / 1000 }
  get warmFor(): number { return this.cacheAt ? this.cacheAt / 1000 + CACHE_SECONDS - this.seconds : 0 }
  get cold(): boolean { return this.warmFor <= 0 || this.cacheModel !== this.model || !this.prefix }

  // ---- events

  private send(event: string, e: Record<string, any>, last: (e: any) => any): Promise<any> {
    const chain = this.hooks.filter(hook => hook.event === event && fits(hook.match, e))
    const from = (i: number, arg: any): Promise<any> => {
      const hook = chain[i]
      if (!hook) return Promise.resolve(last(arg))
      const next = Object.assign((v: any = arg) => from(i + 1, v), { origin: { plugin: 'g-line' } })
      return Promise.resolve().then(() => hook.run(this.$, arg, next)).catch(error => {
        this.faults.push(`${event}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
        return hook.rescue ? hook.rescue(this.$, arg, next, error) : next(arg)
      })
    }
    return from(0, e)
  }

  /** `turn.step` is a stream: hooks wrap it with `yield*`. */
  private async stream(e: Record<string, any>, last: (e: any) => any): Promise<any> {
    const chain = this.hooks.filter(hook => hook.event === 'turn.step' && fits(hook.match, e))
    const from = (i: number, arg: any): AsyncGenerator<unknown, any> => {
      const hook = chain[i]
      if (!hook) return (async function* () { return last(arg) })()
      return hook.run(this.$, arg, Object.assign((v: any = arg) => from(i + 1, v), { origin: { plugin: 'g-line' } }))
    }
    const run = from(0, e)
    for (;;) { const { done, value } = await run.next(); if (done) return value }
  }

  /** What the mod keeps in its own state, such as its audit. */
  kept<T>(key: string): T | undefined { return this.state.get(`g-line/${key}`)?.value as T | undefined }

  async start(): Promise<void> {
    this.began = this.now
    await this.send('session.start', { cwd: `/home/you/${this.folder}`, surface: 'terminal', isInteractive: true }, e => ({ cwd: e.cwd }))
    await settle()
  }

  /** Lets everything the mod has started finish, with the clock standing still. */
  flush(): Promise<void> { return settle() }

  /** Moves the clock on, running everything the mod set to happen meanwhile, in order. */
  async pass(seconds: number): Promise<void> {
    const until = this.now + seconds * 1000
    let from = performance.now()
    for (;;) {
      await settle()
      if (this.breathe && performance.now() - from > 12) { await this.breathe(); from = performance.now() }
      if (this.pending.size) { await Promise.all(this.pending); continue }
      const due = this.timers.reduce<Timer | undefined>((first, one) => (one.at <= until && (!first || one.at < first.at) ? one : first), undefined)
      if (!due) break
      this.now = Math.max(this.now, due.at)
      if (due.every) due.at += due.every
      else this.timers.splice(this.timers.indexOf(due), 1)
      try { void due.run() } catch (error) { this.faults.push(String(error)) }
    }
    this.now = until
    await settle()
  }

  // ---- the turn

  /** `why`: what the written-again cache was lost to. */
  turn?: { id: string; at: number; index: number; usage: Usage; cold: boolean; why?: 'time' | 'model' | 'summary' | 'new' }

  async turnStart(text: string): Promise<void> {
    const id = `turn-${++this.ids}`
    this.turn = { id, at: this.now, index: 0, usage: { read: 0, write: 0, output: 0 }, cold: false }
    await this.send('turn.start', { text, turnId: id }, e => ({ turnId: e.turnId }))
  }

  /** One request to the model: the conversation read from the cache, or written again when it has gone cold. False when a rule ended the turn first. */
  async request(adds: number, output: number, served?: Model): Promise<boolean> {
    const turn = this.turn!
    let asked: Effort = this.effort
    const answer = await this.stream({ turnId: turn.id, index: turn.index++, model: MODELS[this.model].id, effort: this.effort, messageCount: 2 + turn.index * 2 }, (e: any) => {
      asked = (e.effort ?? this.effort) as Effort
      const model = served ?? this.model
      const out = Math.round(output * TALK[asked])
      const cold = this.warmFor <= 0 || !this.prefix || model !== this.cacheModel
      const u: Usage = cold ? { read: 0, write: this.ctx + adds, output: out } : { read: Math.min(this.prefix, this.ctx), write: adds + Math.max(0, this.ctx - this.prefix), output: out }
      if (cold && !turn.cold) { turn.cold = true; turn.why = !this.prefix ? (this.compacted ? 'summary' : 'new') : model !== this.cacheModel ? 'model' : 'time' }
      this.compacted = false
      this.bill(dollars(u, model))
      turn.usage = { read: turn.usage.read + u.read, write: turn.usage.write + u.write, output: turn.usage.output + out }
      this.ctx += adds + out
      this.cacheAt = this.now
      this.cacheModel = model
      this.prefix = this.ctx
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'tool_use', usage: { ...this.figures(u), model: MODELS[model].id } }
    })
    if (!answer.usage) return false
    this.hear()
    await this.measure()
    return true
  }

  private figures(u: Usage) {
    return { input_tokens: 4, output_tokens: u.output, cache_read_input_tokens: u.read, cache_creation_input_tokens: u.write, ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: u.write }
  }

  /** A window that has run out starts again from nothing, before anything new counts toward it. */
  private roll(): void {
    while (this.fiveResets <= this.now) { this.fiveResets += 5 * 3_600_000; this.five = 0 }
    while (this.weekResets <= this.now) { this.weekResets += 7 * 86_400_000; this.week = 0 }
  }

  bill(usd: number): void {
    this.roll()
    this.cost += usd
    this.five = Math.min(100, this.five + usd / this.allowance.five)
    this.week = Math.min(100, this.week + usd / this.allowance.week)
  }

  /** Claude Code hears how full the windows are with each response. */
  hear(): void {
    if (!this.plan) { this.told = []; return }
    this.roll()
    this.told = [
      { kind: 'five_hour', percentUsed: Math.floor(this.five), resetsAt: new Date(this.fiveResets).toISOString() },
      { kind: 'seven_day', percentUsed: Math.floor(this.week), resetsAt: new Date(this.weekResets).toISOString() },
    ]
  }

  async measure(): Promise<void> {
    await this.send('session.measure', { context: this.context(), rateLimits: this.told, cost: { usd: this.cost }, changed: ['context', 'rateLimits', 'cost'] }, e => ({ changed: e.changed }))
    await settle()
  }

  private context() { return { tokens: this.ctx, window: WINDOW, percent: Math.round((this.ctx / WINDOW) * 100) } }

  async tool(tool: string, input: Record<string, unknown>, failed = false): Promise<void> {
    await this.send('tool.call', { tool, tool_use_id: `tool-${++this.ids}`, turnId: this.turn?.id, ...input }, () => (failed
      ? { isError: true, result: 'String to replace not found in file.', text: 'String to replace not found in file.' } : { result: 'ok', text: 'ok' }))
  }

  /** Claude Code asks the person before a command: every other session's line 2 hears of it. */
  async asks(tool: string, input: Record<string, unknown>): Promise<void> {
    await this.send('tool.check', { tool, tool_use_id: `tool-${++this.ids}`, ...input }, () => ({ decision: 'ask' }))
    await settle()
  }

  async spawn(description: string, type: string, background: boolean): Promise<Agent> {
    const got = await this.send('agent.spawn', { tool_use_id: `tool-${++this.ids}`, prompt: description, description, subagentType: type,
      provider: { plugin: 'engine', tier: 'core' }, parentModel: MODELS[this.model].id, background, fork: false },
    e => ({ model: e.model ?? MODELS[this.model].id, agentId: `agent-${++this.ids}` }))
    const agent: Agent = { id: got.agentId, description, type, status: 'running', model: got.model, background }
    this.agents.push(agent)
    return agent
  }

  async agentDone(agent: Agent): Promise<void> {
    agent.status = 'completed'
    await this.send('turn.complete', { agentId: agent.id, answer: 'done', durationMs: 1000, isAborted: false, turnId: agent.id, reason: 'answer', usage: null }, e => ({ text: e.answer }))
    await settle()
  }

  /** Ends the turn and returns the id of its closing line. */
  async turnEnd(answer: string, aborted = false, reason = aborted ? 'aborted' : 'answer'): Promise<{ line: string; ms: number }> {
    const turn = this.turn!
    const ms = this.now - turn.at
    this.turn = undefined
    await this.send('turn.complete', { answer, durationMs: ms, isAborted: aborted, turnId: turn.id, reason, usage: { ...this.figures(turn.usage), model: MODELS[this.model].id } }, e => ({ text: e.answer }))
    const line = `line-${turn.id}`
    await this.send('session.append', { message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: line }, e => e)
    await this.pass(0.01)
    return { line, ms }
  }

  /** Enter at the prompt: what goes through, or why a guard rule sent it back. */
  async submit(text: string): Promise<{ text?: string; drop?: string }> {
    const out = await this.send('prompt.submit', { text, wait: false, origin: { kind: 'composer' } }, e => ({ text: e.text }))
    await settle()
    return out
  }

  async command(command: string, args = ''): Promise<void> {
    await this.send('command.run', { command, args }, () => ({}))
    await settle()
  }

  /** Claude Code's own compaction: the conversation becomes its summary. */
  async compact(trigger: 'auto' | 'manual'): Promise<void> {
    if (trigger === 'auto' && !this.turn) {
      const until = Number(this.machine.read(`~/.cache/g-line/hold/${this.id}`) ?? 0)
      if (until > this.seconds) { this.machine.write(`~/.cache/g-line/hold/${this.id}.deferred`, String(Math.floor(this.seconds)), this.now); return }
    }
    this.bill(dollars({ read: this.cold ? 0 : this.ctx, write: this.cold ? this.ctx : 0, output: 5_200 }, this.model))
    this.ctx = 30_600
    this.prefix = 0
    this.compacted = true
    this.machine.write(`~/.cache/g-line/compacted/${this.id}.json`, JSON.stringify({ at: Math.floor(this.seconds), trigger }), this.now)
    await settle()
  }

  async clear(): Promise<void> {
    await this.send('session.end', { reason: 'clear' }, e => e)
    this.id = `${this.id.split('-')[0]}-${++this.ids}`
    this.ctx = 21_400
    this.prefix = 0
    this.cost = 0
    this.agents = []
    // What a mod keeps belongs to the session: the new one starts with none of it.
    this.state.clear()
    this.began = this.now
    await this.pass(0.4)
  }

  // ---- drawing

  /** One of Claude Code's own components, with whatever the mod adds to it. */
  async draw(component: string, props: Record<string, unknown>, columns: number, own: (props: any) => Line[], requestId = component): Promise<Line[]> {
    const tree: Tree = await this.send('ui.render', { component, requestId, surface: 'terminal', props, viewport: { columns, rows: 40, isFullscreen: true } },
      e => raw(() => own(e.props)))
    return rows(tree, columns)
  }

  // ---- the calls a mod may make

  private held<T>(map: Map<string, Held>, key: string, next: T, version: number, ifVersion?: number): { value: T; version: number } {
    if (ifVersion !== undefined && (map.get(key)?.version ?? 0) !== ifVersion) throw new Error('version mismatch')
    map.set(key, { value: next, version })
    return { value: next, version }
  }

  private later(ms: number, run: () => unknown, every?: number): { cancel: () => void } {
    const timer: Timer = { at: this.now + ms, run, ...(every ? { every } : {}) }
    this.timers.push(timer)
    return { cancel: () => { const at = this.timers.indexOf(timer); if (at >= 0) this.timers.splice(at, 1) } }
  }

  private wait<T>(work: Promise<T>): Promise<T> {
    const tracked: Promise<unknown> = work.then(() => undefined, () => undefined).then(() => { this.pending.delete(tracked) })
    this.pending.add(tracked)
    return work
  }

  private calls(): Record<string, any> {
    const { machine, host } = this
    const name = (ref: { plugin: string; key: string; id?: string }) => [ref.plugin, ref.key, ref.id].filter(Boolean).join('/')
    const say = (text: string, ms: number) => { this.toasts.push({ text, ms, at: this.now }) }
    return {
      plugin: { name: 'g-line', root: '/plugins/g-line' },
      env: { get: async (key: string) => this.env[key], set: async (key: string, value: string) => { this.env[key] = value } },
      clock: {
        now: async () => this.now,
        after: (ms: number, run: () => unknown) => this.later(ms, run),
        every: (ms: number, run: () => unknown) => this.later(ms, run, ms),
        sleep: (ms: number) => new Promise<void>(done => { this.later(ms, done) }),
      },
      session: {
        id: async () => this.id,
        model: async () => MODELS[this.model].id,
        usage: async (ask?: { breakdown?: string }) => ({
          startedAt: this.began, cost: { usd: this.cost }, rateLimits: this.told,
          context: { ...this.context(), ...(ask?.breakdown ? { breakdown: { categories: [], totalTokens: this.ctx, maxTokens: WINDOW, rawMaxTokens: WINDOW,
            percentage: this.context().percent, autoCompactThreshold: COMPACTS_AT, isAutoCompactEnabled: true, autocompactSource: 'auto', gridRows: [], memoryFiles: [], mcpTools: [], agents: [], model: MODELS[this.model].id, apiUsage: null } } : {}) },
        }),
        compact: async () => { const before = this.ctx; await this.compact('manual'); return { messages: [], tokensBefore: before, tokensAfter: this.ctx } },
      },
      state: {
        get: async (ref: any) => this.state.get(name(ref)) ?? { value: undefined, version: 0 },
        set: async (ref: any, value: unknown, o: { ifVersion?: number } = {}) => this.held(this.state, name(ref), value, ++this.versions, o.ifVersion),
        read: (atom: any) => { const held = this.state.get(name(atom.ref)); return Promise.resolve(held?.value === undefined ? atom.initial : held.value) },
        update: (atom: any, change: (value: any) => unknown) => {
          const held = this.state.get(name(atom.ref))
          const value = change(held?.value === undefined ? atom.initial : held.value)
          this.state.set(name(atom.ref), { value, version: ++this.versions })
          return Promise.resolve(value)
        },
      },
      store: {
        get: async (key: string, o?: { isVersioned?: boolean }) => { const held = machine.store.get(key); return o?.isVersioned ? { value: held?.value, version: held?.version ?? 0 } : held?.value },
        set: async (key: string, value: unknown, o: { ifVersion?: number } = {}) => this.held(machine.store, key, JSON.parse(JSON.stringify(value)), ++machine.versions, o.ifVersion),
        delete: async (key: string, o: { ifVersion?: number } = {}) => {
          if (o.ifVersion !== undefined && (machine.store.get(key)?.version ?? 0) !== o.ifVersion) throw new Error('version mismatch')
          machine.store.delete(key)
        },
        keys: async () => [...machine.store.keys()],
      },
      fs: {
        read: async (path: string) => { const text = machine.read(path); if (text === undefined) throw new Error(`no such file: ${path}`); return text },
        stat: async (path: string) => { const file = machine.files.get(path); if (!file) throw new Error(`no such file: ${path}`); return { mtimeMs: file.at, size: file.text.length } },
        write: async (path: string, text: string) => { machine.write(path, text, this.now) },
      },
      settings: { read: async () => this.settings },
      process: { run: async (argv: string[]): Promise<Ran> => this.run(argv) },
      http: { fetch: (url: string) => {
        if (!host.fetch) return Promise.reject(new Error('offline'))
        return this.wait(host.fetch(url)).then(({ ok, text }) => ({ ok, status: ok ? 200 : 503, headers: {}, text }))
      } },
      agent: { list: async () => this.agents.map(agent => ({ ...agent })) },
      turn: { abort: async () => {} },
      tool: { register: async () => {} },
      command: { register: async () => {} },
      model: { fork: async () => {
        // Keep-warm's re-read: the whole conversation from the cache, which starts its hour again.
        const cold = this.cold
        const u: Usage = cold ? { read: 0, write: this.ctx, output: 4 } : { read: this.ctx, write: 0, output: 4 }
        this.bill(dollars(u, this.model))
        this.warms += 1
        this.cacheAt = this.now
        this.prefix = this.ctx
        return { isAnswered: true, text: 'ok', usage: { ...this.figures(u), model: MODELS[this.model].id } }
      } },
      prompt: {
        read: async () => ({ text: this.typed }),
        fill: async ({ text, mode }: { text: string; mode?: string }) => { this.typed = mode === 'append' ? this.typed + text : text; return { isFilled: true } },
        suggest: async ({ text }: { text: string }) => { this.offered = text; return { isShown: true } },
        submit: async ({ text }: { text: string }) => { this.onPrompt?.(text); return { text } },
      },
      ui: {
        resolve: () => ({ Box: 'Box', Text: 'Text', Button: 'Button', Link: (props: any) => ({ type: 'Link', props: { ...props, open: () => host.open?.(props.href) }, children: [] }) }),
        toast: (text: string, o: { timeoutMs?: number } = {}) => { say(text, o.timeoutMs ?? 5000); return Promise.resolve() },
        notify: async (text: string, o: { title?: string } = {}) => {
          if (!host.notify) return { isSent: false, reason: 'no-channel' }
          host.notify(text, o.title)
          return { isSent: true, channel: 'iterm2' }
        },
        copy: async ({ text }: { text: string }) => { this.copied = text; host.copy?.(text); return { isCopied: true } },
        open: async ({ id, title }: { id: string; title: string }) => { this.pane = { id, title }; return { isPlaced: true } },
        close: async () => { this.pane = undefined },
        log: () => {},
      },
    }
  }

  /** The few commands g-line runs. Nothing runs on the visitor's machine. */
  private run(argv: string[]): Ran {
    const ok = (stdout = ''): Ran => ({ exitCode: 0, stdout, stderr: '' })
    const no: Ran = { exitCode: 1, stdout: '', stderr: 'no' }
    const { links, files, home } = this.machine
    const own = this.commands[argv.join(' ')]
    if (own) return ok(own())
    const [cmd, ...rest] = argv
    const last = String(argv.at(-1))
    if (cmd === 'uname') return ok('Darwin\n')
    if (cmd === 'git') return ok(`## ${this.branch}...origin/${this.branch}\n${this.dirty ? ' M src/tides.ts\n' : ''}`)
    if (cmd === 'open' || cmd === 'xdg-open') { this.opened = last; this.host.open?.(last); return ok() }
    if (cmd === 'readlink' && last === '/etc/localtime') return ok(`/usr/share/zoneinfo/${this.zone}\n`)
    if (cmd === 'mkdir' || cmd === 'find') return ok()
    if (cmd === 'rm') { files.delete(last); links.delete(last); return ok() }
    if (cmd === 'ln') { if (links.has(last)) return no; links.set(last, String(rest.at(-2))); return ok() }
    if (cmd === 'readlink') { const to = links.get(last); return to === undefined ? no : ok(`${to}\n`) }
    if (cmd === 'test') return links.has(last) || files.has(last) ? ok() : no
    if (cmd === 'mv') { const from = links.get(String(rest.at(-2))); if (from === undefined) return no; links.set(last, from); links.delete(String(rest.at(-2))); return ok() }
    if (cmd === 'perl') return rest[1]?.includes('getpwuid') ? ok(home) : this.lease(rest.slice(2), ok, no)
    return no
  }

  /** The account's lock file, as the mod's own short script keeps it: one session re-reads at a time, and so many an hour. */
  private lease([op, path, owner, arg, cap, seen]: string[], ok: (out?: string) => Ran, no: Ran): Ran {
    const { links } = this.machine
    if (!path || !owner) return no
    const [who, until] = (links.get(path) ?? '@0').split('@') as [string, string]
    if (op === 'take') { if (Number(until) > this.now || Number(arg) <= this.now) return no; links.set(path, `${owner}@${arg}`); return ok('taken') }
    if (op === 'release') { if (who === owner) links.delete(path); return ok('released') }
    const hour = Math.floor(this.now / 3_600_000)
    if (who !== owner || Number(until) <= this.now || hour !== Number(arg)) return no
    const count = Math.max(Number(links.get(`${path}.hour.${hour}`) ?? 0), Number(seen))
    if (op === 'count') return ok(String(count))
    if (count >= Number(cap)) return ok(`full:${count}`)
    links.set(`${path}.hour.${hour}`, String(count + 1))
    return ok(`claimed:${count + 1}`)
  }
}

/** The row's figures as plain text. */
export const plain = (line: Line) => line.map((span: Span) => span.t).join('')
