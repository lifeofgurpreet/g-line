// The world the features tests run in: hooks beneath the mod that stand for Claude Code and answer
// what it would, and the steps those tests share.
import { expect, mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

export const NOW = 1_760_000_000

export const ISO = (seconds: number) => new Date(seconds * 1000).toISOString()

/** Where keep-warm's hold file and the PostCompact command's note live for this world's session. */
export const HOLD = '/home/someone/.cache/g-line/hold/session-1'

export const COMPACTED = '/home/someone/.cache/g-line/compacted/session-1.json'

export const SUMMARY = [{ role: 'user', text: 'Summary of the conversation so far.', toolUses: [] }]

export const USAGE_ARGS = { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 9400, cache_creation_input_tokens: 596 }

export function sharedRow(store: Record<string, unknown>, subject: string): unknown {
  const prefix = 'g-line-limits:v2:' + subject + ':'
  return store[prefix + 'peer'] ?? Object.entries(store).find(([key]) => key.startsWith(prefix))?.[1]
}

export type World = {
  clock: ReturnType<typeof mock.clock>
  toasts: string[]
  notes: { text: string; title?: string }[]
  suggested: string[]
  copied: string[]
  /** `counted`: the engine's own count of the context as it now stands (`breakdown`), where it differs from the last response's figure. */
  usage: { cost: number; tokens: number; percent: number; counted?: number; limits: { kind: string; percentUsed: number; resetsAt?: string }[] }
  agents: { id: string; description: string; type: string; status: string }[]
  notifySent: boolean
  toolError: boolean
  writes: { path: string; text: string }[]
  config?: unknown
  /** Files `$.fs.read` finds, by path; `rm -f` takes one away. */
  files: Record<string, string>
  /** What `$.session.model()` answers; Opus 5.5 when unset. */
  model?: string
  /** Answers a `process.run` itself; undefined leaves it to the git stand-in. */
  run?: (argv: readonly string[]) => unknown
  /** Symbolic links by path, as `ln -s`, `readlink`, `mv -f` and `rm -f` see them: the leases' lock files. */
  links?: Record<string, string>
  /** The home the system names for this user (`getpwuid`), where it differs from `$HOME`. */
  userHome?: string
  beforeStoreRead?: (key: string) => Promise<void>
  /** How many times the mod read Claude Code's settings. */
  settingsReads?: number
}

/** Where a lease's lock file lives in these worlds (`lease:resume:machine` → `resume_machine`). */
export const LEASE = (name: string) => `/home/someone/.cache/g-line/lease/${name}`

/**
 * The few commands the leases run, on `w.links`: `ln -s` fails where a link
 * is, `readlink` fails where none is, `mv -f` renames over, `rm -f` removes a
 * file or a link. Anything else is left to the caller.
 */
export function shell(w: World, argv: readonly string[]): unknown {
  const ok = (stdout = '') => ({ value: { exitCode: 0, stdout, stderr: '' } })
  const no = { value: { exitCode: 1, stdout: '', stderr: 'no' } }
  const links = (w.links ??= {})
  const [cmd, ...rest] = argv
  const last = String(argv[argv.length - 1])
  if (cmd === 'mkdir') return ok()
  if (cmd === 'perl') {
    if (rest[1]?.includes('getpwuid')) return w.userHome ? ok(w.userHome) : no
    const [, , op, path, owner, arg, cap, seen] = rest
    if (!path || !owner) return no
    const now = w.clock.now()
    const parse = (text: string | undefined) => text === undefined ? ['', 0] as const : text.match(/^([a-zA-Z0-9_.-]+)@(\d+)$/)
    const current = parse(links[path])
    if (!current || w.files[path] !== undefined) return no
    const who = links[path] === undefined ? '' : current[1]
    const until = links[path] === undefined ? 0 : Number(current[2])
    if (op === 'take') {
      const breaker = links[path + '.break']
      if (breaker !== undefined) {
        const expiry = Number(breaker.split('@')[1])
        if (expiry <= now) delete links[path + '.break']
        return no
      }
      if (until > now || Number(arg) <= now) return no
      links[path] = owner + '@' + arg
      return ok('taken')
    }
    if (op === 'release') {
      if (who === owner) delete links[path]
      return ok('released')
    }
    const hour = Math.floor(now / 3_600_000)
    if (who !== owner || until <= now || hour !== Number(arg)) return no
    const file = path + '.hour.' + hour
    const stored = links[file]
    const legacy = links[path + '.hour']
    if (stored !== undefined && !/^\d+$/.test(stored)) return no
    if (legacy !== undefined && !/^h\d+@\d+$/.test(legacy)) return no
    const old = legacy?.split('@')
    const n = Math.max(Number(stored ?? 0), old?.[0] === 'h' + hour ? Number(old[1]) : 0, Number(seen))
    if (op === 'count') return ok(String(n))
    if (op !== 'reserve') return no
    if (n >= Number(cap)) return ok('full:' + n)
    links[file] = String(n + 1)
    links[path + '.hour'] = 'h' + hour + '@' + (n + 1)
    return ok('claimed:' + (n + 1))
  }
  if (cmd === 'ln' && rest[0] === '-s') return links[last] !== undefined ? no : ((links[last] = String(rest[1])), ok())
  if (cmd === 'readlink' && links[last] !== undefined) return ok(`${links[last]}\n`)
  if (cmd === 'readlink' && last.includes('/.cache/g-line/lease/')) return no
  if (cmd === 'test' && rest[0] === '-e') return links[last] !== undefined || w.files[last] !== undefined ? ok() : no
  if (cmd === 'mv' && rest[0] === '-f') {
    const from = String(rest[1])
    if (links[from] === undefined) return no
    links[last] = links[from]
    delete links[from]
    return ok()
  }
  if (cmd === 'rm') {
    delete w.files[last]
    delete links[last]
    return ok()
  }
  return undefined
}

/** Claude Code beneath the mod, with what each test needs to steer it. */
export function world(on: On, stored: Record<string, unknown> = {}, kept?: Record<string, unknown>, env: Record<string, string> = {}): World {
  const w: World = {
    clock: mock.clock(on, { now: NOW * 1000 }), toasts: [], notes: [], suggested: [], copied: [],
    usage: { cost: 1, tokens: 600_000, percent: 60, limits: [] }, agents: [], notifySent: true, toolError: false, writes: [],
    files: {}, userHome: '/home/someone',
  }
  mock.env(on, { HOME: '/home/someone', ...env })
  if (kept) {
    // A store the test reads back: what the mod saved, as it saved it.
    on('store.get', async ($, e) => {
      await w.beforeStoreRead?.(e.key)
      return { value: kept[e.key] } as never
    })
    on('store.set', ($, e) => {
      kept[e.key] = e.value
      return { value: undefined } as never
    })
    on('store.delete', ($, e) => {
      delete kept[(e as unknown as { key: string }).key]
      return { value: undefined } as never
    })
    on('store.keys', () => ({ value: Object.keys(kept) }) as never)
  } else mock.store(on, stored)
  on('tool.call', () => (w.toolError
    ? { isError: true, result: 'old_string not found', text: 'old_string not found' }
    : { result: 'ok', text: 'ok' }) as never)
  on('session.usage', ($, e) => ({
    value: {
      startedAt: (NOW - 3600) * 1000,
      context: {
        tokens: w.usage.tokens, window: 1_000_000, percent: w.usage.percent,
        breakdown: e.breakdown ? {
          categories: [{ name: 'Messages', tokens: w.usage.tokens - 40_000, kind: 'used', color: 'x', isDeferred: false },
            { name: 'MCP tools', tokens: 40_000, kind: 'used', color: 'x', isDeferred: false }],
          totalTokens: w.usage.counted ?? w.usage.tokens, maxTokens: 1_000_000, rawMaxTokens: 1_000_000, autocompactSource: 'auto',
          percentage: w.usage.percent, gridRows: [], model: 'claude-opus-5-5',
          memoryFiles: [{ path: '/home/someone/CLAUDE.md', type: 'User', tokens: 900 }],
          mcpTools: [{ name: 'mcp__linear__create', serverName: 'linear', tokens: 40_000, isLoaded: true }],
          agents: [], autoCompactThreshold: 967_000, isAutoCompactEnabled: true, apiUsage: null,
        } : undefined,
      },
      rateLimits: w.usage.limits,
      cost: { usd: w.usage.cost },
    },
  }) as never)
  on('session.id', () => ({ value: 'session-1' }))
  on('session.model', () => ({ value: w.model ?? 'claude-opus-5-5' }))
  on('settings.read', () => {
    w.settingsReads = (w.settingsReads ?? 0) + 1
    return { value: {} }
  })
  on('process.run', ($, e) => (w.run?.(e.argv)
    ?? shell(w, e.argv)
    ?? (e.argv[0] === 'uname' ? { value: { exitCode: 0, stdout: 'Darwin\n', stderr: '' } } : undefined)
    ?? { value: { exitCode: 0, stdout: '## feat/secret-branch\n', stderr: '' } }) as never)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: undefined }) as never)
  on('fs.read', ($, e) => (w.files[e.path] !== undefined ? { value: w.files[e.path] }
    : w.config !== undefined && /\/(g-line|glanceline)\/config\.json$/.test(e.path)
    ? { value: JSON.stringify(w.config) } : { deny: 'no such file' }) as never)
  on('fs.write', ($, e) => {
    w.writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    w.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', ($, e) => {
    w.notes.push({ text: e.text, title: e.title })
    return { value: w.notifySent ? { isSent: true, channel: 'iterm2' } : { isSent: false, reason: 'no-channel' } } as never
  })
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('ui.copy', ($, e) => {
    w.copied.push(e.text)
    return { value: { isCopied: true } } as never
  })
  on('prompt.suggest', ($, e) => {
    w.suggested.push(e.text)
    return { isShown: true }
  })
  on('agent.list', () => ({ value: w.agents.map(a => ({ ...a })) }) as never)
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('session.measure', ($, e) => ({ changed: e.changed }))
  return w
}

export async function start($: Engine) {
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
}

/** One main-loop turn: its start, `tools` tool calls, its end and its closing line. */
export async function turn($: Engine, w: World, n: number, opts: { tools?: number; durationMs?: number; grow?: number; cost?: number } = {}) {
  await $.turn.start({ text: 'go', turnId: `t${n}` })
  for (let i = 0; i < (opts.tools ?? 0); i++) await $.tool.call({ tool: 'Read', file_path: `/work/f${i}.ts` } as never)
  w.usage.cost += opts.cost ?? 0.38
  w.usage.tokens += opts.grow ?? 6000
  await $.turn.complete({ answer: 'done', durationMs: opts.durationMs ?? 64_000, isAborted: false, turnId: `t${n}`,
    reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: `line-${n}` } as never)
  await w.clock.advance(5)
}

export const ESC = String.fromCharCode(27)

export const BEL = String.fromCharCode(7)

export const FEED = { schema: 1, generated_at: ISO(NOW - 3600), items: [
  { title: 'Claude Dashboards are in beta', url: 'https://x.com/claudeai/status/1', source: '𝕏 @claudeai', published_at: ISO(NOW - 7200),
    text: `Claude Dashboards are in beta today. ${ESC}]8;;https://evil.example${BEL}Build${ESC}]8;;${BEL} a live view of anything.`,
    likes: 4200, author_name: 'Claude', story: 'Anthropic ships Dashboards' },
  { title: 'Claude Code 2.1.301 released', url: 'https://github.com/anthropics/claude-code/releases', source: 'Claude Code releases',
    published_at: ISO(NOW - 4 * 3600) },
  { title: 'Older news', url: 'https://example.com/old', source: 'Hacker News', published_at: ISO(NOW - 2 * 86_400),
    points: 254, discussion: 'https://news.ycombinator.com/item?id=1' },
] }

/** The feed's server, and the engine's hint line for Pulse's row to sit under. */
export function feedServer(on: On) {
  const fetched: string[] = []
  on('http.fetch', ($, e) => {
    fetched.push(e.url)
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(FEED) } } as never
  })
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  return fetched
}

export const HINT_PROPS = { isDraft: false, isWorking: false, hint: '? for shortcuts' }

// ------------------------------------------------------------------ guard

export const GUARD = {
  rules: [
    { left: 20, effort: 'medium' },
    { left: 10, agents: 'sonnet' },
    { left: 5, stop: true, unless_reset_within: '1h' },
  ],
}

/** Claude Code beneath the guard: what each request, prompt and spawn arrived as at the bottom. */
export function engineBelow(on: On) {
  const seen = { efforts: [] as unknown[], prompts: [] as string[], models: [] as (string | undefined)[], forks: 0 }
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text)
    return { text: e.text }
  })
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number; effort?: unknown; model: string }) {
    seen.efforts.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 10_000, model: e.model } }
  } as never)
  on('agent.spawn', ($, e) => {
    seen.models.push(e.model)
    return { model: e.model ?? 'claude-opus-5-5', agentId: `a${seen.models.length}` } as never
  })
  return seen
}

export async function step($: Engine, turnId: string, index: number, effort: string, model = 'claude-opus-5-5') {
  const stream = $.turn.step({ turnId, index, model, effort, messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
}

export async function spawn($: Engine, type = 'general-purpose', model?: string) {
  await $.agent.spawn({ tool_use_id: 'tu', prompt: 'p', description: 'Look into it', subagentType: type, ...(model ? { model } : {}),
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: false, fork: false } as never)
}

export async function measure($: Engine, w: World, percentUsed: number, resetsIn = 2 * 3600) {
  w.usage.limits = [{ kind: 'five_hour', percentUsed, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + resetsIn) }]
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
    cost: { usd: 1 }, changed: ['rateLimits'] })
}

/** The engine's hint line, for line 2 to sit under. */
export function hintBelow(on: On) {
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
}

export const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never

export async function stepResult($: Engine, turnId: string, index: number) {
  const stream = $.turn.step({ turnId, index, model: 'claude-opus-5-5', effort: 'high', messageCount: 2 + index * 2 } as never) as unknown as AsyncIterator<unknown, unknown>
  let r = await stream.next()
  while (!r.done) r = await stream.next()
  const v = r.value as { value?: unknown } | undefined
  return ((v && 'value' in v ? v.value : v) ?? {}) as { usage: unknown; toolUses: unknown[] }
}

/** A 120k conversation left idle for 150 minutes with one re-read allowed (`keepWarm` as written): the compactions that reached the engine. */
export async function outOfRereads($: Engine, on: On, keepWarm: unknown) {
  const w = world(on, {})
  w.config = { guard: { keep_warm: keepWarm } }
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 110_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' } }
  } as never)
  on('model.fork', () => ({ value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 120_000, cache_creation_input_tokens: 0 } } }) as never)
  const triggers: string[] = []
  on('session.compact', ($, e) => {
    triggers.push((e as { trigger: string }).trigger)
    return { messages: SUMMARY, tokensBefore: 120_000, tokensAfter: 9_000 } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(150 * 60_000)
  return triggers
}

/** A 250k conversation idle for 55 minutes under keep-warm (`keepWarm` as written): how many re-reads it got. */
export async function bigIdle($: Engine, on: On, stored: Record<string, unknown> = {}, account?: string, keepWarm: unknown = true) {
  const w = world(on, stored)
  w.config = account ? { guard: { keep_warm: keepWarm }, account_command: ['acct'] } : { guard: { keep_warm: keepWarm } }
  if (account) w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${account}\n`, stderr: '' } } : undefined)
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' } }
  } as never)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 250_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(55 * 60_000)
  return forks
}

/** A 300-message conversation shrunk to `left` while idle, after `/command` when given: the idle-compaction sightings it left. */
export async function shrunkIdle($: Engine, on: On, left: number, command?: string) {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  engineBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(4 * 60_000)
  if (command) await $.command.run({ command, args: '' } as never).catch(() => undefined)
  // What's left, as the engine counts it: a summary of 7k tokens a message, or nothing.
  w.usage.counted = left * 7_000
  await w.clock.advance(10 * 60_000)
  // Any sighting, under 0.20's key or an older one.
  return Object.keys(kept).filter(key => key.startsWith('idle-compact'))
}

/** Whether line 2 says anything about the cache right now. */
export async function cacheShown($: Engine) {
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  const found = await ui.find({ type: 'Text', text: /^cache / })
  await ui.unmount()
  return found !== undefined
}

export const RESUMED = '/home/someone/.cache/g-line/resume/session-1.json'

/** What hooks.json's SessionStart command leaves for a resumed conversation: Claude Code's figures. */
export function resumed(w: World, since: number, context: number, expired: boolean | null, at = NOW) {
  w.files[RESUMED] = JSON.stringify({ at, since, context, expired })
}

export async function line2Has($: Engine, text: RegExp) {
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  const found = await ui.find({ type: 'Text', text })
  await ui.unmount()
  return found !== undefined
}

// ------------------------------------------------- 0.23: keep warm first, then Claude Code, then g-line


/**
 * A 250k conversation left idle under `keepWarm` (none: no guard at all): the
 * world, its re-reads and the compactions that reached the engine (`trigger`s),
 * with `idleFor` steps of the clock run by the test.
 */
export async function stages($: Engine, on: On, keepWarm: unknown, stored: Record<string, unknown> = {}) {
  const kept: Record<string, unknown> = { ...stored }
  const w = world(on, {}, kept)
  if (keepWarm !== undefined) w.config = { guard: { keep_warm: keepWarm } }
  hintBelow(on)
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' } }
  } as never)
  const run = { forks: 0, triggers: [] as string[] }
  on('model.fork', () => {
    run.forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 250_000, cache_creation_input_tokens: 0 } } } as never
  })
  on('session.compact', ($, e) => {
    run.triggers.push((e as { trigger: string }).trigger)
    // Claude Code runs the PostCompact command after every compaction, keep-warm's own included.
    w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'auto' })
    return { messages: SUMMARY, tokensBefore: 250_000, tokensAfter: 14_000 } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  return { w, kept, run }
}

export const holdWrites = (w: World) => w.writes.filter(x => x.path === HOLD)

// ----------------------------------------------- 0.29: the shell holds up

/** Where the person's own config.json lives in these worlds. */
export const CONFIG = '/home/someone/.config/g-line/config.json'

/**
 * Claude Code beneath the mod, as `world` builds it, except that the session's
 * id is `ids.now` (a `/clear` or `/resume` moves the process to another) and
 * `session.end` is answered.
 */
export function movingWorld(on: On, ids: { now: string }, kept: Record<string, unknown> = {}): World {
  const w: World = {
    clock: mock.clock(on, { now: NOW * 1000 }), toasts: [], notes: [], suggested: [], copied: [],
    usage: { cost: 1, tokens: 600_000, percent: 60, limits: [] }, agents: [], notifySent: true, toolError: false, writes: [],
    files: {},
  }
  mock.env(on, { HOME: '/home/someone' })
  on('store.get', ($, e) => ({ value: kept[e.key] }) as never)
  on('store.set', ($, e) => {
    kept[e.key] = e.value
    return { value: undefined } as never
  })
  on('store.delete', ($, e) => {
    delete kept[(e as unknown as { key: string }).key]
    return { value: undefined } as never
  })
  on('store.keys', () => ({ value: Object.keys(kept) }) as never)
  on('session.usage', ($, e) => ({
    value: {
      startedAt: (NOW - 3600) * 1000,
      context: {
        tokens: w.usage.tokens, window: 1_000_000, percent: w.usage.percent,
        breakdown: e.breakdown ? {
          categories: [{ name: 'Messages', tokens: w.usage.tokens, kind: 'used', color: 'x', isDeferred: false }],
          totalTokens: w.usage.counted ?? w.usage.tokens, maxTokens: 1_000_000, rawMaxTokens: 1_000_000, autocompactSource: 'auto',
          percentage: w.usage.percent, gridRows: [], model: 'claude-opus-5-5', memoryFiles: [], mcpTools: [],
          agents: [], autoCompactThreshold: 967_000, isAutoCompactEnabled: true, apiUsage: null,
        } : undefined,
      },
      rateLimits: w.usage.limits,
      cost: { usd: w.usage.cost },
    },
  }) as never)
  on('session.id', () => ({ value: ids.now }))
  on('session.model', () => ({ value: w.model ?? 'claude-opus-5-5' }))
  // A status line command is set, so the live marker is written (0.33.2: only then).
  on('settings.read', () => ({ value: { statusLine: { type: 'command', command: 'my-status-line' } } }))
  on('process.run', ($, e) => (w.run?.(e.argv)
    ?? shell(w, e.argv)
    ?? { value: { exitCode: 0, stdout: '## main\n', stderr: '' } }) as never)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.end', ($, e) => ({ sessionId: (e as unknown as { sessionId: string }).sessionId }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('fs.read', ($, e) => (w.files[e.path] !== undefined ? { value: w.files[e.path] }
    : w.config !== undefined && /\/g-line\/config\.json$/.test(e.path) ? { value: JSON.stringify(w.config) } : { deny: 'no such file' }) as never)
  on('fs.write', ($, e) => {
    w.writes.push({ path: e.path, text: e.text })
    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    w.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', ($, e) => {
    w.notes.push({ text: e.text, title: e.title })
    return { value: { isSent: true, channel: 'iterm2' } } as never
  })
  on('ui.open', () => ({ value: { isPlaced: true } }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('session.measure', ($, e) => ({ changed: e.changed }))
  return w
}

/** A turn on a conversation close to its compaction point, so line 2 carries a forecast. */
export const nearlyFull = (on: On) => on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
  return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
    usage: { input_tokens: 4, output_tokens: 296, cache_read_input_tokens: 700_000, cache_creation_input_tokens: 11_700, model: 'claude-opus-5-5' } }
} as never)

/** The `/g-line` pane's rows, as text. */
export async function paneText($: Engine): Promise<string[]> {
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160, scroll: { bodyRows: 80 } } as never, viewport: { columns: 160, rows: 80 } })
  const rows = (await pane.findAll({ type: 'Text' })).map(node => String((node as { text?: unknown }).text ?? ''))
  await pane.unmount()
  return rows
}

/** The guard's answer to a typed prompt at `percentUsed` of the 5-hour window. */
export async function heldAt($: Engine, w: World, percentUsed: number, text = 'go on') {
  await measure($, w, percentUsed)
  return (await $.prompt.submit(typed(text))).drop
}

/** A conversation of `read` cached tokens left idle under keep-warm, with what the engine was asked. */
export async function idleUnder($: Engine, on: On, guard: unknown, opts: { read?: number; tokens?: number; percent?: number; resetsIn?: number; effort?: string; stored?: Record<string, unknown>; fork?: () => unknown } = {}) {
  const kept: Record<string, unknown> = { ...(opts.stored ?? {}) }
  const w = world(on, {}, kept)
  w.config = { guard }
  hintBelow(on)
  const read = opts.read ?? 240_000
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number; effort?: unknown }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: read, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' } }
  } as never)
  const run = { forks: [] as Record<string, unknown>[], triggers: [] as string[] }
  on('model.fork', ($, e) => {
    run.forks.push({ ...(e as Record<string, unknown>) })
    return (opts.fork?.() ?? { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: read + 10_000, cache_creation_input_tokens: 0 } } }) as never
  })
  on('session.compact', ($, e) => {
    run.triggers.push((e as { trigger: string }).trigger)
    return { messages: SUMMARY, tokensBefore: read, tokensAfter: 14_000 } as never
  })
  await start($)
  await measure($, w, opts.percent ?? 40, opts.resetsIn)
  if (opts.tokens !== undefined) w.usage.tokens = opts.tokens
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, opts.effort ?? 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(1000)
  return { w, kept, run }
}

/** One main-loop request whose usage reports its cache write by lifetime. */
export async function stepWith($: Engine, turnId: string, index: number) {
  const stream = $.turn.step({ turnId, index, model: 'claude-opus-5-5', effort: 'high', messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
}

// ----------------------------------------------- 0.30: what g-line does for you, once and accounted

/** The prompt box beneath the mod: what `$.prompt.read` finds and `$.prompt.fill` leaves. */
export function boxBelow(on: On) {
  const box = { text: '' }
  on('prompt.read', () => ({ value: { text: box.text } }) as never)
  on('prompt.fill', ($, e) => {
    box.text = (e as unknown as { text: string }).text
    return { isFilled: true } as never
  })
  return box
}

/** One finished main-loop turn, so the conversation has a cache to keep. */
export async function oneTurn($: Engine, id: string) {
  await $.turn.start({ text: 'go', turnId: id })
  await step($, id, 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
}

export const READ_BACK = { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } }

export async function otherProfileCounted($: Engine, on: On, count: number) {
  const w = world(on, {}, undefined, { HOME: '/home/someone/profiles/seat-1' })
  w.userHome = '/home/owner'
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k', per_hour: 2 } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  // Another profile on the account counted this hour's re-reads beside the lock file, in the user's own home.
  const lock = '/home/owner/.cache/g-line/lease/warm_machine'
  const hour = Math.floor((w.clock.now() + 50 * 60_000) / 3_600_000)
  ;(w.links ??= {})[`${lock}.hour`] = `h${hour}@${count}`
  await w.clock.advance(54 * 60_000)
  // Nothing was made under the profile's own home.
  expect(Object.keys(w.links).filter(path => path.startsWith('/home/someone/'))).toEqual([])
  return { forks, counted: w.links[`${lock}.hour.${hour}`], legacy: w.links[`${lock}.hour`], hour }
}

/** What a reload of the mod finds: the outbox the last load saved, kept by the host until the new load writes its own. */
export function lastLoadSaved(on: On, box: Record<string, unknown>) {
  let version = 1
  const host = {
    read: () => ({ box, version }),
    otherClaim: (id: string) => {
      const held = box.held as { id?: string } | undefined
      if (held?.id !== id || box.sendingHeld) return false
      box = { ...box, sendingHeld: true }
      version += 1
      return true
    },
  }
  on('state.set', ($, e, next) => {
    if (e.key === 'outbox') {
      if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } } as never
      box = e.value as Record<string, unknown>
      return { value: { isSet: true, version: ++version } } as never
    }
    return next(e)
  })
  on('state.get', ($, e, next) => (e.key === 'outbox' ? { value: { value: box, version } } : next(e)) as never)
  return host
}

/** A one-shot deterministic interleaving: the test sees admission before releasing it. */
export function barrier() {
  let arrive!: () => void
  let release!: () => void
  const reached = new Promise<void>(resolve => { arrive = resolve })
  const until = new Promise<void>(resolve => { release = resolve })
  return { reached, release, wait: () => { arrive(); return until } }
}
