// The mod-only features end to end, through the engine's own dispatch: the
// hooks beneath stand for Claude Code and answer what it would.
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { ROSTER_PREFIX } from '../hooks/roster'
import type { On } from 'claude-code'

const NOW = 1_760_000_000
const ISO = (seconds: number) => new Date(seconds * 1000).toISOString()
/** Where keep-warm's hold file and the PostCompact command's note live for this world's session. */
const HOLD = '/home/someone/.cache/g-line/hold/session-1'
const COMPACTED = '/home/someone/.cache/g-line/compacted/session-1.json'
const SUMMARY = [{ role: 'user', text: 'Summary of the conversation so far.', toolUses: [] }]
const USAGE_ARGS = { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 9400, cache_creation_input_tokens: 596 }

function sharedRow(store: Record<string, unknown>, subject: string): unknown {
  const prefix = 'g-line-limits:v2:' + subject + ':'
  return store[prefix + 'peer'] ?? Object.entries(store).find(([key]) => key.startsWith(prefix))?.[1]
}

type World = {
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
const LEASE = (name: string) => `/home/someone/.cache/g-line/lease/${name}`

/**
 * The few commands the leases run, on `w.links`: `ln -s` fails where a link
 * is, `readlink` fails where none is, `mv -f` renames over, `rm -f` removes a
 * file or a link. Anything else is left to the caller.
 */
function shell(w: World, argv: readonly string[]): unknown {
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
function world(on: On, stored: Record<string, unknown> = {}, kept?: Record<string, unknown>, env: Record<string, string> = {}): World {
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

async function start($: Engine) {
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
}

/** One main-loop turn: its start, `tools` tool calls, its end and its closing line. */
async function turn($: Engine, w: World, n: number, opts: { tools?: number; durationMs?: number; grow?: number; cost?: number } = {}) {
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

test('each turn closes with its receipt, right after Claude Code\'s own words', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s · done 3:45 PM`}</Text>
  })
  await start($)
  await turn($, w, 1, { tools: 7 })
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 120, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: 'API $0.38' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'cache read 94%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Baked for 1m 4s/ })).toBeDefined()
  await ui.unmount()
  // A line the mod has no receipt for is Claude Code's alone.
  const other = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'old',
    props: { word: 'Baked', durationMs: 1000 }, viewport: { columns: 120, rows: 40 } })
  expect(await other.find({ type: 'Text', text: /cache read/ })).toBeUndefined()
  await other.unmount()
  // Narrow: the receipt drops its last parts and never wraps the row.
  const narrow = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 50, rows: 40 } })
  expect(await narrow.find({ type: 'Text', text: 'API $0.38' })).toBeDefined()
  expect(await narrow.find({ type: 'Text', text: 'cache read 94%' })).toBeUndefined()
  await narrow.unmount()
})

test('the receipt can be switched off from /config', { timeoutMs: 30_000, options: { receipt: 'off' } }, async ($, on) => {
  const w = world(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word}`}</Text>
  })
  await start($)
  await turn($, w, 1)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 120, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /cache read/ })).toBeUndefined()
})

test('the spinner says what the running turn has done so far', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  const suffixes: string[] = []
  on('ui.render', { component: 'Spinner' }, ($, e) => {
    suffixes.push(e.props.suffix)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.word}{e.props.suffix}</Text>
  })
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.tool.call({ tool: 'Read', file_path: '/work/a.ts' } as never)
  await $.tool.call({ tool: 'Read', file_path: '/work/b.ts' } as never)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Spinner',
    props: { word: 'Sauteing', message: null, suffix: '…', mode: 'tool-use' }, viewport: { columns: 120, rows: 40 } })
  expect(suffixes[suffixes.length - 1]).toBe('… · 2 tools')
  await ui.unmount()
  void w
})

test('a heads-up reaches you outside the terminal, or as a toast when it cannot', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 92, resetsAt: ISO(NOW + 60) }]
  await start($)
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(75_000)
  expect(w.notes.map(n => n.text)).toContain("Your 5-hour usage window has reset. You'd reached 92% of it.")
  const count = w.notes.length
  await w.clock.advance(60_000)
  expect(w.notes.length).toBe(count)
})

test('with no notification channel the reset falls back to a toast; below the threshold it stays quiet', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.notifySent = false
  await start($)
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 85, resetsAt: ISO(NOW + 30) }, { kind: 'seven_day', percentUsed: 20, resetsAt: ISO(NOW + 30) }],
    cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(60_000)
  expect(w.toasts.filter(t => t.includes('has reset'))).toEqual(["Your 5-hour usage window has reset. You'd reached 85% of it."])
})

test('long turns notify only when asked to, from config.json', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { notify: { long_turn: true }, long_turn_seconds: 30 }
  await start($)
  await turn($, w, 1, { durationMs: 45_000 })
  await turn($, w, 2, { durationMs: 10_000 })
  expect(w.notes.map(n => n.text)).toEqual(['Turn finished after 45s · $0.38.'])
})

test('long turns stay quiet by default', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  await start($)
  await turn($, w, 1, { durationMs: 600_000 })
  expect(w.notes).toEqual([])
})

test('agents at work show in the footer labels (one-line layout), and a failed one raises a heads-up', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { lines: 1 }
  on('agent.spawn', () => ({ model: 'claude-haiku-4-5', agentId: 'a1' }))
  const modes: string[][] = []
  on('ui.render', { component: 'SessionMode' }, ($, e) => {
    modes.push([...e.props.modes])
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.modes.join(' & ')}</Text>
  })
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  await $.agent.spawn({ tool_use_id: 'tu1', prompt: 'p', description: 'Audit the README', subagentType: 'Explore',
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: true, fork: false } as never)
  w.agents = [{ id: 'a1', description: 'Audit the README', type: 'Explore', status: 'running' }]
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'g-line', surface, component: 'SessionMode', props: { modes: ['focus'] } })
    expect(modes[modes.length - 1]).toEqual(['focus', 'agents 1 running'])
    await ui.unmount()
  }
  const hint = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 140, rows: 40 } })
  expect(tails[tails.length - 1]).not.toMatch(/agents/)
  await hint.unmount()
  w.agents = [{ id: 'a1', description: 'Audit the README', type: 'Explore', status: 'failed' }]
  await w.clock.advance(15_000)
  expect(w.toasts).toContain('Background agent "Audit the README" failed.')
  const after = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect(modes[modes.length - 1]).toEqual([])
  await after.unmount()
})

test('the compaction forecast counts down in the footer (one-line layout) and suggests /compact; a compaction is logged', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { coach: true, lines: 1 }
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 296, cache_read_input_tokens: 900_000, cache_creation_input_tokens: 11_700 } }
  } as never)
  const modes: string[][] = []
  on('ui.render', { component: 'SessionMode' }, ($, e) => {
    modes.push([...e.props.modes])
    const { Text } = $.ui.resolve(e)
    return <Text>x</Text>
  })
  await start($)
  w.usage.tokens = 700_000
  await turn($, w, 1, { grow: 40_000 })
  await turn($, w, 2, { grow: 40_000 })
  await turn($, w, 3, { grow: 40_000 })
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect(modes[modes.length - 1]).toEqual(['compacts in ~4 turns'])
  await ui.unmount()
  await turn($, w, 4, { grow: 70_000 })
  await turn($, w, 5, { grow: 70_000 })
  expect(w.toasts.some(t => t.startsWith('◆ context compacts in ~'))).toBe(true)
  expect(w.suggested).toContain('/compact keep ')
  // Claude Code compacts mid-turn: its PostCompact note, read before the next request.
  await $.turn.start({ text: 'go', turnId: 't6' })
  const compactsMidTurn = async (index: number) => {
    await step($, 't6', index, 'high')
    w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'auto' })
    w.usage.tokens = 31_000
    await step($, 't6', index + 1, 'high')
  }
  await compactsMidTurn(0)
  expect(w.toasts).toContain('◆ context compacted · 912k → 31k')
  // The same heads-up again within ten minutes is no news; after that it is said again.
  await compactsMidTurn(2)
  expect(w.toasts.filter(t => t === '◆ context compacted · 912k → 31k').length).toBe(1)
  await w.clock.advance(11 * 60_000)
  await compactsMidTurn(4)
  expect(w.toasts.filter(t => t === '◆ context compacted · 912k → 31k').length).toBe(2)
  const later = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect(modes[modes.length - 1]).toEqual([])
  await later.unmount()
})

test('the same call failing three times in a row raises one toast; the calls themselves pass untouched', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.toolError = true
  await start($)
  const results = []
  for (let i = 0; i < 4; i++) results.push(await $.tool.call({ tool: 'Edit', file_path: '/work/hooks/core.ts', old_string: 'a', new_string: 'b' } as never))
  expect(results.every(r => r.isError === true && r.text === 'old_string not found')).toBe(true)
  expect(w.toasts.filter(t => t.includes('3× Edit failures in a row on core.ts'))).toHaveLength(1)
})

test('0.29: the coach names a lower effort in its heads-up, never switches it, and leaves the prompt box alone', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { coach: true }
  engineBelow(on)
  let switched = false
  on('config.set', () => {
    switched = true
    return { value: undefined } as never
  })
  await start($)
  await step($, 'observed', 0, 'high')
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 50, resetsAt: ISO(NOW + 3 * 3600) }], cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  expect(w.toasts.some(t => /^5-hour limit: out at .* less per hour: try \/effort medium\.$/.test(t))).toBe(true)
  // A suggestion in the prompt box can be replaced but never taken back: one left by a window
  // that has since cooled sat there for hours with nothing saying why. The heads-up says it instead.
  expect(w.suggested).toEqual([])
  expect(switched).toBe(false)
})

test('the coach has spoken for this window in another session: only the plain heads-up', { timeoutMs: 30_000 }, async ($, on) => {
  const resets = NOW + 3 * 3600
  const w = world(on, { [`coach:five_hour:${resets}`]: NOW - 600 })
  engineBelow(on)
  await start($)
  await step($, 'observed', 0, 'high')
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 50, resetsAt: ISO(resets) }], cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  expect(w.toasts.some(t => t.startsWith("At this pace you'll hit your 5-hour limit"))).toBe(true)
  expect(w.suggested).toEqual([])
})

test('a weekly window on pace to run out gets the plain heads-up, no coaching', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  await start($)
  await step($, 'observed', 0, 'high')
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'seven_day', percentUsed: 98, resetsAt: ISO(NOW + 86400) }], cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  expect(w.toasts.some(t => t.startsWith("At this pace you'll hit your weekly limit"))).toBe(true)
  expect(w.suggested).toEqual([])
})

test('today and this week add up across sessions in the store, and the pane says so', { timeoutMs: 30_000 }, async ($, on) => {
  const day = new Date(NOW * 1000 - new Date(NOW * 1000).getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  const w = world(on, { [`d:${day}:other-session`]: { cost: 10, turns: 4, tools: 12, colds: 0, agents: 1 }, 'd:2020-01-01:gone': { cost: 1 } })
  await start($)
  await turn($, w, 1, { tools: 2 })
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 90 } as never, viewport: { columns: 160, rows: 50 } })
  expect(await pane.find({ type: 'Text', text: /today \$10\.38 at API prices · 5 turns · 2 sessions/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /MCP linear: 40k of tool definitions, none called/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /CLAUDE\.md|\/home\// })).toBeUndefined()
})

test('/g-line card is a share card with no branch, path or account, copied as text', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['echo', 'someone@example.com'] }
  await start($)
  await turn($, w, 1, { tools: 3 })
  const answer = await $.command.run({ command: 'g-line', args: 'card' } as never)
  // Nothing goes back into the conversation: Claude reads a command's text.
  expect(answer).toEqual({})
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 90 } as never, viewport: { columns: 160, rows: 50 } })
  expect(await pane.find({ type: 'Text', text: 'g-line · session card' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /secret-branch|someone@|\/work/ })).toBeUndefined()
  await pane.press({ key: 'copy' })
  expect(w.copied[0]).toMatch(/^g-line · session card\n/)
  expect(w.copied[0]).toMatch(/lifeofgurpreet\/g-line/)
  expect(w.copied[0]).not.toMatch(/secret-branch|someone@/)
})

test('an account reading that fails or runs out of time keeps the last one and is tried again within a minute', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let answer: 'seat' | 'slow' | 'other' = 'seat'
  let calls = 0
  w.run = argv => {
    if (argv[0] !== 'acct') return undefined
    calls += 1
    if (answer === 'slow') throw new Error('timed out after 5000 ms')
    return { value: { exitCode: 0, stdout: `account ${answer}@example.com (via my-accounts)\n`, stderr: '' } }
  }
  const shown = async () => {
    await $.command.run({ command: 'g-line', args: '' } as never)
    const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
      props: { bodyColumns: 90 } as never, viewport: { columns: 160, rows: 50 } })
    const text = (await pane.find({ type: 'Text', text: /@example\.com/ }))?.text
    await pane.unmount()
    return text
  }
  await start($)
  expect(await shown()).toBe('account seat@example.com (via my-accounts)')
  answer = 'slow'
  await w.clock.advance(10 * 60 * 1000)
  expect(await shown()).toBe('account seat@example.com (via my-accounts)')
  const missed = calls
  answer = 'other'
  await w.clock.advance(60 * 1000)
  expect(calls).toBeGreaterThan(missed)
  expect(await shown()).toBe('account other@example.com (via my-accounts)')
})

test('nothing is added above the prompt and no status row is pinned', { timeoutMs: 30_000 }, async ($, on) => {
  world(on)
  let statuses = 0
  on('ui.status', () => {
    statuses += 1
    return { value: undefined } as never
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine band</Text>
  })
  await start($)
  const band = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'AbovePrompt',
    props: { bodyColumns: 100 } as never, viewport: { columns: 100, rows: 40 } })
  expect(await band.find({ type: 'Text', text: 'engine band' })).toBeDefined()
  expect(statuses).toBe(0)
})

test('with notifications off in /config, heads-ups stay in the terminal', { timeoutMs: 30_000, options: { notifications: false } }, async ($, on) => {
  const w = world(on)
  await start($)
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 97, resetsAt: ISO(NOW + 30) }], cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(60_000)
  expect(w.notes).toEqual([])
  expect(w.toasts).toContain("Your 5-hour usage window has reset. You'd reached 97% of it.")
})

test('export_state writes the figures as JSON for other bars, and only when asked', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { export_state: true }
  await start($)
  await w.clock.advance(15_000)
  const state = w.writes.filter(one => one.path === '/home/someone/.cache/g-line/state/session-1.json')
  expect(state.length).toBeGreaterThan(0)
  const body = JSON.parse(state[state.length - 1]?.text ?? '{}')
  expect(body.model).toBe('Opus 5.5')
  expect(body.line).toMatch(/^Opus 5\.5 · ctx 60%/)
})

test('the coach is off by default: a hot window gets the plain heads-up and nothing in the prompt box', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  await start($)
  await step($, 'observed', 0, 'high')
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 50, resetsAt: ISO(NOW + 3 * 3600) }], cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  expect(w.toasts.some(t => t.startsWith("At this pace you'll hit your 5-hour limit"))).toBe(true)
  expect(w.suggested).toEqual([])
})

test('/g-line off is silent: no toasts, notifications or suggestions while hidden', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { coach: true }
  await start($)
  await $.command.run({ command: 'g-line', args: 'off' } as never)
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 50, resetsAt: ISO(NOW + 3 * 3600) }], cost: { usd: 1 }, changed: ['rateLimits'] })
  w.toolError = true
  for (let i = 0; i < 3; i++) await $.tool.call({ tool: 'Edit', file_path: '/work/a.ts', old_string: 'a', new_string: 'b' } as never)
  await w.clock.settle()
  expect(w.toasts).toEqual(['g-line hidden, and quiet until /g-line on.'])
  expect(w.notes).toEqual([])
  expect(w.suggested).toEqual([])
})

test('a turn that fails the same tool twice and jumps the context leads its receipt with the failures', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s · done 3:45 PM`}</Text>
  })
  await start($)
  await turn($, w, 1)
  await $.turn.start({ text: 'go', turnId: 't2' })
  w.toolError = true
  await $.tool.call({ tool: 'Bash', command: 'npm test' } as never)
  await $.tool.call({ tool: 'Bash', command: 'npm test -- --watch=false' } as never)
  w.toolError = false
  w.usage.cost += 0.5
  w.usage.tokens += 90_000
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't2',
    reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 140, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: '2 failed Bash calls' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'API $0.50' })).toBeDefined()
  await ui.unmount()
})

test('the 0.4 command still answers for one release, and says the new name', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  await start($)
  const answer = await $.command.run({ command: 'glanceline', args: 'off' } as never)
  expect(answer).toEqual({})
  expect(w.toasts[0]).toMatch(/^glanceline is now g-line: use \/g-line/)
})

test('Pulse is off by default and fetches nothing; turned on in the receipts-only layout, one static file feeds the spinner after 15 seconds', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { lines: 'receipts' }
  const fetched: string[] = []
  const feed = { schema: 1, generated_at: '2026-10-14T12:00:00Z', items: [
    { title: 'Claude Code 2.1.297 \u001b[31mreleased', url: 'https://github.com/anthropics/claude-code/releases', source: 'Claude Code releases' },
    { title: 'Not a link', url: 'javascript:alert(1)', source: 'x' },
  ] }
  on('http.fetch', ($, e) => {
    fetched.push(e.url)
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(feed) } } as never
  })
  const suffixes: string[] = []
  on('ui.render', { component: 'Spinner' }, ($, e) => {
    suffixes.push(e.props.suffix)
    const { Text } = $.ui.resolve(e)
    return <Text>x</Text>
  })
  await start($)
  await w.clock.settle()
  expect(fetched).toEqual([])
  await $.command.run({ command: 'g-line', args: 'pulse' } as never)
  await w.clock.settle()
  expect(fetched).toEqual(['https://raw.githubusercontent.com/lifeofgurpreet/g-line/pulse/pulse.json'])
  await $.turn.start({ text: 'go', turnId: 't1' })
  const early = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Spinner', requestId: 'main',
    props: { word: 'Sauteing', message: null, suffix: '…', mode: 'thinking' }, viewport: { columns: 160, rows: 40 } })
  expect(suffixes[suffixes.length - 1] ?? '').not.toMatch(/Claude Code 2\.1\.297/)
  await early.unmount()
  await w.clock.advance(16_000)
  const later = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Spinner', requestId: 'main',
    props: { word: 'Sauteing', message: null, suffix: '…', mode: 'thinking' }, viewport: { columns: 160, rows: 40 } })
  const shown = suffixes[suffixes.length - 1] ?? ''
  // The headline, cleaned of its escape sequence, with its source; the bad link never shows.
  expect(shown).toMatch(/│ Claude Code 2\.1\.297 released \(Claude Code releases\)$/)
  expect(shown).not.toMatch(/\u001b/)
  await later.unmount()
})

test('with a footer, Pulse keeps to its row: the spinner shows no headline, so only one moves at a time', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { pulse: true }
  feedServer(on)
  const suffixes: string[] = []
  on('ui.render', { component: 'Spinner' }, ($, e) => {
    suffixes.push(e.props.suffix)
    const { Text } = $.ui.resolve(e)
    return <Text>x</Text>
  })
  await start($)
  await w.clock.settle()
  await $.turn.start({ text: 'go', turnId: 't1' })
  await w.clock.advance(16_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Spinner', requestId: 'main',
    props: { word: 'Sauteing', message: null, suffix: '…', mode: 'thinking' }, viewport: { columns: 160, rows: 40 } })
  expect(suffixes[suffixes.length - 1] ?? '').not.toMatch(/│/)
  await ui.unmount()
})

test('Claude can read the figures only when claude_reads is on, as a JSON snapshot', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { claude_reads: true }
  const registered: string[] = []
  on('tool.register', ($, e) => {
    registered.push(e.name)
    return { value: { tool: `mcp__g-line__${e.name}` } } as never
  })
  await start($)
  expect(registered).toEqual(['status'])
  const answer = await $.tool.call({ tool: 'mcp__g-line__status', section: 'context' } as never) as unknown as { text: string }
  const body = JSON.parse(answer.text)
  expect(body.schema).toBe(2)
  expect(body.context.scope).toBe('main_session')
  expect(body.limits).toBeUndefined()
})

test('a compaction resets the cache figure: until the next turn writes the summary, it is not a cold rebuild of the old conversation', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { claude_reads: true }
  on('tool.register', ($, e) => ({ value: { tool: `mcp__g-line__${e.name}` } }) as never)
  let write = 4_000
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [],
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 200_000 - write, cache_creation_input_tokens: write } }
  } as never)
  const step = async (n: number) => {
    const stream = $.turn.step({ turnId: `t${n}`, index: 0, model: 'claude-opus-5-5', messageCount: 2 } as never)
    for await (const _ of stream) { /* drain */ }
    await stream.result
  }
  const cache = async () => {
    const answer = await $.tool.call({ tool: 'mcp__g-line__status', section: 'cache' } as never) as unknown as { text: string }
    return JSON.parse(answer.text).cache
  }
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step(1)
  expect((await cache()).state).toBe('estimated_warm')
  await w.clock.advance(2 * 3600 * 1000)
  expect(await cache()).toEqual(expect.objectContaining({ state: 'estimated_cold', rebuild_tokens_if_cold: 200_304 }))
  w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'auto' })
  w.usage.tokens = 31_000
  await w.clock.advance(60_000)
  expect(await cache()).toEqual(expect.objectContaining({ state: 'compacted', rebuild_tokens_if_cold: 31_000 }))
  write = 31_000
  await $.turn.start({ text: 'back', turnId: 't2' })
  await step(2)
  expect(await cache()).toEqual(expect.objectContaining({ state: 'estimated_warm', rebuild_tokens_if_cold: 200_304 }))
})

test('a context count that falls by half with no request between reads as a compaction, even unannounced', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { claude_reads: true }
  on('tool.register', ($, e) => ({ value: { tool: `mcp__g-line__${e.name}` } }) as never)
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [],
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 196_000, cache_creation_input_tokens: 4_000 } }
  } as never)
  await start($)
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
  await $.session.measure({ changed: ['context'], context: { tokens: 180_000, window: 1_000_000, percent: 18 }, rateLimits: [] } as never)
  const read = async () => JSON.parse((await $.tool.call({ tool: 'mcp__g-line__status', section: 'cache' } as never) as unknown as { text: string }).text).cache
  expect((await read()).state).toBe('estimated_warm')
  await $.session.measure({ changed: ['context'], context: { tokens: 28_000, window: 1_000_000, percent: 3 }, rateLimits: [] } as never)
  expect(await read()).toEqual(expect.objectContaining({ state: 'compacted', rebuild_tokens_if_cold: 28_000 }))
})

test('a compaction no event reports, while the context figure stands still, reads as one once the engine counts the context shrunk', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { claude_reads: true }
  on('tool.register', ($, e) => ({ value: { tool: `mcp__g-line__${e.name}` } }) as never)
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [],
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 211_000, cache_creation_input_tokens: 4_000 } }
  } as never)
  let reads = 0
  on('session.messages', () => {
    reads += 1
    return { value: [] } as never
  })
  await start($)
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
  const read = async () => JSON.parse((await $.tool.call({ tool: 'mcp__g-line__status', section: 'cache' } as never) as unknown as { text: string }).text).cache
  await w.clock.advance(4 * 60 * 1000)
  expect((await read()).state).toBe('estimated_warm')
  // The engine's own count of the context falls to a summary's; the last response's figure doesn't move.
  w.usage.counted = 3_000
  await w.clock.advance(60 * 60 * 1000)
  // Found without reading the conversation: 0.31 never asks for it.
  expect(reads).toBe(0)
  expect(await read()).toEqual(expect.objectContaining({ state: 'compacted', rebuild_tokens_if_cold: 3_000 }))
  expect(w.toasts.filter(t => t.includes('cold'))).toEqual([])
})

test('the settings view lists every setting with its origin; a key press applies it now and keeps it', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { git: true }
  await start($)
  await $.command.run({ command: 'g-line', args: 'settings' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 130 } as never, viewport: { columns: 160, rows: 60 } })
  expect(await pane.find({ type: 'Text', text: /^• config\.json · the branch on line 2$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^  default · a notification when a background agent ends$/ })).toBeDefined()
  await pane.press({ key: 'set-notify.agents' })
  await w.clock.settle()
  expect(await pane.find({ type: 'Text', text: /^• your choice · a notification when a background agent ends$/ })).toBeDefined()
  // Kept for later sessions, in the same spelling as config.json.
  expect(store.settings).toEqual({ notify: { agents: true } })
  await pane.unmount()
})

test('/g-line set changes a setting at once and says so; reset hands it back to the files', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { spinner: true }
  const suffixes: string[] = []
  on('ui.render', { component: 'Spinner' }, ($, e) => {
    suffixes.push(e.props.suffix)
    const { Text } = $.ui.resolve(e)
    return <Text>x</Text>
  })
  const spin = async () => {
    const m = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Spinner', requestId: 'main',
      props: { word: 'Sauteing', message: null, suffix: '…', mode: 'thinking' }, viewport: { columns: 160, rows: 40 } })
    const last = suffixes[suffixes.length - 1] ?? ''
    await m.unmount()
    return last
  }
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.tool.call({ tool: 'Read', file_path: '/work/a.ts' } as never)
  expect(await spin()).toMatch(/1 tool/)
  expect(await $.command.run({ command: 'g-line', args: 'set spinner off' } as never)).toEqual({})
  expect(w.toasts[w.toasts.length - 1]).toBe('Spinner extras: off.')
  expect(await spin()).not.toMatch(/tool/)
  await $.command.run({ command: 'g-line', args: 'reset spinner' } as never)
  expect(w.toasts[w.toasts.length - 1]).toBe('Spinner extras: on, from config.json.')
  expect(await spin()).toMatch(/1 tool/)
  await $.command.run({ command: 'g-line', args: 'set warp on' } as never)
  expect(w.toasts[w.toasts.length - 1]).toMatch(/^g-line has no setting "warp"/)
})

test('an edit to ~/.config/g-line/config.json reaches a running session on the beat', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  const fetched: string[] = []
  on('http.fetch', ($, e) => {
    fetched.push(e.url)
    return { value: { status: 200, ok: true, headers: {}, text: '{"schema":1,"items":[]}' } } as never
  })
  await start($)
  await w.clock.settle()
  expect(fetched).toEqual([])
  w.config = { pulse: true }
  mtime = 2
  await w.clock.advance(31_000)
  await w.clock.settle()
  expect(fetched).toEqual(['https://raw.githubusercontent.com/lifeofgurpreet/g-line/pulse/pulse.json'])
})

test('claude_reads turned on mid-session registers the status tool; turned off, the tool says so', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  const registered: string[] = []
  on('tool.register', ($, e) => {
    registered.push(e.name)
    return { value: { tool: `mcp__g-line__${e.name}` } } as never
  })
  await start($)
  expect(registered).toEqual([])
  await $.command.run({ command: 'g-line', args: 'set claude_reads on' } as never)
  expect(registered).toEqual(['status'])
  expect(w.toasts[w.toasts.length - 1]).toMatch(/^Claude reads: on\. Claude can call/)
  await $.command.run({ command: 'g-line', args: 'set status off' } as never)
  const answer = await $.tool.call({ tool: 'mcp__g-line__status' } as never) as unknown as { text: string }
  expect(JSON.parse(answer.text).state).toBe('disabled')
})

test('/g-line set all on turns every toggle on; reset clears the choices', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  on('tool.register', ($, e) => ({ value: { tool: `mcp__g-line__${e.name}` } }) as never)
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '{"schema":1,"items":[]}' } }) as never)
  await start($)
  await $.command.run({ command: 'g-line', args: 'set all on' } as never)
  expect(store.settings).toEqual({ spinner: true, footer_labels: true, short_hints: true, git: true, roster: true, toasts: true,
    notify: { cache: true, reset: true, long_turn: true, agents: true }, pulse: true, coach: true, claude_reads: true, export_state: true })
  await $.command.run({ command: 'g-line', args: 'reset' } as never)
  expect(store.settings).toEqual({})
  expect(w.toasts[w.toasts.length - 1]).toMatch(/^Choices made with \/g-line cleared/)
})

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const FEED = { schema: 1, generated_at: ISO(NOW - 3600), items: [
  { title: 'Claude Dashboards are in beta', url: 'https://x.com/claudeai/status/1', source: '𝕏 @claudeai', published_at: ISO(NOW - 7200),
    text: `Claude Dashboards are in beta today. ${ESC}]8;;https://evil.example${BEL}Build${ESC}]8;;${BEL} a live view of anything.`,
    likes: 4200, author_name: 'Claude', story: 'Anthropic ships Dashboards' },
  { title: 'Claude Code 2.1.301 released', url: 'https://github.com/anthropics/claude-code/releases', source: 'Claude Code releases',
    published_at: ISO(NOW - 4 * 3600) },
  { title: 'Older news', url: 'https://example.com/old', source: 'Hacker News', published_at: ISO(NOW - 2 * 86_400),
    points: 254, discussion: 'https://news.ycombinator.com/item?id=1' },
] }

/** The feed's server, and the engine's hint line for Pulse's row to sit under. */
function feedServer(on: On) {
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

const HINT_PROPS = { isDraft: false, isWorking: false, hint: '? for shortcuts' }

test('turned on, Pulse shows a headline under the prompt at once: who, how old, and the headline as a link', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'ghostty' })
  feedServer(on)
  await start($)
  const hint = async (columns: number) => $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: HINT_PROPS as never, viewport: { columns, rows: 40 } })
  let ui = await hint(160)
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  await ui.unmount()
  await $.command.run({ command: 'g-line', args: 'set pulse on' } as never)
  await w.clock.settle()
  ui = await hint(160)
  expect(await ui.find({ type: 'Text', text: '𝕏 @claudeai · 2h: ' })).toBeDefined()
  expect(await ui.find({ type: 'Link', text: 'Claude Dashboards are in beta' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: ' · /g-line news' })).toBeDefined()
  await ui.unmount()
  // Every 8 seconds, the next item.
  await w.clock.advance(8_000)
  ui = await hint(160)
  expect(await ui.find({ type: 'Link', text: 'Claude Code 2.1.301 released' })).toBeDefined()
  await ui.unmount()
  // Too narrow for a headline worth reading: no row.
  ui = await hint(30)
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  await ui.unmount()
  // `/g-line open` opens the one shown, or copies it where no browser can open.
  await $.command.run({ command: 'g-line', args: 'open' } as never)
  expect(w.toasts[w.toasts.length - 1]).toMatch(/^◆ opened github\.com in your browser$/)
  // In the fullscreen terminal, where Claude Code reports clicks, the headline is g-line's own
  // control: a plain click opens it, whatever the terminal does with links.
  const opened = w.toasts.length
  ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: HINT_PROPS as never, viewport: { columns: 160, rows: 40, isFullscreen: true } as never })
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  await ui.press({ key: 'pulse-open' })
  expect(w.toasts.length).toBe(opened + 1)
  expect(w.toasts[w.toasts.length - 1]).toMatch(/^◆ opened \S+ in your browser$/)
  await ui.unmount()
})

test('0.12.1: with Pulse on in an interactive session, g-line asks for links in Claude Code\'s own process', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { pulse: true }
  const set: [string, unknown][] = []
  on('env.set', ($, e) => {
    set.push([(e as unknown as { name: string }).name, (e as unknown as { value: unknown }).value])
    return { value: {} } as never
  })
  await start($)
  expect(set).toEqual([['FORCE_HYPERLINK', '1']])
})

test('0.12.1: Pulse off, nothing is set', { timeoutMs: 30_000 }, async ($, on) => {
  world(on)
  const set: unknown[] = []
  on('env.set', ($, e) => {
    set.push(e)
    return { value: {} } as never
  })
  await start($)
  expect(set).toEqual([])
})

test('where Claude Code draws no links (herdr), the headline is plain text, said once; FORCE_HYPERLINK makes it a link', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'herdr', HERDR_ENV: '1' })
  w.config = { pulse: true }
  feedServer(on)
  await start($)
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: HINT_PROPS as never, viewport: { columns: 160, rows: 40 } })
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Claude Dashboards are in beta' })).toBeDefined()
  await ui.unmount()
  expect(w.toasts.filter(text => text.includes('FORCE_HYPERLINK=0')).length).toBe(1)
  await w.clock.advance(16_000)
  expect(w.toasts.filter(text => text.includes('FORCE_HYPERLINK=0')).length).toBe(1)
  // The reader prints the whole address once, for the terminal to find, instead of a link it would print twice.
  await $.command.run({ command: 'g-line', args: 'news' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 90 } as never, viewport: { columns: 160, rows: 60 } })
  expect(await pane.find({ type: 'Link' })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: 'https://x.com/claudeai/status/1' })).toBeDefined()
  await pane.unmount()
})

test('after one pass through the feed the row holds still, and a headline comes back only after its 30-minute rest', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  let countReads = 0
  const w = world(on, {}, kept, { TERM_PROGRAM: 'ghostty' })
  w.beforeStoreRead = async key => {
    if (key === 'pulse_shown') countReads += 1
  }
  w.config = { pulse: true }
  feedServer(on)
  await start($)
  await w.clock.settle()
  const row = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: HINT_PROPS as never, viewport: { columns: 160, rows: 40 } })
    const link = await ui.find({ type: 'Link' })
    await ui.unmount()
    return link?.text
  }
  const seen = [await row()]
  for (let i = 0; i < 2; i++) {
    await w.clock.advance(8_000)
    seen.push(await row())
  }
  expect(new Set(seen).size).toBe(3)
  // Every headline shown: the third holds, minute after minute.
  const beforeRest = countReads
  for (let i = 0; i < 10; i++) {
    await w.clock.advance(60_000)
    expect(await row()).toBe(seen[2])
  }
  expect(countReads).toBe(beforeRest)
  // The counts are kept for every session on the machine.
  expect(Object.keys(kept.pulse_shown as object).length).toBe(3)
  // Past the rest, the one shown longest ago comes back.
  await w.clock.advance(19 * 60_000 + 50_000)
  expect(await row()).toBe(seen[0])
  expect(countReads).toBeGreaterThan(beforeRest)
})

test('inside tmux 3.4, which passes links on, the headline is a link as Claude Code draws one', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'tmux', TERM_PROGRAM_VERSION: '3.4', TMUX: '/tmp/tmux-1/default,1,0' })
  w.config = { pulse: true }
  feedServer(on)
  await start($)
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: HINT_PROPS as never, viewport: { columns: 160, rows: 40 } })
  expect(await ui.find({ type: 'Link', text: 'Claude Dashboards are in beta' })).toBeDefined()
  await ui.unmount()
})

test('on a Linux box with no display (a herdr server reached over SSH), /g-line open copies the link instead of opening nothing', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { HERDR_ENV: '1' })
  const ran: string[] = []
  w.run = argv => {
    ran.push(argv[0] ?? '')
    return argv[0] === 'uname' ? { value: { exitCode: 0, stdout: 'Linux\n', stderr: '' } } : undefined
  }
  w.config = { pulse: true }
  feedServer(on)
  await start($)
  await w.clock.settle()
  await $.command.run({ command: 'g-line', args: 'open' } as never)
  expect(ran).not.toContain('xdg-open')
  expect(ran).not.toContain('open')
  expect(w.copied).toEqual(['https://x.com/claudeai/status/1'])
  expect(w.toasts[w.toasts.length - 1]).toBe('◆ link to x.com copied · no browser opens on this machine, so paste it in your browser')
})

test('Pulse slow moves on every 40 seconds, paused not at all; the reader still pages', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'ghostty' })
  w.config = { pulse: true, pulse_speed: 'slow' }
  feedServer(on)
  await start($)
  await w.clock.settle()
  const shown = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: HINT_PROPS as never, viewport: { columns: 160, rows: 40 } })
    const link = await ui.find({ type: 'Link' })
    await ui.unmount()
    return link?.text
  }
  const first = await shown()
  await w.clock.advance(8_000)
  expect(await shown()).toBe(first)
  await w.clock.advance(32_000)
  expect(await shown()).not.toBe(first)
  await $.command.run({ command: 'g-line', args: 'set pulse_speed paused' } as never)
  const held = await shown()
  await w.clock.advance(120_000)
  expect(await shown()).toBe(held)
})

test('m in the reader mutes the picked source on the row, keeps it listed as muted, and m again brings it back', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'ghostty' })
  w.config = { pulse: true }
  feedServer(on)
  await start($)
  await w.clock.settle()
  const row = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: HINT_PROPS as never, viewport: { columns: 160, rows: 40 } })
    const link = await ui.find({ type: 'Link' })
    await ui.unmount()
    return link?.text
  }
  expect(await row()).toBe('Claude Dashboards are in beta')
  await $.command.run({ command: 'g-line', args: 'news' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 90 } as never, viewport: { columns: 160, rows: 60 } })
  await pane.press({ key: 'mute' })
  expect(w.toasts[w.toasts.length - 1]).toBe("Muted 𝕏 @claudeai on Pulse's row and spinner; m here unmutes it.")
  expect(await pane.find({ type: 'Text', text: ' muted' })).toBeDefined()
  for (let i = 0; i < 4; i++) {
    expect(await row()).not.toBe('Claude Dashboards are in beta')
    await w.clock.advance(8_000)
  }
  await pane.press({ key: 'mute' })
  expect(w.toasts[w.toasts.length - 1]).toBe('𝕏 @claudeai is back on Pulse.')
  expect(await pane.find({ type: 'Text', text: ' muted' })).toBeUndefined()
  await pane.unmount()
})

test('/g-line news lists every item in the feed\'s order, the picked one in full; j moves on', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'ghostty' })
  w.config = { pulse: true }
  feedServer(on)
  await start($)
  await w.clock.settle()
  expect(await $.command.run({ command: 'g-line', args: 'news' } as never)).toEqual({})
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 90 } as never, viewport: { columns: 160, rows: 60 } })
  expect(await pane.find({ type: 'Text', text: '3 items, best first · updated 1h ago' })).toBeDefined()
  // The picked item: who and when, then its whole text with the feed's escapes stripped, then its link.
  expect(await pane.find({ type: 'Text', text: '𝕏 Claude @claudeai · 2h · ♥ 4.2k' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'Claude Dashboards are in beta today. Build a live view of anything.' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: new RegExp(ESC) })).toBeUndefined()
  expect(await pane.find({ type: 'Link', text: 'x.com/claudeai/status/1' })).toBeDefined()
  // The others: the headline, then who and when.
  expect(await pane.find({ type: 'Text', text: 'Older news' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'Hacker News · 2d · ▲ 254' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: '↳ Anthropic ships Dashboards' })).toBeDefined()
  await pane.press({ key: 'next' })
  expect(await pane.find({ type: 'Text', text: 'Claude Code releases · 4h' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'Claude Code 2.1.301 released' })).toBeDefined()
  await pane.press({ key: 'next' })
  expect(await pane.find({ type: 'Link', text: 'Comments on Hacker News' })).toBeDefined()
  await pane.press({ key: 'discussion' })
  expect(w.toasts[w.toasts.length - 1]).toBe('◆ opened news.ycombinator.com in your browser')
  await pane.unmount()
})

// ------------------------------------------------------------------ guard

const GUARD = {
  rules: [
    { left: 20, effort: 'medium' },
    { left: 10, agents: 'sonnet' },
    { left: 5, stop: true, unless_reset_within: '1h' },
  ],
}

/** Claude Code beneath the guard: what each request, prompt and spawn arrived as at the bottom. */
function engineBelow(on: On) {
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

async function step($: Engine, turnId: string, index: number, effort: string, model = 'claude-opus-5-5') {
  const stream = $.turn.step({ turnId, index, model, effort, messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
}

async function spawn($: Engine, type = 'general-purpose', model?: string) {
  await $.agent.spawn({ tool_use_id: 'tu', prompt: 'p', description: 'Look into it', subagentType: type, ...(model ? { model } : {}),
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: false, fork: false } as never)
}

async function measure($: Engine, w: World, percentUsed: number, resetsIn = 2 * 3600) {
  w.usage.limits = [{ kind: 'five_hour', percentUsed, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + resetsIn) }]
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
    cost: { usd: 1 }, changed: ['rateLimits'] })
}

/** The engine's hint line, for line 2 to sit under. */
function hintBelow(on: On) {
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
}

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never

test('the guard is off by default: at 3% left nothing is refused, lowered or moved', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 97)
  expect(await $.prompt.submit(typed('go on'))).toEqual({ text: 'go on' })
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  await spawn($)
  expect(seen.efforts).toEqual(['xhigh'])
  expect(seen.models).toEqual([undefined])
  expect(w.toasts.some(t => t.includes('guard'))).toBe(false)
})

async function stepResult($: Engine, turnId: string, index: number) {
  const stream = $.turn.step({ turnId, index, model: 'claude-opus-5-5', effort: 'high', messageCount: 2 + index * 2 } as never) as unknown as AsyncIterator<unknown, unknown>
  let r = await stream.next()
  while (!r.done) r = await stream.next()
  const v = r.value as { value?: unknown } | undefined
  return ((v && 'value' in v ? v.value : v) ?? {}) as { usage: unknown; toolUses: unknown[] }
}

test('0.9.0: a stop with end_turn ends a running turn before its next request once the rule starts mid-turn; a plain stop never does', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true, end_turn: true }] } }
  const seen = engineBelow(on)
  const aborted: string[] = []
  on('turn.abort', ($, e) => {
    aborted.push((e as unknown as { turnId: string }).turnId)
    return { value: undefined } as never
  })
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  hintBelow(on)
  await start($)
  await measure($, w, 50)
  await w.clock.advance(15_000)
  await $.turn.start({ text: 'go', turnId: 't1' })
  expect((await stepResult($, 't1', 0)).usage).not.toBeNull()
  // The window falls past the rule while the turn runs: the next step makes no request.
  await measure($, w, 92)
  const ended = await stepResult($, 't1', 1)
  expect(ended.usage).toBeNull()
  expect(ended.toolUses).toEqual([])
  expect(seen.efforts).toEqual(['high'])
  expect(aborted).toEqual(['t1'])
  expect(w.toasts.some(t => /^g-line ended this turn before its next request: 8% of the 5-hour window left, at or under your 10% stop\. It resets at (?:\w{3} )?\d\d:\d\d, in (?:2h|1h 59m)\. To carry on anyway, type "continue" and press Enter twice\.$/.test(t))).toBe(true)
  await $.turn.complete({ answer: '', durationMs: 64_000, isAborted: true, turnId: 't1', reason: 'aborted',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } } as never)
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-t1' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-t1',
    props: { word: 'Worked' } as never, viewport: { columns: 200, rows: 5 } })
  expect(await line.find({ type: 'Text', text: /guard: ended the turn, 8% 5h left/ })).toBeDefined()
  await line.unmount()
  // A turn let through with the rule in force (once) runs to its end.
  await $.command.run({ command: 'g-line', args: 'guard once' } as never)
  expect(await $.prompt.submit(typed('continue'))).toEqual({ text: 'continue' })
  await $.turn.start({ text: 'continue', turnId: 't2' })
  expect((await stepResult($, 't2', 0)).usage).not.toBeNull()
  expect((await stepResult($, 't2', 1)).usage).not.toBeNull()
  expect(aborted).toEqual(['t1'])
})

test('0.9.0: without end_turn, or while paused, a turn runs on past a stop rule', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  const seen = engineBelow(on)
  const aborted: string[] = []
  on('turn.abort', ($, e) => {
    aborted.push((e as unknown as { turnId: string }).turnId)
    return { value: undefined } as never
  })
  await start($)
  await measure($, w, 50)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await stepResult($, 't1', 0)
  await measure($, w, 95)
  expect((await stepResult($, 't1', 1)).usage).not.toBeNull()
  expect(seen.efforts.length).toBe(2)
  expect(aborted).toEqual([])
  // end_turn, but paused: runs on.
  w.config = { guard: { rules: [{ left: 10, stop: true, end_turn: true }] } }
  await w.clock.advance(31_000)
  await $.command.run({ command: 'g-line', args: 'guard pause 30m' } as never)
  await measure($, w, 50)
  await $.turn.start({ text: 'go', turnId: 't2' })
  await stepResult($, 't2', 0)
  await measure($, w, 95)
  expect((await stepResult($, 't2', 1)).usage).not.toBeNull()
  expect(aborted).toEqual([])
})

test('0.11.0: with guard.queue a typed prompt the guard holds is sent on its own once the guard lets go', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  const held = await $.prompt.submit(typed('finish the report'))
  expect(held.drop).toMatch(/Queued for about \d\d:\d\d.*; Enter again sends it now\.$/)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /guard: held, 5% 5h left till \d\d:\d\d, 1 queued/ })).toBeDefined()
  await ui.unmount()
  // Still held: nothing goes.
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual([])
  // The window resets: the next beat sends it, once.
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual(['finish the report'])
  expect(w.toasts.some(t => t === '◆ sent the prompt g-line was holding')).toBe(true)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual(['finish the report'])
})

test('0.11.0: /g-line guard cancel drops a queued prompt', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('later please'))).drop).toBeDefined()
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual([])
  expect(w.toasts.some(t => t.startsWith('g-line won\'t send the prompt it was holding'))).toBe(true)
})

test('a stop rule refuses new prompts with the window, what is left and the way past; once and pause let them through', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 96)
  await w.clock.advance(15_000)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · held: 4% of 5h left')).length).toBe(1)
  const refused = await $.prompt.submit(typed('go on'))
  expect(refused.drop).toMatch(/^g-line held this: 4% of the 5-hour window left, at or under your 5% stop\. Lifts at \d\d:\d\d, in 59m\. Enter again sends it anyway/)
  // A loop's or schedule's wakeup is refused too; a typed slash command and a delivery into a running turn are not.
  expect((await $.prompt.submit({ text: 'check CI', wait: false, origin: { kind: 'scheduled-trigger' } } as never)).drop).toBeDefined()
  expect((await $.prompt.submit({ text: '/compact', wait: false, origin: { kind: 'composer' }, command: { name: 'compact', args: '' } } as never)).drop).toBeUndefined()
  expect((await $.prompt.submit({ text: 'agent done', wait: false, origin: { kind: 'task-notification' }, turnId: 't9' } as never)).drop).toBeUndefined()
  await $.command.run({ command: 'g-line', args: 'guard once' } as never)
  expect(await $.prompt.submit(typed('just this one'))).toEqual({ text: 'just this one' })
  expect((await $.prompt.submit(typed('and this?'))).drop).toBeDefined()
  // 0.9.1: the person sends the held prompt again, unchanged: it goes. A machine's repeat does not.
  expect(await $.prompt.submit(typed('and this?'))).toEqual({ text: 'and this?' })
  expect(w.toasts.some(t => t === '◆ sent anyway · 4% of the 5-hour window left')).toBe(true)
  expect((await $.prompt.submit(typed('and this?'))).drop).toBeDefined()
  expect((await $.prompt.submit(typed('something else'))).drop).toBeDefined()
  // A schedule held again in the same hold gets one line, not the whole story.
  expect((await $.prompt.submit({ text: 'check CI', wait: false, origin: { kind: 'scheduled-trigger' } } as never)).drop).toMatch(/^g-line: still held, lifts about \d\d:\d\d\.$/)
  await $.command.run({ command: 'g-line', args: 'guard pause 30m' } as never)
  expect(await $.prompt.submit(typed('paused'))).toEqual({ text: 'paused' })
  await $.command.run({ command: 'g-line', args: 'guard resume' } as never)
  expect((await $.prompt.submit(typed('resumed'))).drop).toBeDefined()
  // Off in this session alone: everything goes, line 2 says so, and on here brings the rule back.
  await $.command.run({ command: 'g-line', args: 'guard off here' } as never)
  expect(w.toasts.some(t => t.startsWith('g-line guard off in this session'))).toBe(true)
  expect(await $.prompt.submit(typed('mine'))).toEqual({ text: 'mine' })
  expect((await $.prompt.submit({ text: 'check CI', wait: false, origin: { kind: 'scheduled-trigger' } } as never)).drop).toBeUndefined()
  const here = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 160, rows: 40 } })
  expect(await here.find({ type: 'Text', text: /^guard off here$/ })).toBeDefined()
  await here.unmount()
  await $.command.run({ command: 'g-line', args: 'guard on here' } as never)
  expect((await $.prompt.submit(typed('guarded again'))).drop).toBeDefined()
  expect(seen.prompts).toEqual(['/compact', 'agent done', 'just this one', 'and this?', 'paused', 'mine', 'check CI'])
  // Line 2 says so.
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 160, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^guard: held, 4% 5h left till \d\d:\d\d$/ })).toBeDefined()
  await ui.unmount()
  // Within the hour before the reset, the stop rule waits.
  await measure($, w, 97, 40 * 60)
  expect(await $.prompt.submit(typed('nearly reset'))).toEqual({ text: 'nearly reset' })
})

test('low on the window, the conversation runs at a lower effort and new subagents on Sonnet, and the receipt says so', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  hintBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  await start($)
  await measure($, w, 92)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  await step($, 't1', 1, 'xhigh')
  await spawn($)
  await spawn($, 'Explore')
  await spawn($, 'general-purpose', 'haiku')
  // Effort only ever goes down: a request already at low stays there.
  expect(seen.efforts).toEqual(['medium', 'medium'])
  expect(seen.models).toEqual(['sonnet', undefined, 'haiku'])
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-1' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await line.find({ type: 'Text', text: 'guard: effort medium, 1 agent on a cheaper model' })).toBeDefined()
  await line.unmount()
  // Line 2 shows the effort set and the effort that ran.
  const hint = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await hint.find({ type: 'Text', text: /xhigh→medium/ })).toBeDefined()
  await hint.unmount()
  // The roster's heartbeat carries the effort the turn ran at, not the one set.
  await w.clock.advance(15_000)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ effort: 'medium' }))
  // The window resets: effort is the person's again, said once.
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(w.toasts.filter(t => t.includes('effort is yours again')).length).toBe(1)
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'xhigh')
  expect(seen.efforts[seen.efforts.length - 1]).toBe('xhigh')
  await w.clock.advance(15_000)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ effort: 'xhigh' }))
})

test('where a change of effort would rebuild the cache, the guard waits for the cache to go cold', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 50)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high', 'claude-opus-5')
  await measure($, w, 85)
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'high', 'claude-opus-5')
  expect(seen.efforts).toEqual(['high', 'high'])
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: 'guard: effort medium when cache cold' })).toBeDefined()
  await ui.unmount()
  await w.clock.advance(2 * 3600 * 1000)
  await measure($, w, 85)
  await $.turn.start({ text: 'back', turnId: 't3' })
  await step($, 't3', 0, 'high', 'claude-opus-5')
  expect(seen.efforts[2]).toBe('medium')
})

test('0.24.0: /model shows the new model on line 2 before any turn runs on it; its effort waits for that turn', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  on('command.run', ($, e) => {
    if (e.command === 'model') w.model = e.args
    return { text: `Set model to ${e.args}` } as never
  })
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  expect(await line2Has($, /^Opus 5\.5 xhigh$/)).toBe(true)
  // `/model claude-fable-5-2`: Claude Code holds the new model; no request has run on it yet.
  await $.command.run({ command: 'model', args: 'claude-fable-5-2' } as never)
  expect(await line2Has($, /^Fable 5\.2$/)).toBe(true)
  expect(await line2Has($, /Opus|xhigh/)).toBe(false)
  // The picker and a fallback change it without a command g-line sees: the next beat reads it.
  w.model = 'claude-sonnet-5-5'
  await w.clock.advance(15_000)
  expect(await line2Has($, /^Sonnet 5\.5$/)).toBe(true)
  // The first request on the chosen model names its effort again.
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'high', 'claude-sonnet-5-5')
  expect(await line2Has($, /^Sonnet 5\.5 high$/)).toBe(true)
})

test('a model other than the one asked for answers: the receipt says which', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 9000, model: 'claude-sonnet-5-5' } }
  } as never)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word}`}</Text>
  })
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high', 'claude-opus-5-5[1m]')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-sonnet-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-1' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 4000 }, viewport: { columns: 160, rows: 40 } })
  expect(await line.find({ type: 'Text', text: 'answered by Sonnet 5.5' })).toBeDefined()
  await line.unmount()
  void w
})

test('keep-warm re-reads an idle hour-long cache at about 45 minutes, says so, and stops at its limit', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  hintBelow(on)
  const forks: string[] = []
  on('model.fork', ($, e) => {
    forks.push(e.prompt)
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(40 * 60_000)
  expect(forks.length).toBe(0)
  await w.clock.advance(9 * 60_000)
  expect(forks.length).toBe(1)
  expect(forks[0]).toMatch(/automatic keep-alive from the g-line plugin/)
  expect(w.toasts.filter(t => /^◆ cache kept warm · 100k re-read after 4\dm idle$/.test(t)).length).toBe(1)
  // The countdown starts over from the re-read: still warm well past the first hour.
  await w.clock.advance(30 * 60_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^cache warm/ })).toBeDefined()
  await ui.unmount()
  await w.clock.advance(60 * 60_000)
  expect(forks.length).toBe(2)
  // Only the first re-read of an idle stretch is said; line 2 counts the rest.
  expect(w.toasts.filter(t => t.includes('cache kept warm')).length).toBe(1)
  await w.clock.advance(120 * 60_000)
  expect(forks.length).toBe(2)
})

test('0.33.2: while keep-warm waits, it reads Claude Code\'s settings once a minute, not on every beat', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  hintBelow(on)
  const forks: string[] = []
  on('model.fork', ($, e) => {
    forks.push(e.prompt)
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(5 * 60_000)
  const before = w.settingsReads ?? 0
  // 80 beats: until 0.33.2 each read the settings (80); now one read stands a minute for keep-warm
  // and the status line check alike (20).
  await w.clock.advance(20 * 60_000)
  expect((w.settingsReads ?? 0) - before).toBeLessThanOrEqual(21)
  // Keep-warm itself is as it was: one re-read at about 45 minutes.
  expect(forks.length).toBe(0)
  await w.clock.advance(24 * 60_000)
  expect(forks.length).toBe(1)
})

test('a cache keeps the lifetime it was written with: the 5-hour window filling later does not turn it cold', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 40, 3 * 3600)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // Ten minutes on, other sessions on the account fill the window. The hour-long cache is still there.
  await w.clock.advance(10 * 60_000)
  await measure($, w, 100, 3 * 3600)
  await w.clock.advance(15_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^cache warm ~4\dm/ })).toBeDefined()
  await ui.unmount()
})

test('the guard pane says what keep-warm makes of this conversation now', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(10 * 60_000)
  await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 50 } })
  expect(await pane.find({ type: 'Text', text: /keep-warm: after 45m idle, up to 2 times, 50k\+ context, 0 so far · now: not idle long enough/ })).toBeDefined()
  await pane.unmount()
})

test('0.20: a re-read that finds no cache ends the stretch; the second time keep-warm is off for the session', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 100_000 } } } as never
  })
  await start($)
  await measure($, w, 40)
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  }
  await turnOf('t1')
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(1)
  // Once is the stretch's end, said nowhere: the next stretch tries again.
  expect(w.toasts.some(t => t.includes('keep-warm off'))).toBe(false)
  await turnOf('t2')
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(2)
  expect(w.toasts.filter(t => t === '◆ keep-warm off in this session · twice the kept cache was gone (a re-read wrote 100k of 100k)').length).toBe(1)
  await turnOf('t3')
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(2)
})

test('0.20: a re-read that gets no answer (an API error) is tried again, and keep-warm stays on', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return forks <= 2
      ? { value: { isAnswered: false, reason: 'api-error' } } as never
      : { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(3)
  expect(w.toasts.filter(t => t.includes('cache kept warm')).length).toBe(1)
  expect(w.toasts.some(t => t.includes('keep-warm off'))).toBe(false)
})

test('0.20: a guard pause leaves keep-warm running, and a reading from before the 5-hour reset counts as a full window', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  // 95% of the five hours used, resetting in 30 minutes: low now, a fresh window by the time the cache needs keeping.
  await measure($, w, 95, 30 * 60)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.command.run({ command: 'g-line', args: 'guard pause 2h' } as never)
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(1)
})

test('0.20: a cold rebuild says on its receipt why keep-warm did not keep the cache, and the day counts it', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { after: '45m', max: 1 } } }
  let lapsed = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    const usage = lapsed
      ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 120_000, model: 'claude-opus-5-5' }
      : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 110_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  } as never)
  on('model.fork', () => ({ value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 120_000, cache_creation_input_tokens: 0 } } }) as never)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word}`}</Text>
  })
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
    await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
      origin: { kind: 'engine' }, uuid: `line-${id}` } as never)
  }
  await start($)
  await measure($, w, 40)
  await turnOf('t1')
  // One re-read allowed: the second hour has none left, so the cache lapses.
  await w.clock.advance(150 * 60_000)
  lapsed = true
  await turnOf('t2')
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-t2',
    props: { word: 'Baked', durationMs: 4000 }, viewport: { columns: 200, rows: 40 } })
  expect(await line.find({ type: 'Text', text: /cache cold · rebuilt 12\dk · out of re-reads/ })).toBeDefined()
  await line.unmount()
  await w.clock.advance(1000)
  const day = Object.entries(kept).find(([key]) => key.startsWith('d:'))?.[1] as { coldWhy?: Record<string, number> } | undefined
  expect(day?.coldWhy).toEqual({ 'out of re-reads': 1 })
})

/** A 120k conversation left idle for 150 minutes with one re-read allowed (`keepWarm` as written): the compactions that reached the engine. */
async function outOfRereads($: Engine, on: On, keepWarm: unknown) {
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

test('0.21: out of re-reads, keep-warm compacts the idle conversation once, while its cache is still warm', { timeoutMs: 30_000 }, async ($, on) => {
  expect((await outOfRereads($, on, { after: '45m', max: 1 })).length).toBe(1)
})

test('0.21: with compact: false keep-warm lets the cache lapse as before', { timeoutMs: 30_000 }, async ($, on) => {
  expect((await outOfRereads($, on, { after: '45m', max: 1, compact: false })).length).toBe(0)
})

/** A 250k conversation idle for 55 minutes under keep-warm (`keepWarm` as written): how many re-reads it got. */
async function bigIdle($: Engine, on: On, stored: Record<string, unknown> = {}, account?: string, keepWarm: unknown = true) {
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

test('with compact: false keep-warm stands aside where Claude Code compacts an idle conversation itself', { timeoutMs: 30_000 }, async ($, on) => {
  // A session on this account was seen compacting while idle an hour ago.
  expect(await bigIdle($, on, { 'idle-compacts:machine': (NOW - 3600) * 1000 }, undefined, { compact: false })).toBe(0)
})

test('0.21: keep-warm holds a big conversation where Claude Code compacts idle ones, and stands that compaction down', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await stages($, on, true, { 'idle-compacts:machine': (NOW - 3600) * 1000 })
  await w.clock.advance(55 * 60_000)
  expect(run.forks).toBe(1)
  // Claude Code's idle compaction comes about 54 minutes in: keep-warm re-read at 45, so the hold
  // file the PreCompact command reads names a second still to come.
  expect(Number(holdWrites(w).at(-1)?.text) > NOW + 55 * 60).toBe(true)
})

test('0.19.3: a sighting on another account leaves this account\'s big conversations to keep-warm', { timeoutMs: 30_000 }, async ($, on) => {
  // One machine, many accounts: Claude Code turns idle compaction on per account.
  expect(await bigIdle($, on, { 'idle-compacts:other@example.com': (NOW - 3600) * 1000 }, 'me@example.com')).toBe(1)
})

test('0.19.3: a sighting on this account still counts when the account is read', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compacts:me@example.com': (NOW - 3600) * 1000 }, 'me@example.com', { compact: false })).toBe(0)
})

test('0.19.3: the old machine-wide sighting no longer counts', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compaction-seen': (NOW - 3600) * 1000 })).toBe(1)
})

test('0.20: a sighting from before 0.20 (it may have been a /clear) no longer counts', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compaction-seen:machine': (NOW - 3600) * 1000 })).toBe(1)
})

/** A 300-message conversation shrunk to `left` while idle, after `/command` when given: the idle-compaction sightings it left. */
async function shrunkIdle($: Engine, on: On, left: number, command?: string) {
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

test('0.20: a conversation that shrank to a summary with nobody typing is an idle compaction', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 1)).toEqual(['idle-compacts:machine'])
})

test('0.20: /clear is no idle compaction', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 0, 'clear')).toEqual([])
})

test('0.20: an emptied conversation is no idle compaction, even unseen', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 0)).toEqual([])
})

test('0.20: /compact and /rewind while idle are the person\'s, not idle compaction', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 1, 'compact')).toEqual([])
})

test('0.20: /rewind while idle is no idle compaction', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await shrunkIdle($, on, 3, 'rewind')).toEqual([])
})

test('0.18.0: until an idle compaction is seen on this machine, keep-warm keeps a big conversation warm', { timeoutMs: 30_000 }, async ($, on) => {
  // Claude Code switches idle compaction on per account, out of sight: none seen, none counted on.
  expect(await bigIdle($, on)).toBe(1)
})

test('0.18.0: an idle compaction seen counts from then on, and an old sighting does not', { timeoutMs: 30_000 }, async ($, on) => {
  expect(await bigIdle($, on, { 'idle-compacts:machine': (NOW - 30 * 86_400) * 1000 })).toBe(1)
})

test('0.18.0: a compaction with no turn running records that Claude Code compacts idle conversations here', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  engineBelow(on)
  const compacts = async (trigger: string) => {
    w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger })
    await w.clock.advance(60_000)
  }
  const done = (turnId: string) => $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId, reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  // Mid-turn: Claude Code's, but not idle.
  await compacts('auto')
  expect(w.toasts).toContain('◆ context compacted')
  expect(kept['idle-compacts:machine']).toBeUndefined()
  await step($, 't1', 1, 'high')
  await done('t1')
  // The person's own /compact.
  await compacts('manual')
  expect(w.toasts).toContain('◆ context compacted by /compact')
  expect(kept['idle-compacts:machine']).toBeUndefined()
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'high')
  await done('t2')
  await compacts('auto')
  expect(typeof kept['idle-compacts:machine']).toBe('number')
})

test('0.19.3: a big conversation that lapses uncompacted after an idle hour clears the sighting', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = { 'idle-compacts:machine': (NOW - 3600) * 1000 }
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { compact: false } } }
  let lapsed = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    const usage = lapsed
      ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 250_000, model: 'claude-opus-5-5' }
      : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  } as never)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 250_000, cache_creation_input_tokens: 0 } } } as never
  })
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  }
  await start($)
  await measure($, w, 40)
  await turnOf('t1')
  // Keep-warm stands aside for the compaction the sighting promises; none comes.
  await w.clock.advance(65 * 60_000)
  expect(forks).toBe(0)
  lapsed = true
  await turnOf('t2')
  expect(kept['idle-compacts:machine']).toBe(0)
  expect(w.toasts.filter(t => t === '◆ big conversations here are kept warm again · no idle compaction came').length).toBe(1)
  // From now on the account's big conversations are kept warm.
  lapsed = false
  await turnOf('t3')
  await w.clock.advance(55 * 60_000)
  expect(forks).toBe(1)
})

test('0.19.3: a cache that lapses within the hour leaves the sighting alone', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = { 'idle-compacts:machine': (NOW - 3600) * 1000 }
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { compact: false } } }
  let lapsed = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    const usage = lapsed
      ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 250_000, model: 'claude-opus-5-5' }
      : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  } as never)
  const turnOf = async (id: string) => {
    await $.turn.start({ text: 'go', turnId: id })
    await step($, id, 0, 'high')
    await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
      usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  }
  await start($)
  await measure($, w, 40)
  await turnOf('t1')
  await w.clock.advance(20 * 60_000)
  lapsed = true
  await turnOf('t2')
  await w.clock.advance(60_000)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
  expect(kept['idle-compacts:machine']).not.toBe(0)
})

/** Whether line 2 says anything about the cache right now. */
async function cacheShown($: Engine) {
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  const found = await ui.find({ type: 'Text', text: /^cache / })
  await ui.unmount()
  return found !== undefined
}

const RESUMED = '/home/someone/.cache/g-line/resume/session-1.json'

/** What hooks.json's SessionStart command leaves for a resumed conversation: Claude Code's figures. */
function resumed(w: World, since: number, context: number, expired: boolean | null, at = NOW) {
  w.files[RESUMED] = JSON.stringify({ at, since, context, expired })
}

async function line2Has($: Engine, text: RegExp) {
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  const found = await ui.find({ type: 'Text', text })
  await ui.unmount()
  return found !== undefined
}

test('0.18.0: a resumed conversation shows its cache before its first request, from Claude Code\'s own figures', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 600, 180_000, false)
  await start($)
  await measure($, w, 40)
  expect(await line2Has($, /^cache warm ~50m \(180k\)$/)).toBe(true)
  // Read once: the file is gone.
  expect(w.files[RESUMED]).toBeUndefined()
})

test('0.18.0: a conversation resumed after the cache lapsed reads cold, with what the next turn rebuilds', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 5 * 3600, 150_000, true)
  await start($)
  await measure($, w, 40)
  expect(await line2Has($, /^cache cold, next turn rebuilds 150k$/)).toBe(true)
})

test('0.18.0: Claude Code\'s verdict sets the lifetime: expired after 10 minutes means a five-minute cache', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 600, 90_000, true)
  await start($)
  await measure($, w, 40)
  expect(await line2Has($, /^cache cold/)).toBe(true)
})

test('0.18.0: figures the command leaves a little after the session starts are read on the beat', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  await start($)
  await measure($, w, 40)
  expect(await cacheShown($)).toBe(false)
  resumed(w, 120, 120_000, false)
  await w.clock.advance(16_000)
  expect(await line2Has($, /^cache warm ~5[78]m \(120k\)$/)).toBe(true)
})

test('0.18.0: a fresh start restores nothing, and neither does a file left from an earlier start', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  resumed(w, 60, 90_000, false, NOW - 3600)
  await start($)
  await measure($, w, 40)
  expect(await cacheShown($)).toBe(false)
})

test('0.18.0: keep-warm leaves a resumed conversation alone until its first request, then keeps it', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  resumed(w, 60, 100_000, false)
  await start($)
  await measure($, w, 40)
  await w.clock.advance(55 * 60_000)
  // Claude Code would answer `nothing-to-fork`: no re-read tried, and keep-warm still on.
  expect(forks).toBe(0)
  expect(w.toasts.some(t => t.startsWith('Keep-warm stopped'))).toBe(false)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(1)
})

// ------------------------------------------------------------ 0.7.1

test('an account change counts the cache cold: line 2 says so, the next turn\'s receipt says it rebuilt after the change', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  let rebuild = false
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: rebuild
        ? { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 101_000, model: 'claude-opus-5-5' }
        : { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 10_000, model: 'claude-opus-5-5' } }
  } as never)
  hintBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word}`}</Text>
  })
  const line2 = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
    const found = await ui.find({ type: 'Text', text: /^cache / })
    await ui.unmount()
    return found?.text
  }
  await start($)
  await measure($, w, 30)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  expect(await line2()).toMatch(/^cache warm/)
  // The account manager switches accounts; the next reading (ten minutes on) sees it.
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000)
  expect(await line2()).toBe('cache cold (account changed), next turn rebuilds 100k')
  expect(w.toasts.filter(t => t === '◆ account changed · the next turn starts a new cache').length).toBe(1)
  // The next turn writes the whole conversation again; its receipt says what it followed.
  rebuild = true
  await $.turn.start({ text: 'go', turnId: 't2' })
  const stream = $.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 4000 }, viewport: { columns: 160, rows: 40 } })
  expect(await line.find({ type: 'Text', text: 'cache cold after account change · rebuilt 101k' })).toBeDefined()
  await line.unmount()
  // The new account's cache is warm again.
  expect(await line2()).toMatch(/^cache warm/)
})

test('/g-line guard simulate tries the rules with no quota spent, and a headless run is told the guard has no readings', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  engineBelow(on)
  hintBelow(on)
  const logs: string[] = []
  on('ui.log', ($, e) => {
    logs.push((e as unknown as { text: string }).text)
    return { value: undefined } as never
  })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: false })
  expect(await $.prompt.submit({ text: 'run it', wait: false, origin: { kind: 'sdk' } } as never)).toEqual({ text: 'run it' })
  expect(await $.prompt.submit({ text: 'again', wait: false, origin: { kind: 'sdk' } } as never)).toEqual({ text: 'again' })
  expect(logs).toEqual(['g-line guard: no usage readings in this session yet, so its rules cannot act on this prompt.'])
  await $.command.run({ command: 'g-line', args: 'guard simulate 5h 96' } as never)
  expect(w.toasts.some(t => t.startsWith('◆ guard · held: 4% of 5h left') && t.endsWith(' · simulated'))).toBe(true)
  expect((await $.prompt.submit(typed('try it'))).drop).toMatch(/^g-line held this: 4% of the 5-hour window left/)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^guard: held, 4% 5h left till \d\d:\d\d \(sim\)$/ })).toBeDefined()
  await ui.unmount()
  // It ends by itself after 15 minutes.
  await w.clock.advance(16 * 60_000)
  expect(await $.prompt.submit(typed('after'))).toEqual({ text: 'after' })
  expect(w.toasts.some(t => t === '◆ guard · simulation over, real readings again')).toBe(true)
})

test('keep-warm keeps only the session typed in last on its account, and shows what its re-reads cost', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  hintBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    w.usage.cost += 0.04
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.prompt.submit(typed('go'))
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  expect(kept['touched:machine']).toEqual({ session: 'session-1', at: expect.any(Number) })
  // The person types in another session on the same account: this one isn't kept.
  kept['touched:machine'] = { session: 'session-2', at: 0 }
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  // Back here: the next idle stretch is kept, and line 2 and the pane say what it cost.
  await $.prompt.submit(typed('back'))
  await $.turn.start({ text: 'back', turnId: 't2' })
  await step($, 't2', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(49 * 60_000)
  expect(forks).toBe(1)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^kept warm 1\/\d · \$0\.04, compaction on hold$/ })).toBeDefined()
  await ui.unmount()
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 60 } })
  expect(await pane.find({ type: 'Text', text: /kept warm 1× \(\$0\.04\)/ })).toBeDefined()
  await pane.unmount()
})

test('keep-warm skips a session whose model changed since the last request', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  w.model = 'claude-sonnet-5-5'
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
})

// ------------------------------------------------------------ 0.8.0

test('the roster: line 2 counts the other sessions on this machine and which wait on you; a permission ask here is written at once', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  hintBelow(on)
  // The first check asks the person; once they say yes, the call's own check
  // (Claude Code 2.1.308 runs one inside tool.call) allows it.
  let asked = false
  on('tool.check', () => (asked ? { decision: 'allow' } : ((asked = true), { decision: 'ask' })) as never)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const line2 = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
    const found = await ui.find({ type: 'Text', text: /other/ })
    await ui.unmount()
    return found?.text
  }
  await start($)
  await w.clock.advance(15_000)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ state: 'idle' }))
  expect(await line2()).toBeUndefined()
  kept['s:other-1'] = { at: w.clock.now(), state: 'waiting', since: w.clock.now() - 60_000, model: 'Opus 5.5' }
  kept['s:other-2'] = { at: w.clock.now(), state: 'working', since: w.clock.now() }
  kept['s:long-gone'] = { at: w.clock.now() - 10 * 60_000, state: 'idle', since: 0 }
  await w.clock.advance(15_000)
  expect(await line2()).toBe('2 others · 1 waiting')
  // An ask on the main loop: this session waits on the person, written before the next beat.
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'tu1' } as never)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ state: 'waiting' }))
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build' } as never)
  expect(kept['s:session-1']).toEqual(expect.objectContaining({ state: 'working' }))
  // The pane lists them; the account shows only where an account_command is set.
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: 'Sessions on this machine' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^waiting on you 1m · Opus 5\.5$/ })).toBeDefined()
  await pane.unmount()
  // Turned off, line 2 says nothing of them.
  await $.command.run({ command: 'g-line', args: 'set roster off' } as never)
  expect(await line2()).toBeUndefined()
  // The session's own entry goes when it ends.
  await $.command.run({ command: 'g-line', args: 'set roster on' } as never)
  await w.clock.advance(15_000)
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 'session-1' } as never)
  expect(kept['s:session-1']).toBeUndefined()
})

test('a generic turn error never schedules a prompt; an explicit after-reset plan goes once, shown and cancellable', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { resume: true } }
  const seen = engineBelow(on)
  hintBelow(on)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const stopped = async (id: string) => {
    const previousLease = w.links?.[LEASE('resume_machine')]
    w.usage.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + 3600) }]
    await $.turn.start({ text: 'go', turnId: id })
    await $.turn.complete({ answer: '', durationMs: 4000, isAborted: false, turnId: id, reason: 'error' } as never)
    await w.clock.advance(10)
    expect(w.links?.[LEASE('resume_machine')]).toBe(previousLease)
    await $.command.run({ command: 'g-line', args: 'guard after-reset' } as never)
  }
  await start($)
  await stopped('t1')
  expect(w.notes.some(n => /^Usage limit: g-line sends "continue" at \d\d:\d\d, after the 5-hour reset\. \/g-line guard cancel stops it\.$/.test(n.text))).toBe(true)
  expect(w.links?.[LEASE('resume_machine')]).toMatch(/^session-1-[a-z0-9-]+@\d+$/)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^resumes \d\d:\d\d$/ })).toBeDefined()
  await ui.unmount()
  // Not before the reset; once after it, within the jitter.
  await w.clock.advance(55 * 60_000)
  expect(seen.prompts).toEqual([])
  await w.clock.advance(11 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
  expect(w.links?.[LEASE('resume_machine')]).toBeUndefined()
  await w.clock.advance(60 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
  // Cancelled, nothing goes.
  await stopped('t2')
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  expect(w.toasts[w.toasts.length - 1]).toBe('g-line won\'t send anything after the reset.')
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
  // Another session on the account holds the resume: this one only says so.
  ;(w.links ??= {})[LEASE('resume_machine')] = `session-9@${w.clock.now() + 2 * 3600_000}`
  await stopped('t3')
  expect(w.toasts[w.toasts.length - 1]).toMatch(/another session here goes on after the reset/)
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['continue'])
})

test('without guard.resume a limit stop is only said, with the reset on your clock; the pane shows each window\'s reset', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  const seen = engineBelow(on)
  await start($)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: ISO(NOW + 2 * 3600) }, { kind: 'seven_day', percentUsed: 40, resetsAt: ISO(NOW + 3 * 86_400) }]
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.turn.complete({ answer: '', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'error' } as never)
  await w.clock.advance(10)
  expect(w.toasts.some(t => /^◆ the 5-hour window reads full · resets ~\d\d:\d\d$/.test(t))).toBe(true)
  await w.clock.advance(3 * 3600_000)
  expect(seen.prompts).toEqual([])
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 30, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + 2 * 3600) }]
  await $.session.measure({ context: { tokens: 1, window: 1_000_000, percent: 1 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 140 } as never, viewport: { columns: 160, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /^5-hour 30% used, resets (?:\w{3} )?\d\d:\d\d \(in (1h 59m|2h)\) · .*by this session/ })).toBeDefined()
  await pane.unmount()
})

// 0.8.1: what a live session showed.

test('a subagent\'s own turn leaves the main turn\'s record alone: the receipt keeps the guard\'s note', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  engineBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  await start($)
  await measure($, w, 92)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  await spawn($)
  // Every hook hears the subagent's run start and end, with its agentId.
  await $.turn.start({ text: 'look', turnId: 'a1-t', agentId: 'a1' } as never)
  await $.turn.complete({ answer: 'found it', durationMs: 2000, isAborted: false, turnId: 'a1-t', agentId: 'a1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-sonnet-5-5' } } as never)
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-1' } as never)
  const line = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-1',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await line.find({ type: 'Text', text: 'guard: effort medium, 1 agent on a cheaper model' })).toBeDefined()
  await line.unmount()
})

test('0.29.1: a stop lets every finished background task\'s report through, in whatever order they come; a schedule\'s wake-up stays refused', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 96)
  await $.command.run({ command: 'g-line', args: 'guard once' } as never)
  expect(await $.prompt.submit(typed('start the agent'))).toEqual({ text: 'start the agent' })
  await $.turn.start({ text: 'start the agent', turnId: 't1' })
  await $.agent.spawn({ tool_use_id: 'tu', prompt: 'p', description: 'Look into it', subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-5', background: true, fork: false } as never)
  await $.turn.complete({ answer: 'started', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // A background shell finishes first. Until 0.29.1 the stop let one notice through per agent started,
  // whoever sent it: the shell's took the exception, and the agent's own report, paid for, was refused and lost.
  const shell = { text: '<task-notification>shell exited 0</task-notification>', wait: false, origin: { kind: 'task-notification' } } as never
  expect((await $.prompt.submit(shell)).drop).toBeUndefined()
  // The agent's report arrives while the session is idle: it goes on to Claude all the same.
  const report = { text: '<task-notification>done</task-notification>', wait: false, origin: { kind: 'task-notification' } } as never
  expect((await $.prompt.submit(report)).drop).toBeUndefined()
  // A schedule waking up starts new work, and is refused as before.
  expect((await $.prompt.submit({ text: 'check CI', wait: false, origin: { kind: 'scheduled-trigger' } } as never)).drop).toBeDefined()
  expect(seen.prompts).toEqual(['start the agent', '<task-notification>shell exited 0</task-notification>', '<task-notification>done</task-notification>'])
})

test('0.29.1: what the person types into a turn already running goes on into it, stop or no stop', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 50)
  await $.turn.start({ text: 'go', turnId: 't1' })
  // The window falls past the stop while the turn runs; the person steers it.
  await measure($, w, 96)
  expect(await $.prompt.submit({ text: 'not that file, the other one', wait: false, origin: { kind: 'composer' }, turnId: 't1' } as never))
    .toEqual(expect.objectContaining({ text: 'not that file, the other one' }))
  // A new prompt, with no turn to go into, is held as before.
  expect((await $.prompt.submit(typed('and now something new'))).drop).toBeDefined()
  expect(seen.prompts).toEqual(['not that file, the other one'])
})

test('a refusal while simulating says it was simulated', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  engineBelow(on)
  await start($)
  await measure($, w, 10)
  await $.command.run({ command: 'g-line', args: 'guard simulate 5h 96' } as never)
  const refused = await $.prompt.submit(typed('go on'))
  expect(refused.drop).toMatch(/^g-line held this: 4% of the 5-hour window left \(simulated\), at or under your 5% stop\./)
  // Every toast fits the toast's three lines: its way out is never cut off.
  expect(w.toasts.filter(t => t.includes('simulat')).every(t => t.length <= 110)).toBe(true)
})

test('an account switched while idle, with the next turn on the new account, is not called cold', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com (Max)'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  engineBelow(on)
  hintBelow(on)
  const line2 = async () => {
    const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '? for shortcuts' }, viewport: { columns: 200, rows: 40 } })
    const found = await ui.find({ type: 'Text', text: /^cache / })
    await ui.unmount()
    return found?.text
  }
  await start($)
  await measure($, w, 30)
  await w.clock.advance(60_000)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // Within two minutes of the turn the account is read again, confirming the account its cache was written under.
  await w.clock.advance(3 * 60_000)
  // The plan's note changes: still the same account.
  who = 'first@example.com (Max, 40% left)'
  await w.clock.advance(10 * 60_000)
  expect(await line2()).toMatch(/^cache warm/)
  // The account manager switches while idle; the next turn runs on the new account before g-line reads it.
  who = 'second@example.com (Max)'
  await $.turn.start({ text: 'go', turnId: 't2' })
  await step($, 't2', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(5 * 60_000)
  // The cache that turn wrote is the new account's, warm. Since 0.29 the account is read as the turn
  // starts, so the switch is known before the turn's first response: the old account's cache is said
  // to be gone once, as that turn begins, and the new one is never called cold.
  expect(await line2()).toMatch(/^cache warm/)
  expect(w.toasts.filter(t => t.startsWith('◆ account changed')).length).toBeLessThanOrEqual(1)
})

test('a planned "continue" is dropped by /clear, by the session ending, and by a prompt you type first', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { resume: true } }
  const seen = engineBelow(on)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }) as never)
  const stopped = async (id: string) => {
    w.usage.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: ISO(Math.floor(w.clock.now() / 1000) + 3600) }]
    await $.turn.start({ text: 'go', turnId: id })
    await $.turn.complete({ answer: '', durationMs: 4000, isAborted: false, turnId: id, reason: 'error' } as never)
    await w.clock.advance(10)
    await $.command.run({ command: 'g-line', args: 'guard after-reset' } as never)
  }
  await start($)
  await stopped('t1')
  expect(w.links?.[LEASE('resume_machine')]).toBeDefined()
  await $.session.end({ reason: 'clear', sessionId: 'session-1' } as never)
  expect(w.links?.[LEASE('resume_machine')]).toBeUndefined()
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual([])
  // You come back before the reset and type: your prompt goes, g-line's doesn't.
  await stopped('t2')
  w.usage.limits = []
  expect(await $.prompt.submit(typed('carry on with the tests'))).toEqual({ text: 'carry on with the tests' })
  expect(w.toasts[w.toasts.length - 1]).toBe('g-line won\'t send its prompt after the reset: you typed one.')
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['carry on with the tests'])
  // The guard paused when the time comes: nothing is sent, and it says why.
  await stopped('t3')
  await $.command.run({ command: 'g-line', args: 'guard pause 3h' } as never)
  await w.clock.advance(70 * 60_000)
  expect(seen.prompts).toEqual(['carry on with the tests'])
  expect(w.toasts.some(t => t === '◆ didn\'t send "continue" · the guard is paused')).toBe(true)
})

test('the agents rule leaves an agent type alone until it knows what that type runs on', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: GUARD }
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 92)
  await $.turn.start({ text: 'go', turnId: 't1' })
  // A plugin's agent whose definition picks its own model (it may be Haiku): never moved, so never moved up.
  await spawn($, 'reviewer-plugin:quick-check')
  // Claude Code's general-purpose agent runs on its parent's model, Opus here: moved down to Sonnet.
  await spawn($, 'general-purpose')
  expect(seen.models).toEqual([undefined, 'sonnet'])
})

test('0.12.0: a paced week holds a prompt ahead of pace, says so in plain words, and /g-line guard why lists the figures', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ pace: { reserve: 10, burst: 8 } }] } }
  const seen = engineBelow(on)
  await start($)
  // Two days into the week, 60% used: 8 + 82 x 2/7 = 31% is allowed by now.
  const resetsAt = Math.floor(w.clock.now() / 1000) + 5 * 86_400
  w.usage.limits = [{ kind: 'seven_day', percentUsed: 60, resetsAt: ISO(resetsAt) }]
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
    cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(15_000)
  expect(w.toasts.some(t => t === '◆ guard · over pace: 60% of the week used, 31% allowed · effort medium · agents on sonnet · new prompts held')).toBe(true)
  const refused = await $.prompt.submit(typed('go on'))
  expect(refused.drop).toMatch(/^g-line held this: ahead of pace: 60% of the week used, 31% allowed by now\./)
  await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  expect(w.toasts.some(t => t.startsWith('g-line guard: Held: new prompts stop. The hold lifts about '))).toBe(true)
  // back on pace once the week has used little: the prompt goes through
  w.usage.limits = [{ kind: 'seven_day', percentUsed: 20, resetsAt: ISO(resetsAt) }]
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
    cost: { usd: 1 }, changed: ['rateLimits'] })
  expect(await $.prompt.submit(typed('go on now'))).toEqual({ text: 'go on now' })
  expect(seen.prompts).toEqual(['go on now'])
})

test('0.12.0: a pass for one prompt belongs to the account it was given for: after a switch it lapses', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true }] } }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  const seen = engineBelow(on)
  await start($)
  await measure($, w, 96)
  await w.clock.advance(15_000)
  await $.command.run({ command: 'g-line', args: 'guard once' } as never)
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000)
  // The new account's own reading comes with its first response; the figure from before the switch says nothing about it (0.29).
  await step($, 't-second', 0, 'high')
  await measure($, w, 96)
  expect((await $.prompt.submit(typed('use the pass'))).drop).toBeDefined()
  expect(w.toasts.some(t => t.includes('your one-prompt pass lapsed: another account or window'))).toBe(true)
  // a held prompt sent again on the new account goes, but a pass given there is its own
  expect(await $.prompt.submit(typed('use the pass'))).toEqual({ text: 'use the pass' })
  expect(seen.prompts).toEqual(['use the pass'])
})

// ------------------------------------------------------------ 0.14.0

test('sessions on the same account share usage: an idle one reads what another just spent', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 12, stop: true }] } }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 84)
  await w.clock.advance(15_000)
  expect(await $.prompt.submit(typed('at 84'))).toEqual({ text: 'at 84' })
  const resets = Math.floor(w.clock.now() / 1000) + 2 * 3600
  // Another session on the same account, and one on another account, wrote theirs.
  store['g-line-limits:v2:team@example.com:peer'] = { subject: 'team@example.com', at: w.clock.now(), limits: [{ kind: 'five_hour', percentUsed: 88, resetsAt: resets, at: Math.floor(w.clock.now() / 1000), src: 'engine' }] }
  store['g-line-limits:v2:other@example.com:peer'] = { subject: 'other@example.com', at: w.clock.now(), limits: [{ kind: 'five_hour', percentUsed: 99, resetsAt: resets }] }
  await w.clock.advance(15_000)
  // The guard reads the shared 88%: 12% left, at its stop.
  expect((await $.prompt.submit(typed('at 88'))).drop).toMatch(/12% of the 5-hour window left/)
  // This session's own lower reading doesn't take it back.
  await measure($, w, 85)
  await w.clock.advance(15_000)
  expect((sharedRow(store, 'team@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(88)
  expect((sharedRow(store, 'other@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(99)
})

// ------------------------------------------------------------ 0.15.0

test('a usage_command reading from another machine reaches the guard; only a newer observation lowers it', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  const held = () => (sharedRow(store, 'team@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed
  w.config = { account_command: ['acct'], usage_command: ['usage'], guard: { rules: [{ left: 12, stop: true }] } }
  let printed = ''
  let calls = 0
  w.run = argv => {
    if (argv[0] === 'acct') return { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    if (argv[0] === 'usage') {
      calls += 1
      return { value: { exitCode: 0, stdout: printed, stderr: '' } }
    }
    return undefined
  }
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 50)
  const resetMs = w.clock.now() + 2 * 3600 * 1000
  const resets = new Date(resetMs).toISOString()
  const seen = (ms: number) => new Date(ms).toISOString()
  printed = `{"five_hour":{"used_percentage":90,"resets_at":"${resets}","observed_at":"${seen(w.clock.now() + 60_000)}"}}\n`
  await w.clock.advance(135_000)
  expect(calls).toBeGreaterThan(0)
  // Another machine spent it: 10% left, under the 12% stop.
  expect((await $.prompt.submit(typed('at 90'))).drop).toMatch(/10% of the 5-hour window left/)
  expect(held()).toBe(90)
  // A failure, junk, and a lower figure observed before the 90 change nothing.
  printed = 'oops'
  await w.clock.advance(135_000)
  expect(held()).toBe(90)
  const before = new Date(w.clock.now() - 3600 * 1000).toISOString()
  printed = `{"five_hour":{"used_percentage":20,"resets_at":"${resets}","observed_at":"${before}"}}\n`
  await w.clock.advance(135_000)
  expect(held()).toBe(90)
  // The engine's own figure with no response behind it yet doesn't take it back either.
  await measure($, w, 55, Math.round((resetMs - w.clock.now()) / 1000))
  await w.clock.advance(15_000)
  expect(held()).toBe(90)
  // A newer, lower observation does: the 90 was wrong, or the window was given back.
  printed = `{"five_hour":{"used_percentage":30,"resets_at":"${resets}","observed_at":"${seen(w.clock.now())}"}}\n`
  await w.clock.advance(135_000)
  expect(held()).toBe(30)
})

test('a usage_command does nothing without an account_command', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, {})
  w.config = { usage_command: ['usage'], guard: { rules: [{ left: 12, stop: true }] } }
  let calls = 0
  w.run = argv => {
    if (argv[0] === 'usage') calls += 1
    return undefined
  }
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 50)
  await w.clock.advance(135_000)
  expect(calls).toBe(0)
  expect(await $.prompt.submit(typed('hi'))).toEqual({ text: 'hi' })
})

// ------------------------------------------------- 0.23: keep warm first, then Claude Code, then g-line


/**
 * A 250k conversation left idle under `keepWarm` (none: no guard at all): the
 * world, its re-reads and the compactions that reached the engine (`trigger`s),
 * with `idleFor` steps of the clock run by the test.
 */
async function stages($: Engine, on: On, keepWarm: unknown, stored: Record<string, unknown> = {}) {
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

const holdWrites = (w: World) => w.writes.filter(x => x.path === HOLD)

test('0.23: keep warm first: while keep-warm holds the cache with re-reads left, Claude Code\'s idle compaction waits', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  // The hold file the PreCompact command reads: a second in the future.
  const held = holdWrites(w).at(-1)
  expect(/^\d+\n$/.test(held?.text ?? '') && Number(held?.text) > NOW + 49 * 60).toBe(true)
  expect(await line2Has($, /kept warm 1\/3/)).toBe(true)
  // The deferral is the PreCompact command's alone: the mod hooks no `session.compact` that a
  // plugin seated above could pass over (Claude Code would say the hook was skipped).
  await $.session.compact({ trigger: 'auto', messages: SUMMARY } as never)
  expect(run.triggers).toEqual(['auto'])
  expect(w.toasts.some(t => t.startsWith('◆ Claude Code\'s idle compaction deferred'))).toBe(false)
})

test('0.23: a deferral the PreCompact command made is said once', { timeoutMs: 30_000 }, async ($, on) => {
  const { w } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  w.files[`${HOLD}.deferred`] = `${NOW + 54 * 60}\n`
  await w.clock.advance(60_000)
  expect(w.toasts.filter(t => t === '◆ Claude Code\'s idle compaction deferred · keep-warm holds the cache (kept warm 1/3)').length).toBe(1)
  expect(w.files[`${HOLD}.deferred`]).toBeUndefined()
})

test('0.23: out of re-reads, it\'s handed to Claude Code, whose idle compaction it sees through the PostCompact note', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, kept, run } = await stages($, on, { max: 1 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  // Out of re-reads: nothing held, Claude Code's own compaction may still come.
  expect(await line2Has($, /handed to Claude Code/)).toBe(true)
  // Claude Code compacts at about 54 minutes; its PostCompact command leaves a note, and the context figure drops.
  await w.clock.advance(5 * 60_000)
  w.files[COMPACTED] = JSON.stringify({ at: NOW + 54 * 60, trigger: 'auto' })
  w.usage.tokens = 14_000
  await w.clock.advance(60_000)
  expect(await line2Has($, /^compacted by Claude Code, next turn caches 14k$/)).toBe(true)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
  expect(w.toasts).toContain('◆ context compacted by Claude Code while idle · 250k → 14k')
  // And g-line never compacts it after.
  await w.clock.advance(60 * 60_000)
  expect(run.triggers).toEqual([])
})

test('0.23: Claude Code\'s compaction is seen by its context figure alone, when no note comes', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(54 * 60_000)
  ;(w.usage as { tokens?: number }).tokens = undefined
  await w.clock.advance(60_000)
  expect(await line2Has($, /^compacted by Claude Code/)).toBe(true)
  expect(typeof kept['idle-compacts:machine']).toBe('number')
})

test('0.23: g-line compacts only as the fallback, after Claude Code\'s own point has passed with nothing compacted', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 1 })
  await w.clock.advance(57 * 60_000)
  expect(run.triggers).toEqual([])
  // Keep-warm compacts when a re-read would have been due, with the cache still warm.
  await w.clock.advance(40 * 60_000)
  expect(run.triggers.length).toBe(1)
  expect(await line2Has($, /^compacted by g-line, next turn caches 14k$/)).toBe(true)
  // Its PostCompact note is keep-warm's own compaction, not Claude Code's idle one.
  await w.clock.advance(60_000)
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(await line2Has($, /^compacted by g-line/)).toBe(true)
  expect(w.toasts.some(t => t.includes('by Claude Code while idle'))).toBe(false)
})

test('0.23: under Claude Code\'s size, keep-warm\'s fallback needs no wait for it', { timeoutMs: 30_000 }, async ($, on) => {
  // 120k: Claude Code's idle compaction doesn't touch it, so out of re-reads keep-warm compacts at its own time.
  expect((await outOfRereads($, on, { after: '45m', max: 1 })).length).toBe(1)
})

test('0.23: with compact: false nothing is ever deferred', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await stages($, on, { max: 3, compact: false })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toBe(1)
  expect(holdWrites(w)).toEqual([])
})

test('0.23: without a guard rule nothing is held, deferred, re-read or compacted', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await stages($, on, undefined)
  await w.clock.advance(50 * 60_000)
  expect(run.forks).toBe(0)
  expect(holdWrites(w)).toEqual([])
  await w.clock.advance(60 * 60_000)
  expect(run.triggers).toEqual([])
})

test('0.23: a turn lets go of the hold', { timeoutMs: 30_000 }, async ($, on) => {
  const { w } = await stages($, on, { max: 3 })
  await w.clock.advance(49 * 60_000)
  w.files[HOLD] = holdWrites(w).at(-1)?.text ?? ''
  await $.turn.start({ text: 'again', turnId: 't2' })
  expect(w.files[HOLD]).toBeUndefined()
})

test('0.23: line 2 shows the effort the turn runs at, not a setting changed under it between tool steps', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  engineBelow(on)
  await start($)
  await measure($, w, 27)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'xhigh')
  // Another session saved `/effort medium` mid-turn: Claude Code keeps xhigh through the tool steps.
  await step($, 't1', 1, 'medium')
  await step($, 't1', 2, 'medium')
  expect(await line2Has($, /xhigh/)).toBe(true)
  expect(await line2Has($, /medium/)).toBe(false)
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // The next turn's first request names the new level, and it stands from there.
  await $.turn.start({ text: 'again', turnId: 't2' })
  await step($, 't2', 0, 'medium')
  expect(await line2Has($, /medium/)).toBe(true)
})

// ------------------------------------------------- 0.23.1: one compaction path, the commands' notes

test('0.23.1: a compaction mid-turn reaches that turn\'s receipt, with the size it replaced', { timeoutMs: 30_000 }, async ($, on) => {
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(60_000)
  await $.turn.start({ text: 'more', turnId: 't2' })
  await step($, 't2', 0, 'high')
  // Claude Code compacts between two requests of the turn; its PostCompact command leaves the note.
  w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'auto' })
  w.usage.tokens = 14_000
  await step($, 't2', 1, 'high')
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(w.toasts).toContain('◆ context compacted · 250k → 14k')
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't2', reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice',
    origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: 'compacted 250k → 14k' })).toBeDefined()
  await ui.unmount()
  // Mid-turn is not idle: no sighting of Claude Code's idle compaction.
  expect(kept['idle-compacts:machine']).toBeUndefined()
})

test('0.23.1: a /compact the person typed is said as theirs, on line 2 and in a toast', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, kept } = await stages($, on, undefined)
  await w.clock.advance(5 * 60_000)
  await $.command.run({ command: 'compact', args: '' } as never).catch(() => undefined)
  w.files[COMPACTED] = JSON.stringify({ at: Math.floor(w.clock.now() / 1000), trigger: 'manual' })
  w.usage.tokens = 14_000
  await w.clock.advance(60_000)
  expect(w.toasts).toContain('◆ context compacted by /compact · 250k → 14k')
  expect(await line2Has($, /^compacted, next turn caches 14k$/)).toBe(true)
  expect(kept['idle-compacts:machine']).toBeUndefined()
})

test('0.23.1: a note older than the last request is no compaction of this conversation', { timeoutMs: 30_000 }, async ($, on) => {
  const { w } = await stages($, on, undefined)
  w.files[COMPACTED] = JSON.stringify({ at: NOW - 600, trigger: 'auto' })
  await w.clock.advance(60_000)
  expect(w.files[COMPACTED]).toBeUndefined()
  expect(w.toasts.some(t => t.startsWith('◆ context compacted'))).toBe(false)
  expect(await line2Has($, /compacted/)).toBe(false)
})

test('0.25.0: on a phone the figures take more rows, and Pulse\'s row, before one loses a part; times say whose clock they are on', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, undefined, { TERM_PROGRAM: 'ghostty' })
  // A zone this test's machine isn't in, so g-line says whose clock its times are on.
  w.config = { pulse: true, tz: 'Asia/Kathmandu', account_command: ['acct'] }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'me@example.com\n', stderr: '' } } : undefined)
  feedServer(on)
  engineBelow(on)
  await start($)
  await step($, 'observed', 0, 'high')
  const at = Math.floor(w.clock.now() / 1000)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 3, resetsAt: ISO(at + 8 * 3600 + 45 * 60 + 30) },
    { kind: 'seven_day', percentUsed: 30, resetsAt: ISO(at + 2 * 86400 + 9 * 3600 + 30) }]
  await $.session.measure({ context: { tokens: 600_000, window: 1_000_000, percent: 60 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  const hint = async (columns: number) => $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: HINT_PROPS as never, viewport: { columns, rows: 40 } })
  // 44 columns: line 2 over several rows, every figure whole, and no headline in their way.
  let ui = await hint(44)
  expect(await ui.find({ type: 'Text', text: /^5h 3% resets in 8h 45m \((\w{3} )?\d\d:\d\d UTC\+5:45\)$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^wk 30% resets in 2d 9h \(\w{3} \d\d:\d\d\)$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'me@example.com' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'ctx 60%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\b45m\b/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /(?<!8h )\b45m\b|\d+h\d+m|…/ })).toBeUndefined()
  expect(await ui.find({ type: 'Link' })).toBeUndefined()
  await ui.unmount()
  // A desktop's width: one row for the figures, and the headline is back.
  ui = await hint(200)
  expect(await ui.find({ type: 'Text', text: /^5h resets in 8h 45m \(/ })).toBeDefined()
  expect(await ui.find({ type: 'Link' })).toBeDefined()
  await ui.unmount()
})

// ---------------------------------------------------------------- notices

test('a notices_command: one toast per notice, a marker on line 2 while warn/urgent notices stand, none without a command', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { notices_command: ['my-alerts-tool'], notices_interval_minutes: 5, notices_repeat_hours: 6 }
  let printed = JSON.stringify({ notices: [
    { id: 'u', level: 'urgent', text: 'A thing broke', detail: 'Details here' },
    { id: 'i', level: 'info', text: 'Only FYI' },
  ] })
  let calls = 0
  w.run = argv => {
    if (argv[0] !== 'my-alerts-tool') return undefined
    calls += 1
    return { value: { exitCode: 0, stdout: printed, stderr: '' } }
  }
  hintBelow(on)
  await start($)
  await w.clock.advance(20_000)
  expect(w.toasts.filter(t => t.includes('A thing broke'))).toHaveLength(1)
  expect(w.toasts.some(t => t.includes('Only FYI'))).toBe(false)
  const first = calls
  expect(first).toBe(1)
  // Within the interval the command isn't run again; past it, the same id isn't toasted again.
  await w.clock.advance(4 * 60_000)
  expect(calls).toBe(1)
  await w.clock.advance(2 * 60_000)
  expect(calls).toBeGreaterThan(1)
  expect(w.toasts.filter(t => t.includes('A thing broke'))).toHaveLength(1)
  // Line 2 carries the marker.
  const hint = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await hint.find({ type: 'Text', text: /⚠ 1 (· \/g-line )?notices/ })).toBeDefined()
  await hint.unmount()
  // Urgent repeats after two hours.
  await w.clock.advance(2 * 3600_000)
  expect(w.toasts.filter(t => t.includes('A thing broke')).length).toBeGreaterThanOrEqual(2)
  // A failing command keeps the last good list for two intervals, then means no notices and no marker.
  w.run = argv => (argv[0] === 'my-alerts-tool' ? { value: { exitCode: 1, stdout: printed, stderr: '' } } : undefined)
  await w.clock.advance(6 * 60_000)
  const kept = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await kept.find({ type: 'Text', text: /notices|⚠ 1/ })).toBeDefined()
  await kept.unmount()
  await w.clock.advance(12 * 60_000)
  const quiet = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await quiet.find({ type: 'Text', text: /notices|⚠ 1/ }).catch(() => undefined)).toBeUndefined()
  await quiet.unmount()
})

test('without a notices_command g-line runs nothing and shows no marker', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, {})
  let calls = 0
  w.run = argv => {
    if (argv[0] === 'my-alerts-tool') calls += 1
    return undefined
  }
  hintBelow(on)
  await start($)
  await w.clock.advance(60_000)
  expect(calls).toBe(0)
  const hint = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }, viewport: { columns: 44, rows: 40 } })
  expect(await hint.find({ type: 'Text', text: /notices/ }).catch(() => undefined)).toBeUndefined()
  await hint.unmount()
})

// ------------------------------------------------------------------ 0.29

test('0.29: an account switch takes the old account\'s windows off the line, out of the guard and out of the shared readings', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 25, stop: true }] } }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  const seen = engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  // On the first account: 30% used, resetting in four hours, read with a response.
  await step($, 't1', 0, 'high')
  await measure($, w, 30, 4 * 3600)
  await w.clock.advance(30_000)
  expect((sharedRow(store, 'first@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(30)
  // The account manager switches accounts while the session sits idle; another session on the
  // second account has shared its window: 81% used, resetting in an hour.
  const at = Math.floor(w.clock.now() / 1000)
  store['g-line-limits:v2:second@example.com:peer'] = { subject: 'second@example.com', at: at * 1000, limits: [{ kind: 'five_hour', percentUsed: 81, resetsAt: at + 3600, at }] }
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000 + 30_000)
  // The second account's entry still says 81%: the first account's later-resetting 30% was not written over it.
  const second = (sharedRow(store, 'second@example.com') as { limits: { percentUsed: number; resetsAt: number }[] }).limits
  expect(second.map(l => l.percentUsed)).toEqual([81])
  // Line 1 reads the second account's window, and the stop rule (25% left) holds the prompt on it.
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  expect(tails[tails.length - 1]).toMatch(/5h 81%/)
  expect(tails[tails.length - 1]).not.toMatch(/5h 30%/)
  expect((await $.prompt.submit(typed('go'))).drop).toMatch(/19% of (its|the) 5-hour window left/)
  expect(seen.prompts).toEqual([])
  // The engine's own figure is still the first account's (its last response was on it): it stays out
  // until a response arrives on the second account.
  await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.advance(15_000)
  expect((sharedRow(store, 'second@example.com') as { limits: { percentUsed: number }[] }).limits.map(l => l.percentUsed)).toEqual([81])
})

test('0.31: g-line never reads the conversation: a long idle stretch, with or without hooks.json\'s notes, asks for no messages', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  let reads = 0
  on('session.messages', () => {
    reads += 1
    return { value: [] } as never
  })
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(70 * 60_000)
  expect(reads).toBe(0)
})

test('0.29: the machine\'s zone is the system\'s, not the process\'s: a set tz that isn\'t the wall clock says whose clock it is', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  // The person's home zone in config; the laptop's own clock, as the system has it, is somewhere else.
  w.config = { tz: 'Asia/Kathmandu' }
  w.run = argv => (argv[0] === 'readlink' ? { value: { exitCode: 0, stdout: '/var/db/timezone/zoneinfo/Europe/Lisbon\n', stderr: '' } } : undefined)
  hintBelow(on)
  await start($)
  const at = Math.floor(w.clock.now() / 1000)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 34, resetsAt: ISO(at + 19 * 60 + 30) }]
  await $.session.measure({ context: { tokens: 600_000, window: 1_000_000, percent: 60 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: /^5h resets in 19m \((\w{3} )?\d\d:\d\d UTC\+5:45\)$/ })).toBeDefined()
  await ui.unmount()
})

test('0.29: with no tz set, times follow the zone the system keeps its clock in, whatever TZ the session was launched with', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.run = argv => (argv[0] === 'readlink' ? { value: { exitCode: 0, stdout: '/usr/share/zoneinfo/Asia/Kathmandu\n', stderr: '' } } : undefined)
  hintBelow(on)
  await start($)
  const at = Math.floor(w.clock.now() / 1000)
  const resets = at + 19 * 60 + 30
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 34, resetsAt: ISO(resets) }]
  await $.session.measure({ context: { tokens: 600_000, window: 1_000_000, percent: 60 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await w.clock.settle()
  const wall = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(resets * 1000))
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  // The wall clock's time, with nothing after it: it is this machine's own.
  expect(await ui.find({ type: 'Text', text: new RegExp(`^5h resets in 19m \\((\\w{3} )?${wall}\\)$`) })).toBeDefined()
  await ui.unmount()
})

// ----------------------------------------------- 0.29: the shell holds up

/** Where the person's own config.json lives in these worlds. */
const CONFIG = '/home/someone/.config/g-line/config.json'

/**
 * Claude Code beneath the mod, as `world` builds it, except that the session's
 * id is `ids.now` (a `/clear` or `/resume` moves the process to another) and
 * `session.end` is answered.
 */
function movingWorld(on: On, ids: { now: string }, kept: Record<string, unknown> = {}): World {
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
const nearlyFull = (on: On) => on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
  return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
    usage: { input_tokens: 4, output_tokens: 296, cache_read_input_tokens: 700_000, cache_creation_input_tokens: 11_700, model: 'claude-opus-5-5' } }
} as never)

/** The `/g-line` pane's rows, as text. */
async function paneText($: Engine): Promise<string[]> {
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160, scroll: { bodyRows: 80 } } as never, viewport: { columns: 160, rows: 80 } })
  const rows = (await pane.findAll({ type: 'Text' })).map(node => String((node as { text?: unknown }).text ?? ''))
  await pane.unmount()
  return rows
}

/** The guard's answer to a typed prompt at `percentUsed` of the 5-hour window. */
async function heldAt($: Engine, w: World, percentUsed: number, text = 'go on') {
  await measure($, w, percentUsed)
  return (await $.prompt.submit(typed(text))).drop
}

test('0.29: a config.json that stops reading mid-session keeps its last good guard rules in force, and says so', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  await start($)
  expect(await heldAt($, w, 95)).toMatch(/5% of the 5-hour window left/)
  // A save with a trailing comma.
  w.files[CONFIG] = '{ "guard": { "rules": [ { "left": 10, "stop": true } ] }, }'
  mtime = 2
  await w.clock.advance(15_000)
  expect(w.toasts.filter(t => /^g-line: config\.json isn't valid JSON \(.+\)\. Its last good settings stay in force until it is fixed\.$/.test(t))).toHaveLength(1)
  // The stop still refuses: the guard didn't go quiet over a comma.
  expect(await heldAt($, w, 96, 'another')).toMatch(/4% of the 5-hour window left/)
  // Said once, not on every beat while it stays broken.
  await w.clock.advance(60_000)
  expect(w.toasts.filter(t => t.includes('isn\'t valid JSON'))).toHaveLength(1)
  expect((await paneText($)).some(row => /^config\.json isn't valid JSON .*: its last good settings stay in force$/.test(row))).toBe(true)
  await $.command.run({ command: 'g-line', args: 'guard' } as never)
  expect(w.toasts.at(-1)).toMatch(/config\.json isn't valid JSON .*: its last good settings stand\./)
  // Fixed: said, and the pane row goes.
  delete w.files[CONFIG]
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  mtime = 3
  await w.clock.advance(15_000)
  expect(w.toasts).toContain('g-line: your config reads again; its settings are in force.')
  expect((await paneText($)).some(row => row.includes('isn\'t valid JSON'))).toBe(false)
})

test('0.29: a config.json broken from the first read says its settings, guard rules included, are not in force', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.files[CONFIG] = '{ "guard": { "rules": [ { "left": 10, "stop": true } ] }, }'
  await start($)
  expect(w.toasts.filter(t => /^g-line: config\.json isn't valid JSON \(.+\)\. Its settings are NOT in force, guard rules included, until it is fixed\.$/.test(t))).toHaveLength(1)
  // Nothing to fall back on: the prompt goes, and the person was told why.
  expect(await heldAt($, w, 97)).toBeUndefined()
  expect((await paneText($)).some(row => /^config\.json isn't valid JSON .*: its settings are not in force, guard rules included$/.test(row))).toBe(true)
  // Fixed: the rules act from the next beat, and that is said.
  delete w.files[CONFIG]
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  mtime = 2
  await w.clock.advance(15_000)
  expect(w.toasts).toContain('g-line: your config reads again; its settings are in force.')
  expect(await heldAt($, w, 97, 'again')).toMatch(/3% of the 5-hour window left/)
})

test('0.29: a config.json that is JSON but not an object is said, not taken for an empty file', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  w.files[CONFIG] = '[ { "guard": { "rules": [ { "left": 10, "stop": true } ] } } ]'
  await start($)
  expect(w.toasts.some(t => t.startsWith('g-line: config.json isn\'t valid JSON (not a JSON object).'))).toBe(true)
})

test('0.29: a guard rule an edit makes unreadable mid-session is said as it happens', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  let mtime = 1
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: mtime, isLink: false } }) as never)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  await start($)
  const before = w.toasts.length
  w.config = { guard: { rules: [{ left: 'ten', stop: true }] } }
  mtime = 2
  await w.clock.advance(15_000)
  expect(w.toasts.slice(before).filter(t => t.startsWith('g-line guard left out what it couldn\'t read:'))).toHaveLength(1)
  await w.clock.advance(60_000)
  expect(w.toasts.slice(before).filter(t => t.startsWith('g-line guard left out'))).toHaveLength(1)
})

test('0.29: after /clear line 2 drops the old conversation\'s compaction forecast', { timeoutMs: 30_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  nearlyFull(on)
  hintBelow(on)
  await start($)
  w.usage.tokens = 700_000
  for (let i = 1; i <= 4; i++) await turn($, w, i, { grow: 40_000 })
  await w.clock.advance(1000)
  expect(await line2Has($, /^compacts in ~\d+ turns$/)).toBe(true)
  await $.session.end({ reason: 'clear', sessionId: 'session-1', resume: {} } as never)
  ids.now = 'session-2'
  w.usage.tokens = 20_000
  w.usage.percent = 2
  await w.clock.advance(1000)
  expect(await line2Has($, /compact/)).toBe(false)
  // The new conversation's files go under its own id.
  await w.clock.advance(15_000)
  expect(w.writes.at(-1)?.path).toBe('/home/someone/.cache/glanceline/live/session-2')
})

test('0.29: after /resume in the same process, g-line reads and writes the resumed conversation\'s files, not the old one\'s', { timeoutMs: 30_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  w.config = { export_state: true }
  hintBelow(on)
  await start($)
  await w.clock.advance(15_000)
  await $.session.end({ reason: 'resume', sessionId: 'session-1', resume: {} } as never)
  ids.now = 'session-2'
  // hooks.json's SessionStart command left the resumed conversation's figures under its id.
  w.files['/home/someone/.cache/g-line/resume/session-2.json'] = JSON.stringify({ at: NOW + 15, since: 600, context: 180_000, expired: false })
  const n = w.writes.length
  await w.clock.advance(30_000)
  const paths = new Set(w.writes.slice(n).map(x => x.path))
  expect(paths.has('/home/someone/.cache/glanceline/live/session-2')).toBe(true)
  expect(paths.has('/home/someone/.cache/g-line/state/session-2.json')).toBe(true)
  expect([...paths].some(p => p.includes('session-1'))).toBe(false)
  expect(w.files['/home/someone/.cache/g-line/resume/session-2.json']).toBeUndefined()
  expect(await line2Has($, /^cache warm/)).toBe(true)
  // A compaction of the resumed conversation is noted under its id, and read.
  w.files['/home/someone/.cache/g-line/compacted/session-2.json'] = JSON.stringify({ at: NOW + 60, trigger: 'manual' })
  await w.clock.advance(15_000)
  expect(w.files['/home/someone/.cache/g-line/compacted/session-2.json']).toBeUndefined()
})

test('0.29: another conversation under the process that no event announced is found by its id on the next beat', { timeoutMs: 30_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  nearlyFull(on)
  hintBelow(on)
  await start($)
  w.usage.tokens = 700_000
  for (let i = 1; i <= 4; i++) await turn($, w, i, { grow: 40_000 })
  await w.clock.advance(1000)
  expect(await line2Has($, /^compacts in ~\d+ turns$/)).toBe(true)
  ids.now = 'session-3'
  w.usage.tokens = 20_000
  await w.clock.advance(15_000)
  expect(await line2Has($, /compact/)).toBe(false)
  await w.clock.advance(15_000)
  expect(w.writes.at(-1)?.path).toBe('/home/someone/.cache/glanceline/live/session-3')
})

test('0.29: after /model the cache reads cold, with what the next turn rebuilds; switching back reads warm again', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  expect(await line2Has($, /^cache warm/)).toBe(true)
  w.model = 'claude-sonnet-5-5'
  await w.clock.advance(15_000)
  expect(await line2Has($, /^Sonnet/)).toBe(true)
  expect(await line2Has($, /^cache cold \(model changed\), next turn rebuilds 100k$/)).toBe(true)
  expect(await line2Has($, /^cache warm/)).toBe(false)
  w.model = undefined
  await w.clock.advance(15_000)
  expect(await line2Has($, /^cache warm/)).toBe(true)
})

test('0.29: with a rule naming an account, the account is read once every two minutes, never twice in a beat', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true, accounts: ['team@example.com'] }] } }
  const at: number[] = []
  w.run = argv => {
    if (argv[0] !== 'acct') return undefined
    at.push(Math.round(w.clock.now() / 1000 - NOW))
    return { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
  }
  engineBelow(on)
  await start($)
  const first = at.length
  await w.clock.advance(20 * 60_000)
  const runs = at.slice(first)
  expect(runs).toHaveLength(10)
  expect(new Set(runs).size).toBe(runs.length)
})

test('0.29: idle sessions on one account don\'t rewrite the shared usage readings every beat', { timeoutMs: 30_000 }, async ($, on) => {
  const raw: Record<string, unknown> = {}
  let writes = 0
  const kept = new Proxy(raw, {
    set(target, key, value) {
      if (String(key).startsWith('g-line-limits:v2:team@example.com:')) writes += 1
      return Reflect.set(target, key, value)
    },
  })
  const w = world(on, {}, kept)
  w.config = { account_command: ['acct'] }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  await start($)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await measure($, w, 40)
  await w.clock.advance(15_000)
  writes = 0
  await w.clock.advance(20 * 15_000)
  expect(writes).toBeLessThanOrEqual(1)
  expect((sharedRow(raw, 'team@example.com') as { limits: { percentUsed: number }[] }).limits[0]?.percentUsed).toBe(40)
})

test('0.29: an account_command that keeps failing is said once, listed in the pane, and the row goes when it answers again', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'] }
  let failing = true
  w.run = argv => (argv[0] === 'acct'
    ? { value: failing ? { exitCode: 127, stdout: '', stderr: 'acct: not found' } : { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : undefined)
  engineBelow(on)
  hintBelow(on)
  await start($)
  await w.clock.advance(5 * 60_000)
  const said = w.toasts.filter(t => t.startsWith('g-line: account_command failed 3 times (exit 127)'))
  expect(said).toHaveLength(1)
  expect((await paneText($)).some(row => /^not working: account_command · exit 127 · \d+ times running/.test(row))).toBe(true)
  failing = false
  await w.clock.advance(2 * 60_000)
  expect((await paneText($)).some(row => row.startsWith('not working: account_command'))).toBe(false)
  expect(w.toasts.filter(t => t.startsWith('g-line: account_command failed'))).toHaveLength(1)
})

test('0.29: a usage_command that keeps failing is said once and listed in the pane', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], usage_command: ['use'] }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'use' ? { value: { exitCode: 2, stdout: '', stderr: 'offline' } } : undefined)
  engineBelow(on)
  await start($)
  await w.clock.advance(8 * 60_000)
  expect(w.toasts.filter(t => t.startsWith('g-line: usage_command failed 3 times (exit 2)'))).toHaveLength(1)
  expect((await paneText($)).some(row => row.startsWith('not working: usage_command · exit 2'))).toBe(true)
})

test('0.29: a store read that throws for one key leaves line 2, the other sessions and keep-warm going', { timeoutMs: 30_000 }, async ($, on) => {
  const raw: Record<string, unknown> = { 's:broken': { at: NOW * 1000, state: 'idle', since: NOW * 1000 } }
  const kept = new Proxy(raw, {
    get(target, key) {
      if (key === 's:broken') throw new Error('store busy')
      return Reflect.get(target, key)
    },
  })
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  hintBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } } as never
  })
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(15_000)
  expect(raw['s:session-1']).toBeDefined()
  expect(await line2Has($, /^Opus 5\.5/)).toBe(true)
  await w.clock.advance(49 * 60_000)
  expect(forks).toBe(1)
  // Another session on this machine waits on its person: one entry that can't be read hides only itself.
  raw['s:other'] = { at: w.clock.now(), state: 'waiting', since: w.clock.now() }
  await w.clock.advance(15_000)
  expect(await line2Has($, /waiting/)).toBe(true)
})

test('0.29: a window reset is said once when session.measure and the beat both look in the same moment', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  await start($)
  // 92% of the 5-hour window, resetting in 20 seconds.
  await measure($, w, 92, 20)
  await w.clock.advance(15_000)
  w.usage.limits = [{ kind: 'five_hour', percentUsed: 1, resetsAt: ISO(NOW + 5 * 3600) }]
  const look = () => $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits, cost: { usd: 1 }, changed: ['rateLimits'] })
  await Promise.all([w.clock.advance(15_000), look(), look(), look(), look(), look()])
  await w.clock.advance(30_000)
  expect(w.notes.filter(n => n.title === 'Usage window reset')).toHaveLength(1)
})

/** A conversation of `read` cached tokens left idle under keep-warm, with what the engine was asked. */
async function idleUnder($: Engine, on: On, guard: unknown, opts: { read?: number; tokens?: number; percent?: number; resetsIn?: number; effort?: string; stored?: Record<string, unknown>; fork?: () => unknown } = {}) {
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

test('0.30.1: a re-read past its two-minute deadline still runs and is paid for: nothing goes beside it until it settles', { timeoutMs: 30_000 }, async ($, on) => {
  let calls = 0
  let answer: ((v: unknown) => void) | undefined
  const { w, run } = await idleUnder($, on, { keep_warm: { after: '45m', max: 2, min_context: '50k' } }, {
    fork: () => (++calls === 1 ? new Promise(resolve => { answer = resolve }) : undefined),
  })
  for (let i = 0; i < 300 && run.forks.length === 0; i++) await w.clock.advance(15_000)
  expect(run.forks).toHaveLength(1)
  // Past the deadline and well beyond: until 0.30.1 a second re-read went out here, beside the first.
  await w.clock.advance(5 * 60_000)
  expect(run.forks).toHaveLength(1)
  // It answers late; its lease is given back, and a later re-read may go.
  answer?.(READ_BACK)
  await w.clock.advance(15_000)
  expect(w.links?.[LEASE('warm_machine')]).toBeUndefined()
})

test('0.29: the re-read asks for haste in words, and names an effort only when the guard ran the turn lower', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { keep_warm: { after: '45m', max: 2, min_context: '50k' } })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.forks[0]?.prompt).toMatch(/without thinking it over/)
  expect('effort' in (run.forks[0] ?? {})).toBe(false)
})

test('0.29: under a guard effort rule the re-read is sent at the effort the turn ran at, so it reads the cache that turn wrote', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { rules: [{ left: 70, effort: 'high' }], keep_warm: { after: '45m', max: 2, min_context: '50k' } }, { effort: 'xhigh', percent: 40 })
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.forks[0]?.effort).toBe('high')
})

test('0.29: close to its compaction point a conversation gets no re-read and no hold, and g-line compacts it while warm', { timeoutMs: 30_000 }, async ($, on) => {
  // Claude Code was seen letting a big idle conversation lapse uncompacted here: its idle compaction isn't counted on.
  const { w, run } = await idleUnder($, on, { keep_warm: true }, { read: 865_000, tokens: 875_000, stored: { 'idle-compacts:machine': 0 } })
  await w.clock.advance(50 * 60_000)
  expect(run.forks).toHaveLength(0)
  expect(holdWrites(w)).toHaveLength(0)
  expect(run.triggers).toHaveLength(1)
  expect(w.toasts.some(t => t.startsWith('◆ idle conversation compacted before its cache lapsed') && t.endsWith('close to compacting anyway'))).toBe(true)
})

test('0.29: while the guard is paused, keep-warm re-reads a conversation on an account the rules hold', { timeoutMs: 30_000 }, async ($, on) => {
  const { w, run } = await idleUnder($, on, { rules: [{ left: 50, stop: true }], keep_warm: { after: '45m', max: 2, min_context: '50k' } }, { percent: 60, resetsIn: 4.75 * 3600 })
  await $.command.run({ command: 'g-line', args: 'guard pause 3h' } as never)
  await w.clock.advance(49 * 60_000)
  expect(run.forks).toHaveLength(1)
  expect(run.triggers).toHaveLength(0)
})

/** One main-loop request whose usage reports its cache write by lifetime. */
async function stepWith($: Engine, turnId: string, index: number) {
  const stream = $.turn.step({ turnId, index, model: 'claude-opus-5-5', effort: 'high', messageCount: 2 } as never)
  for await (const _ of stream) { /* drain */ }
  await stream.result
}

test('0.29: the cache counts down from the lifetime the response reported for its write, and keeps it while later responses report none', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  hintBelow(on)
  const split = { value: { ephemeral_5m_input_tokens: 4000, ephemeral_1h_input_tokens: 0 } as Record<string, number> | undefined }
  on('turn.step', async function* ($: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { input_tokens: 4, output_tokens: 300, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 4000, model: 'claude-opus-5-5', ...(split.value ?? {}) } }
  } as never)
  await start($)
  // A subscription within its limits: Claude Code's own rule would say an hour.
  await measure($, w, 40)
  await stepWith($, 't1', 0)
  expect(await line2Has($, /^cache warm ~[45]m/)).toBe(true)
  split.value = { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 4000 }
  await stepWith($, 't2', 0)
  expect(await line2Has($, /^cache warm ~(59m|1h)/)).toBe(true)
  split.value = undefined
  await w.clock.advance(10 * 60_000)
  await stepWith($, 't3', 0)
  expect(await line2Has($, /^cache warm ~(59m|1h)/)).toBe(true)
})

test('0.29: a pause that runs out while a rule is in force says so once; ending it by hand isn\'t said twice', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  hintBelow(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }] } }
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  // Line 2 is drawn on every beat, as in a terminal.
  const minutes = async (n: number) => {
    for (let i = 0; i < n * 4; i++) {
      await w.clock.advance(15_000)
      await line2Has($, /./)
    }
  }
  await $.command.run({ command: 'g-line', args: 'guard pause 10m' } as never)
  await minutes(12)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · pause over'))).toHaveLength(1)
  await $.command.run({ command: 'g-line', args: 'guard pause 10m' } as never)
  await minutes(1)
  await $.command.run({ command: 'g-line', args: 'guard resume' } as never)
  await minutes(12)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · pause over'))).toHaveLength(1)
})

test('0.29: an account in none of the groups, under a rule for "other", is said once on this machine', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { account_command: ['acct'], guard: { groups: { team: ['team@'] }, rules: [{ groups: ['other'], left: 10, stop: true }] } }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'solo@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  await start($)
  await w.clock.advance(25 * 60_000)
  expect(w.toasts.filter(t => t.startsWith('◆ guard · solo@example.com is in none of your groups'))).toHaveLength(1)
  expect(kept['ungrouped:solo@example.com']).toBeDefined()
})

test('0.29: during a turn on a newly switched account, the new account\'s readings are not shared as the old account\'s', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  engineBelow(on)
  await start($)
  await step($, 't0', 0, 'high')
  await measure($, w, 30, 4 * 3600)
  await w.clock.advance(30_000)
  expect((sharedRow(store, 'first@example.com') as { limits: { percentUsed: number }[] }).limits.map(l => l.percentUsed)).toEqual([30])
  // Switched while idle; the person's next turn runs on the second account for a few minutes.
  who = 'second@example.com'
  await w.clock.advance(5 * 60_000)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await measure($, w, 81, 3600)
  await w.clock.advance(60_000)
  // The first account's shared entry must not carry the second account's 81%: sessions still on the first would take it up.
  const first = (sharedRow(store, 'first@example.com') as { limits: { percentUsed: number }[] } | undefined)?.limits ?? []
  expect(first.map(l => l.percentUsed)).not.toContain(81)
})

test('0.29: an idle compaction no note reports is still found, by the engine\'s own count of the context', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  engineBelow(on)
  await start($)
  await measure($, w, 40)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  // Claude Code compacts the idle conversation at about 54 minutes; its context figure doesn't move.
  await w.clock.advance(54 * 60_000)
  w.usage.counted = 9_000
  await w.clock.advance(3 * 60_000)
  expect(w.toasts.some(t => t.startsWith('◆ context compacted by Claude Code while idle'))).toBe(true)
})

test('0.29: a prompt held for later is not sent into another conversation that took over the process unannounced', { timeoutMs: 30_000 }, async ($, on) => {
  const ids = { now: 'session-1' }
  const w = movingWorld(on, ids)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const sent: string[] = []
  on('prompt.submit', ($, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: '' } }) as never)
  hintBelow(on)
  await start($)
  await measure($, w, 95)
  expect((await $.prompt.submit(typed('the old conversation\'s next step'))).drop).toBeDefined()
  sent.length = 0
  // Another conversation takes the process over with no session.end; then the window resets.
  ids.now = 'session-2'
  await w.clock.advance(15_000)
  await measure($, w, 1, 5 * 3600)
  await w.clock.advance(30_000)
  expect(sent).toEqual([])
})

// ----------------------------------------------- 0.30: what g-line does for you, once and accounted

/** The prompt box beneath the mod: what `$.prompt.read` finds and `$.prompt.fill` leaves. */
function boxBelow(on: On) {
  const box = { text: '' }
  on('prompt.read', () => ({ value: { text: box.text } }) as never)
  on('prompt.fill', ($, e) => {
    box.text = (e as unknown as { text: string }).text
    return { isFilled: true } as never
  })
  return box
}

/** One finished main-loop turn, so the conversation has a cache to keep. */
async function oneTurn($: Engine, id: string) {
  await $.turn.start({ text: 'go', turnId: id })
  await step($, id, 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: id, reason: 'answer',
    usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
}

const READ_BACK = { value: { isAnswered: true, text: 'ok', usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 } } }

test('0.30: a held prompt goes as the person\'s own words once the guard lets go, and their own copy stays theirs', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: { text: string; origin: unknown }[] = []
  on('prompt.submit', ($, e) => {
    subs.push({ text: e.text, origin: e.origin })
    return { text: e.text }
  })
  const box = boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  box.text = 'finish the report'
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(subs.map(x => x.text)).toEqual(['finish the report'])
  expect(subs[0]?.origin).toMatchObject({ kind: 'plugin', asUser: true })
  // The person's copy is theirs to clear: emptying the box could take an edit made a moment before.
  expect(box.text).toBe('finish the report')
  expect(w.toasts).toContain('◆ sent the prompt g-line was holding · your copy is still in the prompt box')
})

test('0.30: a held prompt Claude Code won\'t take is never lost: it goes back into an empty prompt box, said', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  let tries = 0
  on('prompt.submit', ($, e) => {
    if (e.origin?.kind !== 'plugin') return { text: e.text }
    tries += 1
    return { drop: 'the session is busy' }
  })
  const box = boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(tries).toBe(1)
  expect(box.text).toBe('finish the report')
  expect(w.toasts).toContain('◆ didn\'t send the held prompt · the session is busy · it\'s in your prompt box')
  await w.clock.advance(60_000)
  expect(tries).toBe(1)
})

test('0.30: a prompt with an image isn\'t queued, since a plugin can only send text; it says so', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  const r = await $.prompt.submit({ text: 'what is wrong in this screenshot', wait: false, origin: { kind: 'composer' },
    attachments: [{ type: 'image', mediaType: 'image/png' }] } as never)
  expect(r.drop).toBeDefined()
  expect(w.toasts).toContain('◆ not held for later · g-line can send text only, not an attachment or @file; send it when the hold lifts')
  // An @file mention isn't expanded for a plugin's prompt either; an email address is just text.
  await w.clock.advance(5000)
  expect((await $.prompt.submit(typed('review @src/report.ts please'))).drop).toBeDefined()
  expect(w.toasts.filter(t => t.startsWith('◆ not held for later')).length).toBe(2)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
})

test('0.30.1: a new prompt that can\'t be queued disarms the held one, which goes to the clipboard rather than being sent behind your back', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  const box = boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  box.text = 'what is wrong here'
  await w.clock.advance(5000)
  expect((await $.prompt.submit({ text: 'what is wrong here', wait: false, origin: { kind: 'composer' },
    attachments: [{ type: 'image', mediaType: 'image/png' }] } as never)).drop).toBeDefined()
  expect(w.copied).toContain('finish the report')
  expect(w.toasts).toContain('◆ didn\'t send the held prompt · you sent another · copied to your clipboard')
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
})

test('0.30.1: the held prompt is kept, exactly as typed, until a prompt you type is taken; one refused below leaves it queued', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  let refuseYours = true
  on('prompt.submit', ($, e) => {
    if (e.origin?.kind !== 'plugin' && refuseYours) return { drop: 'another plugin refused it' }
    subs.push(e.text)
    return { text: e.text }
  })
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('  indented line\n'))).drop).toBeDefined()
  // Paused, so yours would go; a hook below refuses it. The held one stays queued.
  await $.command.run({ command: 'g-line', args: 'guard pause 1m' } as never)
  expect((await $.prompt.submit(typed('something else'))).drop).toBe('another plugin refused it')
  refuseYours = false
  await w.clock.advance(15_000)
  expect(subs).toEqual(['  indented line\n'])
})

test('0.30: an email address is text: a prompt naming one is queued as usual', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('write to me@example.com'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual(['write to me@example.com'])
})

test('0.30: an expired lease is taken over only through its break lock: a fresh one waits, a stale one is cleared and the next beat takes it', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  const links = (w.links ??= {})
  // A session that died holding the lease, and another taking it over right now.
  links[LEASE('warm_machine')] = `session-8@${w.clock.now() - 1000}`
  links[`${LEASE('warm_machine')}.break`] = `session-9@${w.clock.now() + 60 * 60_000}`
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  // That takeover died too: its break lock runs out, is cleared, and the lease is taken on a later beat.
  links[`${LEASE('warm_machine')}.break`] = `session-9@${w.clock.now() - 1}`
  await w.clock.advance(60_000)
  expect(forks).toBe(1)
  expect(links[`${LEASE('warm_machine')}.break`]).toBeUndefined()
  expect(links[LEASE('warm_machine')]).toBeUndefined()
})

test('0.30: a lock file that something unreadable stands in for is said as such, not as another session re-reading', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  // A plain file where the lock should be: readlink fails, yet something is there.
  w.files[LEASE('warm_machine')] = 'not a link'
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  expect(w.toasts.concat(w.notes.map(n => n.text)).join('\n')).not.toMatch(/another session on this account is re-reading/)
})

test('0.30: when the stop a prompt was held by lifts while another still holds, the prompt waits on and goes when the guard lets go', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }, { left: 10, window: 'week', stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  await start($)
  const limits = async (five: number, week: number) => {
    const at = Math.floor(w.clock.now() / 1000)
    w.usage.limits = [{ kind: 'five_hour', percentUsed: five, resetsAt: ISO(at + 2 * 3600) },
      { kind: 'seven_day', percentUsed: week, resetsAt: ISO(at + 3 * 86_400) }]
    await $.session.measure({ context: { tokens: 100_000, window: 1_000_000, percent: 10 }, rateLimits: w.usage.limits,
      cost: { usd: 1 }, changed: ['rateLimits'] })
  }
  await limits(95, 50)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  // The 5-hour stop lifts; the week's holds now.
  await limits(95, 95)
  await w.clock.advance(15_000)
  await limits(3, 95)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
  expect(w.toasts.some(t => /dropped|didn't send/.test(t))).toBe(false)
  await limits(3, 20)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual(['finish the report'])
})

test('0.30: one re-read per account at a time, by a lock file: another session\'s lease waits it out, an expired one is taken and given back', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  ;(w.links ??= {})[LEASE('warm_machine')] = `session-9@${w.clock.now() + 52 * 60_000}`
  await w.clock.advance(50 * 60_000)
  expect(forks).toBe(0)
  await w.clock.advance(4 * 60_000)
  expect(forks).toBe(1)
  // Given back once the re-read is done.
  expect(w.links[LEASE('warm_machine')]).toBeUndefined()
})

test('0.30: a lease that can\'t be read is held: no re-read goes out when nobody knows who else would make one', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  w.run = argv => (argv[0] === 'readlink' && String(argv[1]).includes('/lease/') ? { deny: 'not allowed' } : undefined)
  engineBelow(on)
  let forks = 0
  on('model.fork', () => {
    forks += 1
    return READ_BACK as never
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(56 * 60_000)
  expect(forks).toBe(0)
})

test('0.30: a re-read that found the cache gone was still spent: the hour counts it and the day\'s ledger has it', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: true } }
  engineBelow(on)
  on('model.fork', () => ({ value: { isAnswered: true, text: 'ok',
    usage: { input_tokens: 20, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 100_000 } } }) as never)
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(50 * 60_000)
  const hours = Object.keys(kept).filter(key => key.startsWith('warm:machine:'))
  expect(hours.map(key => kept[key])).toEqual([1])
  const day = Object.entries(kept).find(([key]) => key.startsWith('d:'))?.[1] as { warms?: number } | undefined
  expect(day?.warms).toBe(1)
})

// ------------------------------------------------------------ 0.31.0

test('0.31: an account switch that passes through an unreadable account reading still drops the old account\'s windows', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'] }
  let who = 'first@example.com'
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: `${who}\n`, stderr: '' } } : undefined)
  engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  await step($, 't1', 0, 'high')
  await measure($, w, 30, 4 * 3600)
  await w.clock.advance(30_000)
  // The command names no account for a while (signed out between two accounts), then the second one.
  who = ''
  await w.clock.advance(10 * 60_000 + 30_000)
  who = 'second@example.com'
  await w.clock.advance(10 * 60_000 + 30_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  // Until 0.31 the empty reading hid the switch: the first account's 30% read as the second's, and was shared under its name.
  expect(tails[tails.length - 1]).not.toMatch(/5h 30%/)
  expect(sharedRow(store, 'second@example.com')).toBeUndefined()
})

test('0.31: readings say where they came from: a usage_command\'s old figure reads as old on line 1, and the pane names its source', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on, {}, {})
  w.config = { account_command: ['acct'], usage_command: ['usage'] }
  const resets = new Date(w.clock.now() + 3 * 3600_000).toISOString()
  const observed = new Date(w.clock.now() - 50 * 60_000).toISOString()
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? { value: { exitCode: 0, stdout: `{"five_hour":{"used_percentage":64,"resets_at":"${resets}","observed_at":"${observed}"}}\n`, stderr: '' } }
    : undefined)
  engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  await start($)
  await w.clock.advance(135_000)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  expect(tails[tails.length - 1]).toMatch(/5h last 64% · command 5\dm old/)
  await $.command.run({ command: 'g-line', args: '' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160 } as never, viewport: { columns: 180, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /^5-hour 64% used, .* · read 5\dm ago \(\d\d:\d\d\) by your usage_command, so the figure may be behind$/ })).toBeDefined()
  await pane.unmount()
})

async function otherProfileCounted($: Engine, on: On, count: number) {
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

test('0.33.1: a re-read is also counted in the 0.32 link, so a session still on 0.32 sees it against the same hourly limit', { timeoutMs: 30_000 }, async ($, on) => {
  const { forks, counted, legacy, hour } = await otherProfileCounted($, on, 1)
  expect(forks).toBe(1)
  expect(counted).toBe('2')
  expect(legacy).toBe(`h${hour}@2`)
})

test('0.31: profiles with homes of their own share one hourly count per account: another\'s full hour holds this one\'s re-read', { timeoutMs: 30_000 }, async ($, on) => {
  expect((await otherProfileCounted($, on, 2)).forks).toBe(0)
})

test('0.31: a re-read under another profile\'s count adds to it, beside the lock file in the user\'s own home', { timeoutMs: 30_000 }, async ($, on) => {
  const { forks, counted } = await otherProfileCounted($, on, 1)
  expect(forks).toBe(1)
  expect(counted).toBe('2')
})

/** What a reload of the mod finds: the outbox the last load saved, kept by the host until the new load writes its own. */
function lastLoadSaved(on: On, box: Record<string, unknown>) {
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

test('0.31: a held prompt survives a reload of the mod, and goes once the guard lets go', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  boxBelow(on)
  lastLoadSaved(on, { session: 'session-1', held: { text: 'finish the report', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect(subs).toEqual([])
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(subs).toEqual(['finish the report'])
})

test('0.31: a held prompt being sent when the mod reloaded isn\'t sent again: it goes back to the person, said', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  const box = boxBelow(on)
  lastLoadSaved(on, { session: 'session-1', sendingHeld: true, held: { text: 'finish the report', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(subs).toEqual([])
  expect(box.text).toBe('finish the report')
  expect(w.toasts.some(t => t.startsWith('◆ didn\'t send the held prompt · g-line reloaded while sending it, so it may have gone'))).toBe(true)
})

test('0.31: what another conversation was promised is not restored into this one', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  const box = boxBelow(on)
  lastLoadSaved(on, { session: 'session-0', held: { text: 'not yours', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(subs).toEqual([])
  expect(box.text).toBe('')
})

test('0.31: a turn\'s closing line says how far the account\'s plan windows moved while it ran, and nothing when another session worked too', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  engineBelow(on)
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{`✻ ${e.props.word} for 1m 4s`}</Text>
  })
  await start($)
  const resets = Math.floor(w.clock.now() / 1000) + 2 * 3600
  const at = (percentUsed: number) => [{ kind: 'five_hour', percentUsed, resetsAt: ISO(resets) }]
  // The turn before leaves this session's own reading: 34%.
  await $.turn.start({ text: 'go', turnId: 't1' })
  w.usage.limits = at(34)
  await step($, 't1', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 't1', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await w.clock.advance(20_000)
  // This turn starts from that reading, twenty seconds old, and its response reads 36%.
  await $.turn.start({ text: 'go on', turnId: 't2' })
  await w.clock.advance(5_000)
  w.usage.limits = at(36)
  await step($, 't2', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 64_000, isAborted: false, turnId: 't2', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: 'line-2' } as never)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-2',
    props: { word: 'Baked', durationMs: 64_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await ui.find({ type: 'Text', text: 'acct Δ 5h ~+2%' })).toBeDefined()
  await ui.unmount()
  // Another session on the machine was working during the next turn: its spend is in the same figures, so no number.
  await w.clock.advance(20_000)
  await $.turn.start({ text: 'more', turnId: 't3' })
  store[`${ROSTER_PREFIX}other-session`] = { at: w.clock.now(), state: 'working', since: w.clock.now() }
  await w.clock.advance(15_000)
  w.usage.limits = at(39)
  await step($, 't3', 0, 'high')
  await $.turn.complete({ answer: 'done', durationMs: 30_000, isAborted: false, turnId: 't3', reason: 'answer', usage: { ...USAGE_ARGS, model: 'claude-opus-5-5' } })
  await $.session.append({ message: { type: 'system', name: 'turn_duration', content: [] }, door: 'notice', origin: { kind: 'engine' }, uuid: 'line-3' } as never)
  const shared = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'TurnDuration', requestId: 'line-3',
    props: { word: 'Baked', durationMs: 30_000 }, viewport: { columns: 160, rows: 40 } })
  expect(await shared.find({ type: 'Text', text: /acct Δ/ })).toBeUndefined()
  await shared.unmount()
})

test('0.33: a confirmed plan survives a reload with its original text and lease', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { resume: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  const due = NOW * 1000 + 90_000
  w.links = { [LEASE('resume_machine')]: 'session-1-original@' + (due + 900_000) }
  lastLoadSaved(on, { session: 'session-1', resume: { id: 'plan-1', at: due, reset: due, expiresAt: due + 900_000, window: '5h', key: 'machine', conversation: 'session-1', leaseToken: 'session-1-original', text: 'original instruction' } })
  await start($)
  await w.clock.advance(60_000)
  expect(subs).toEqual([])
  await w.clock.advance(60_000)
  expect(subs).toEqual(['original instruction'])
})

test('0.31: a "continue" being sent when the mod reloaded is only said, never sent again', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { resume: true } }
  const subs: string[] = []
  on('prompt.submit', ($, e) => {
    subs.push(e.text)
    return { text: e.text }
  })
  lastLoadSaved(on, { session: 'session-1', sendingResume: true, resume: { at: NOW * 1000 - 5_000, window: '5h', key: 'machine' } })
  await start($)
  await w.clock.advance(120_000)
  expect(subs).toEqual([])
  expect(w.toasts.some(t => t.includes('after the reset may have gone: g-line reloaded while sending it'))).toBe(true)
})

test('0.31: a prompt another conversation held is put on the clipboard, said, never into this one', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  lastLoadSaved(on, { session: 'session-0', held: { text: 'not yours', at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  expect(w.copied).toEqual(['not yours'])
  expect(w.toasts.some(t => t.startsWith('◆ a prompt held in the previous conversation wasn\'t carried over'))).toBe(true)
})

test('0.31: /g-line audit lists what g-line did: the re-read it made, and the commands it ran by purpose', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { keep_warm: { after: '45m', max: 2, min_context: '50k' } } }
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } } : undefined)
  engineBelow(on)
  on('model.fork', () => READ_BACK as never)
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(50 * 60_000)
  await $.command.run({ command: 'g-line', args: 'audit' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160 } as never, viewport: { columns: 180, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /^\d\d:\d\d {2}keep-warm re-read · kept warm, / })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^your account_command · \d+× · last \d\d:\d\d$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^keep-warm lock files · \d+×/ })).toBeDefined()
  await pane.unmount()
})

test('0.32: with usage_shared, sessions on one account share one run of the usage_command; an old one is run again and published', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], usage_command: ['usage'], usage_shared: true }
  const resets = new Date(w.clock.now() + 3 * 3600_000).toISOString()
  const line = (pct: number) => `{"five_hour":{"used_percentage":${pct},"resets_at":"${resets}","observed_at":"${new Date(NOW * 1000).toISOString()}"}}`
  let runs = 0
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? (runs += 1, { value: { exitCode: 0, stdout: `${line(61)}\n`, stderr: '' } }) : undefined)
  engineBelow(on)
  const tails: (string | undefined)[] = []
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    tails.push(e.props.tail)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  // Another session on the account ran it a moment ago.
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: w.clock.now(), command: 'usage', line: line(44) }
  await start($)
  await w.clock.advance(15_000)
  expect(runs).toBe(0)
  const ui = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'PromptHint', props: HINT_PROPS as never, viewport: { columns: 200, rows: 40 } })
  await ui.unmount()
  expect(tails[tails.length - 1]).toMatch(/5h 44%/)
  // Its run grows old: this session runs the command and publishes its own line for the others.
  await w.clock.advance(135_000)
  expect(runs).toBe(1)
  expect((store['usage-run:v2:team@example.com'] as { line: string }).line).toBe(line(61))
})

test('0.32: without usage_shared, each session runs its own usage_command', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], usage_command: ['usage'] }
  let runs = 0
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? (runs += 1, { value: { exitCode: 0, stdout: '{}\n', stderr: '' } }) : undefined)
  engineBelow(on)
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: w.clock.now(), command: 'usage', line: '{}' }
  await start($)
  await w.clock.advance(15_000)
  expect(runs).toBe(1)
  expect(store['usage-run:v2:team@example.com']).toEqual({ subject: 'team@example.com', at: NOW * 1000, command: 'usage', line: '{}' })
})

test('0.32: a shared usage run is used only when it is the same command and account, not from the future, and well formed', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], usage_command: ['usage', '--fast'], usage_shared: true }
  let runs = 0
  w.run = argv => (argv[0] === 'acct' ? { value: { exitCode: 0, stdout: 'team@example.com\n', stderr: '' } }
    : argv[0] === 'usage' ? (runs += 1, { value: { exitCode: 0, stdout: '{}\n', stderr: '' } }) : undefined)
  engineBelow(on)
  const now = w.clock.now()
  // Another command's run, another account's, one dated ahead, and a malformed copy: none stands in for this session's run.
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: now, command: 'usage', line: '{}' }
  store['usage-run:v2:other@example.com'] = { subject: 'other@example.com', at: now, command: 'usage\u0000--fast', line: '{}' }
  await start($)
  await w.clock.advance(15_000)
  expect(runs).toBe(1)
  expect(store['usage-run:v2:team@example.com']).toEqual(expect.objectContaining({ command: 'usage\u0000--fast', line: '{}' }))
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: w.clock.now() + 10 * 60_000, command: 'usage\u0000--fast', line: '{}' }
  await w.clock.advance(135_000)
  expect(runs).toBe(2)
  store['usage-run:v2:team@example.com'] = { subject: 'team@example.com', at: 'soon', command: 'usage\u0000--fast', line: 7 }
  await w.clock.advance(135_000)
  expect(runs).toBe(3)
})

test('0.32: the audit lists a held prompt sent for you, in its own words, never the prompt or what refused it', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  on('prompt.submit', ($, e) => (e.origin?.kind === 'plugin' ? { drop: 'refused: secret plan for /home/me/project' } : { text: e.text }) as never)
  boxBelow(on)
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('the secret plan'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  await $.command.run({ command: 'g-line', args: 'audit' } as never)
  const pane = await $.ui.mount({ plugin: 'g-line', surface: 'terminal', component: 'Pane', requestId: 'g-line',
    props: { bodyColumns: 160 } as never, viewport: { columns: 180, rows: 80 } })
  expect(await pane.find({ type: 'Text', text: /sent the prompt it held for you · Claude Code didn't take it; it went back to you$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /secret|\/home\/me/ })).toBeUndefined()
  await pane.unmount()
})

/** A one-shot deterministic interleaving: the test sees admission before releasing it. */
function barrier() {
  let arrive!: () => void
  let release!: () => void
  const reached = new Promise<void>(resolve => { arrive = resolve })
  const until = new Promise<void>(resolve => { release = resolve })
  return { reached, release, wait: () => { arrive(); return until } }
}

test('0.33: cancelling while the final held dispatch save is suspended wins', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  const gate = barrier()
  let paused = false
  on('state.set', async ($, e, next) => {
    if (!paused && e.key === 'outbox' && (e.value as { sendingHeld?: boolean }).sendingHeld) { paused = true; await gate.wait() }
    return next(e)
  })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  const beat = w.clock.advance(15_000)
  await gate.reached
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  gate.release()
  await beat
  expect(seen.prompts).toEqual([])
})

test('0.33: a failed held dispatch save admits no SDK submission', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  boxBelow(on)
  let fail = true
  on('state.set', ($, e, next) => {
    if (fail && e.key === 'outbox' && (e.value as { sendingHeld?: boolean }).sendingHeld) {
      fail = false
      return { value: { isSet: false, version: 0 } } as never
    }
    return next(e)
  })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(15_000)
  expect(seen.prompts).toEqual([])
  // The durable pending ID may be retried, but the denied claim never sent.
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual(['finish the report'])
})

test('0.33: a suspended share cannot put account A windows on account B', { timeoutMs: 30_000 }, async ($, on) => {
  const store: Record<string, unknown> = {}
  const w = world(on, {}, store)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true }] } }
  let who = 'a@example.com'
  w.run = argv => argv[0] === 'acct' ? { value: { exitCode: 0, stdout: who, stderr: '' } } : undefined
  const seen = engineBelow(on)
  const gate = barrier()
  let armed = false
  w.beforeStoreRead = async key => {
    if (armed && key.startsWith('g-line-limits:')) {
      armed = false
      await gate.wait()
    }
  }
  await start($)
  store['g-line-limits:v2:a@example.com:peer'] = { subject: 'a@example.com', limits: [{ kind: 'five_hour', percentUsed: 98, resetsAt: NOW + 3600, at: NOW }] }
  armed = true
  const beat = w.clock.advance(15_000)
  await gate.reached
  who = 'b@example.com'
  await $.command.run({ command: 'g-line', args: 'dashboard' } as never)
  gate.release()
  await beat
  expect((await $.prompt.submit(typed('new account task'))).drop).toBeUndefined()
  expect(seen.prompts).toContain('new account task')
})

test('0.33: a fork settling between timeout and cleanup is counted', { timeoutMs: 30_000 }, async ($, on) => {
  const kept: Record<string, unknown> = {}
  const w = world(on, {}, kept)
  w.config = { guard: { keep_warm: { after: '45m', max: 1, min_context: '50k', per_hour: 1 } } }
  engineBelow(on)
  const fork = barrier()
  const audit = barrier()
  on('model.fork', async () => { await fork.wait(); return READ_BACK as never })
  on('state.set', async ($, e, next) => {
    if (e.key === 'audit' && JSON.stringify(e.value).includes('no answer within two minutes')) await audit.wait()
    return next(e)
  })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  const beat = w.clock.advance(54 * 60_000)
  await fork.reached
  await audit.reached
  fork.release()
  // Let the real fork settle before releasing the deadline's audit.
  // A sequence of host round trips lets fork settlement reach the plugin
  // before the paused audit completes.
  for (let i = 0; i < 5; i++) await $.command.run({ command: 'g-line', args: 'guard why' } as never)
  audit.release()
  await beat
  await w.clock.advance(15_000)
  const day = Object.entries(kept).find(([key]) => key.startsWith('d:'))?.[1] as { warms?: number } | undefined
  expect(day?.warms).toBe(1)
})

test('0.33: cancel after SDK admission says the send is already in progress', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const admitted = barrier()
  const submissions: string[] = []
  boxBelow(on)
  on('prompt.submit', async ($, e) => {
    if (e.origin?.kind === 'plugin') {
      submissions.push(e.text)
      await admitted.wait()
    }
    return { text: e.text }
  })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('finish the report'))).drop).toBeDefined()
  await measure($, w, 3, 5 * 3600)
  const beat = w.clock.advance(15_000)
  await admitted.reached
  await $.command.run({ command: 'g-line', args: 'guard cancel' } as never)
  expect(w.toasts.some(t => t.includes('already handing the prompt'))).toBe(true)
  admitted.release()
  await beat
  await w.clock.advance(30_000)
  expect(submissions).toEqual(['finish the report'])
})

test('0.33: a resumed callback must own its exact lease, not a successor lease', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { resume: true } }
  const seen = engineBelow(on)
  const due = NOW * 1000 + 90_000
  w.links = { [LEASE('resume_machine')]: 'session-2-successor@' + (due + 900_000) }
  lastLoadSaved(on, { session: 'session-1', resume: { id: 'plan-1', at: due, reset: due, expiresAt: due + 900_000,
    window: '5h', key: 'machine', conversation: 'session-1', leaseToken: 'session-1-original', text: 'original instruction' } })
  await start($)
  await w.clock.advance(120_000)
  expect(seen.prompts).toEqual([])
  expect(w.links[LEASE('resume_machine')]).toBe('session-2-successor@' + (due + 900_000))
})

test('0.33: an unreadable canonical home never falls back to the profile home for a paid fork', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { keep_warm: { after: '45m', min_context: '50k' } } }
  w.userHome = undefined
  engineBelow(on)
  let forks = 0
  on('model.fork', () => { forks++; return READ_BACK as never })
  await start($)
  await measure($, w, 40)
  await oneTurn($, 't1')
  await w.clock.advance(54 * 60_000)
  expect(forks).toBe(0)
  expect(Object.keys(w.links ?? {})).toEqual([])
})

test('0.33: two loads sharing one host outbox cannot both claim the held ID', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { guard: { rules: [{ left: 10, stop: true }], queue: true } }
  const seen = engineBelow(on)
  const host = lastLoadSaved(on, { session: 'session-1', held: { id: 'intent-1', text: 'finish the report',
    at: NOW * 1000, key: 'machine', epoch: 'x', bridges: 0 } })
  await start($)
  await measure($, w, 95)
  await w.clock.advance(15_000)
  // An old load still has its pending ID. It wins the host CAS before
  // this load observes the lifted hold.
  expect(host.otherClaim('intent-1')).toBe(true)
  await measure($, w, 3, 5 * 3600)
  await w.clock.advance(30_000)
  expect(seen.prompts).toEqual([])
  expect(host.read().box.sendingHeld).toBe(true)
  expect(host.otherClaim('intent-1')).toBe(false)
})

test('0.33: an answer arriving after an observed account switch cannot qualify its old windows', { timeoutMs: 30_000 }, async ($, on) => {
  const w = world(on)
  w.config = { account_command: ['acct'], guard: { rules: [{ left: 10, stop: true }] } }
  let who = 'a@example.com'
  w.run = argv => argv[0] === 'acct' ? { value: { exitCode: 0, stdout: who, stderr: '' } } : undefined
  on('prompt.submit', ($, e) => ({ text: e.text }))
  const request = barrier()
  on('turn.step', async function* ($, e) {
    await request.wait()
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { ...USAGE_ARGS, model: e.model } }
  })
  await start($)
  const answer = step($, 'old-account-request', 0, 'high')
  await request.reached
  who = 'b@example.com'
  await $.command.run({ command: 'g-line', args: 'dashboard' } as never)
  request.release()
  await answer
  await measure($, w, 98)
  await w.clock.advance(15_000)
  expect((await $.prompt.submit(typed('new account task'))).drop).toBeUndefined()
})
