// g-line, the mod: live status under the prompt, receipts on the turns.
//
// The live figures ride on lines Claude Code already draws: the hint line
// under the prompt (context, 5-hour and weekly limits with pace, cache, git),
// the footer's mode labels (agents at work, when the context will compact),
// the working spinner (what the turn has cost so far) and the line that
// closes each turn (`Baked for 1m 4s · $0.38 · 94% cached · 7 tools`).
// Heads-ups arrive as toasts and native notifications; everything else is in
// the `/g-line` pane and its share card.
//
// Every figure is Claude Code's own (`$.session.usage()`, `session.measure`,
// `turn.complete`, `$.agent.list()`, `tool.call`, the notes `hooks.json`'s
// commands leave) or what the mod watched happen. No transcript is parsed, nothing is estimated that
// the engine reports, and nothing leaves the machine.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentRow, AuditLog, Outbox, Receipt, Snap, Totals, TurnLive } from '../types'
import { parseStore, storeFile } from './store'
import { EMPTY_AUDIT, auditRows, withAction, withCounts } from './audit'
import { FRESH_SECONDS, SEP, alerts, clock, duration, layoutKeys, modelName, pct, segments, standing, str, toastMs, tokens, utcLabel, width, zoneNamed, zoneOffset } from './core'
import type { Limit } from './roster'
import { inForce, keepsLast, noticeRows, noticeSegment, readNotices, runFailure, toastFor, toastsDue } from './notices'
import type { Notice, NoticeSeen, NoticesFailure } from './notices'
import { LIMITS_PREFIX, ROSTER_PREFIX, bankedSegment, bankedWords, folderName, mergeLimits, parseBanked, sameLimits, parseUsage, othersSegment, rosterOf, rosterRow, staleLimitsKeys, staleRosterKeys } from './roster'
import type { Banked } from './roster'
import type { RosterEntry, RosterState } from './roster'
import type { Offset, Options, Payload, Preset, Segment, Source, Tone, Window } from './core'
import {
  EMPTY_TOTALS, RECEIPT_PRESETS, agentsSegment, cacheHit, cardLines, coach, compactionText, contextTitle, contextView, costRatio,
  dayOf, fitParts, forecast, forecastSegment, isActive, isEnded, ledger, loopWarning, money, nearCompactSegment, planMoves, receiptSpec,
  receiptText, spark, spinnerParts, staleKeys, target, todaySegment, turnLength, turnLineWidth, unusedServers,
} from './extras'
import type { PlanPoints, ReceiptSpec } from './extras'
import { MOD_KEYS, SHORT_HINTS, accountSegment, inline, joined, modesWidth, shownHint, steadyRoom, tailRoom, withText } from './inline'
import { deck, nextRoom, nextRows } from './deck'
import { dashboardHtml } from './dashboard'
import { STATUS_DESCRIPTION, STATUS_SCHEMA, STATUS_TOOL, statusJson } from './glance'
import {
  PULSE_AFTER_MS, PULSE_BEATS, PULSE_EVERY_MS, PULSE_REST_MS, PULSE_TTL_MS, PULSE_URL, ageOf, clean, countOf, itemNow, keptShown, linksDrawn, mergedShown,
  muted, opensHere, pageOf, parseFeed, pickNext, pulseRow, safeUrl, tickerText, withShow, xLead,
} from './pulse'
import type { PulseFeed, PulseItem, Shown } from './pulse'
import { gitSegmentOf } from './core'
import {
  AGENT_TYPE_MODELS, KEEP_WARM_DEFAULTS, accountIdentity, dateWords, accountKey, agentModel, cappedEffort, changeText, drainText, effortKeepsCache, bridgeDue, endText, epochOf, evaluate, groupOf, guardForms, liftsAt, inForceText, leaseFile, leaseFree, leaseOf, leaseText, namesAccounts, readBack, ruleText, simulated, stopText,
  resumeAt, sameWindow, fiveHourLeftOf, WARM_MISS, warmDue, warmForms, whyLines, cacheTtl, writtenTtl, compactDue, deferDue, deferralOwed, idleCompactionDue, IDLE_COMPACTION_AT, OUT_OF_REREADS,
  queueCache, reportedTtl, stableResets,
} from './guard'
import type { Effort, Facts, KeepWarm, Simulation, Verdict, WarmCode, WindowName } from './guard'
import {
  DEFAULTS, GROUPS, SETTINGS, changed, merge, nextValue, originOf, parseCommand, patchOf, said, withPatch, withoutSetting,
} from './settings'
import type { Config, Layer, Setting } from './settings'

const snap = atom({ plugin: 'g-line', key: 'snap' } as const, {})
const tick = atom({ plugin: 'g-line', key: 'tick' } as const, 0)
const seen = atom({ plugin: 'g-line', key: 'seen' } as const, [])
const hidden = atom({ plugin: 'g-line', key: 'hidden' } as const, false)
const receipts = atom({ plugin: 'g-line', key: 'receipts' } as const, {})
const turnNow = atom({ plugin: 'g-line', key: 'turn' } as const, null)
const agents = atom({ plugin: 'g-line', key: 'agents' } as const, [])
const totals = atom({ plugin: 'g-line', key: 'totals' } as const, EMPTY_TOTALS)
const outlook = atom({ plugin: 'g-line', key: 'forecast' } as const, null)
const contextAtom = atom({ plugin: 'g-line', key: 'context' } as const, null)
const ledgerAtom = atom({ plugin: 'g-line', key: 'ledger' } as const, null)
const view = atom({ plugin: 'g-line', key: 'view' } as const, 'details')
const pulseAtom = atom({ plugin: 'g-line', key: 'pulse' } as const, null)
const pulseNow = atom({ plugin: 'g-line', key: 'pulseNow' } as const, null)
const newsAt = atom({ plugin: 'g-line', key: 'newsAt' } as const, 0)
const outbox = atom({ plugin: 'g-line', key: 'outbox' } as const, {})
const audit = atom({ plugin: 'g-line', key: 'audit' } as const, EMPTY_AUDIT)

const PANE = 'g-line'
const INSTALL = '/plugin install g-line --marketplace lifeofgurpreet/g-line'
/** The command's name, and the 0.4 name it still answers to for one release. */
const COMMAND = 'g-line'
const OLD_COMMAND = 'glanceline'
const TICK_MS = 15_000
const IDLE_TICK_STRIDE = 4
const PULSE_REFRESH_MS = 5 * 60_000
/**
 * A status line command steps aside while this session's file is under a
 * minute old. The path keeps the 0.4 name: other tools read it.
 */
const LIVE_DIR = '.cache/glanceline/live'
const STATE_DIR = '.cache/g-line/state'

const COLORS: Record<Tone, string | undefined> = {
  ok: 'success', warn: 'warning', bad: 'error', accent: 'claude', dim: undefined,
}

// A snapshot belongs to one operation. Concurrent commands and turns keep their live reads.
type StoreSnapshot = Map<string, unknown>
let storePluginId: string | undefined
let storePath: string | undefined

async function readStoreSnapshot($: EngineInterface): Promise<StoreSnapshot | undefined> {
  if (!storePath) return undefined
  const text = await $.fs.read(storePath).catch(() => undefined)
  return text === undefined ? undefined : parseStore(text)
}

async function storeRead($: EngineInterface, key: string, store?: StoreSnapshot): Promise<unknown> {
  return store ? store.get(key) : $.store.get(key)
}

async function storeEntries($: EngineInterface, include: (key: string) => boolean, store?: StoreSnapshot): Promise<{ key: string; value: unknown }[]> {
  if (store) {
    const rows: { key: string; value: unknown }[] = []
    for (const [key, value] of store) if (include(key)) rows.push({ key, value })
    return rows
  }
  const keys = (await $.store.keys()).filter(include)
  const rows = await Promise.all(keys.map(key => $.store.get(key).then(value => ({ key, value }), () => undefined)))
  return rows.filter(row => row !== undefined)
}

async function deleteUnchanged($: EngineInterface, key: string, value: unknown): Promise<void> {
  const current = await $.store.get(key, { isVersioned: true })
  if (!current.version || JSON.stringify(current.value) !== JSON.stringify(value)) return
  await $.store.delete(key, { ifVersion: current.version })
}

// ----------------------------------------------------------------- config

/** The files config is read from, lowest first, each with the name `/g-line settings` gives it. */
async function configFiles($: EngineInterface): Promise<{ name: string; path: string }[]> {
  const files = [{ name: 'plugin', path: `${$.plugin.root}/config.json` }]
  const xdg = await $.env.get('XDG_CONFIG_HOME')
  const home = await $.env.get('HOME')
  const base = xdg || (home ? `${home}/.config` : undefined)
  // The 0.4 name's file, then the new one: settings carry over across the rename.
  if (base) {
    files.push({ name: 'glanceline/config.json', path: `${base}/glanceline/config.json` })
    files.push({ name: 'config.json', path: `${base}/g-line/config.json` })
  }
  return files
}

/** What /config sets; its rows left at their defaults say nothing. */
function chosenOf(options: Record<string, unknown>): Record<string, unknown> {
  const chosen: Record<string, unknown> = {}
  if (options.lines !== undefined && options.lines !== '2') chosen.lines = options.lines
  if (options.preset !== undefined && options.preset !== 'default') chosen.preset = options.preset
  if (options.icons !== undefined && options.icons !== 'none') chosen.icons = options.icons
  if (options.toasts === false) chosen.toasts = false
  if (options.notifications === false) chosen.notify = false
  if (options.receipt !== undefined && options.receipt !== 'adaptive') chosen.receipt = options.receipt
  return chosen
}

/** The layer of choices made with /g-line, in the pane or by command. */
const CHOSEN = 'your choice'

/** A config file that is there and isn't a JSON object: which, why, and whether its last good settings stand in. */
type ConfigError = { name: string; why: string; kept: boolean }

/** What each config file last parsed to, by path. */
const lastGood = new Map<string, unknown>()
/** The config files that don't read now. */
let configErrors: ConfigError[] = []

/**
 * One config file's settings. A file that is there and doesn't parse (a
 * trailing comma, a half-written save) is not a missing file: read as one, it
 * dropped every setting it held, guard rules included, without a word. Its
 * last good settings stay in force and the error is said, until it is fixed.
 */
async function readConfigFile($: EngineInterface, file: { name: string; path: string }, errors: ConfigError[]): Promise<unknown> {
  let text: string
  try {
    text = String(await $.fs.read(file.path))
  } catch {
    // No such file: nothing to keep.
    lastGood.delete(file.path)
    return undefined
  }
  let why: string
  try {
    const raw: unknown = JSON.parse(text)
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      lastGood.set(file.path, raw)
      return raw
    }
    why = 'not a JSON object'
  } catch (error) {
    why = str(String(error instanceof Error ? error.message : error).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' '), 90) ?? 'not valid JSON'
  }
  errors.push({ name: file.name, why, kept: lastGood.has(file.path) })
  return lastGood.get(file.path)
}

/** What to say of the config files that don't read, or that they read again. */
function configErrorText(errors: readonly ConfigError[]): string {
  if (!errors.length) return 'g-line: your config reads again; its settings are in force.'
  return errors.map(e => `g-line: ${e.name} isn't valid JSON (${e.why}). ${e.kept
    ? 'Its last good settings stay in force until it is fixed.'
    : 'Its settings are NOT in force, guard rules included, until it is fixed.'}`).join(' ')
}

/** Defaults, then the plugin's own config.json, the user's files, /config, then choices made with /g-line: the most recent. */
async function loadConfig($: EngineInterface, options: Record<string, unknown>, store?: StoreSnapshot): Promise<{ config: Config; layers: Layer[] }> {
  const found: Layer[] = []
  const errors: ConfigError[] = []
  for (const file of await configFiles($)) found.push({ name: file.name, raw: await readConfigFile($, file, errors) })
  const before = JSON.stringify(configErrors)
  configErrors = errors
  // Said when it starts and when it ends, whatever the toast setting: a guard that isn't in force is not a detail.
  if (JSON.stringify(errors) !== before && !(await read($, hidden).catch(() => false))) tell($, configErrorText(errors), 15_000)
  found.push({ name: '/config', raw: chosenOf(options) })
  try {
    found.push({ name: CHOSEN, raw: (await storeRead($, SETTINGS_KEY, store)) ?? {} })
  } catch {
    // no store: the files and /config decide
  }
  return { config: found.reduce((c, layer) => merge(c, layer.raw), DEFAULTS), layers: found }
}

const SETTINGS_KEY = 'settings'

/**
 * What changes when config is read again: the files' times and the saved
 * choices (another session's pane writes them). Checked on the beat and when
 * a settled session gets a prompt.
 */
async function configStamp($: EngineInterface, store?: StoreSnapshot): Promise<string> {
  const parts: string[] = []
  for (const file of await configFiles($)) {
    try {
      parts.push(String((await $.fs.stat(file.path)).mtimeMs))
    } catch {
      parts.push('-')
    }
  }
  try {
    parts.push(JSON.stringify((await storeRead($, SETTINGS_KEY, store)) ?? null))
  } catch {
    parts.push('-')
  }
  return parts.join('|')
}

/** Reads every layer again and applies what changed. */
async function reloadConfig($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const before = config
  ;({ config, layers } = await loadConfig($, startOptions, store))
  stamp = await configStamp($, store)
  await applied($, before, store)
}

/** Makes a change of settings take effect in this session, without a restart. */
async function applied($: EngineInterface, before: Config, store?: StoreSnapshot): Promise<void> {
  pulseWakeAt = 0
  // A rule an edit just made unreadable is left out from now on: said as it happens, as at the start.
  const unread = config.guard.errors.filter(error => !before.guard.errors.includes(error))
  if (unread.length && !(await read($, hidden))) tell($, `g-line guard left out what it couldn't read: ${unread.join('; ')}.`, 15_000)
  if (config.cacheTtl !== before.cacheTtl) ttl = await explicitTtl($, config)
  if (config.exportState !== before.exportState) await setupLive($)
  // Another `account_command`: read on the next beat, not at the next turn. Without one, no account stays on the lines.
  if (String(config.accountCommand) !== String(before.accountCommand)) {
    accountDue = config.accountCommand !== undefined
    if (!config.accountCommand) await update($, snap, s => ({ ...s, account: null }))
  }
  if (config.claudeReads && !statusRegistered) await registerStatus($)
  if (config.pulse && !before.pulse) {
    await refreshPulse($, true, store)
    await readTerminal($)
  }
  await update($, tick, n => n + 1)
}

/** Saves the choice for later sessions and applies it now. */
async function choose($: EngineInterface, patch: Record<string, unknown>): Promise<void> {
  const held = layers.find(layer => layer.name === CHOSEN)?.raw
  let saved = (held && typeof held === 'object' ? held : {}) as Record<string, unknown>
  try {
    saved = ((await storeRead($, SETTINGS_KEY)) ?? {}) as Record<string, unknown>
  } catch {
    // the choice holds for this session
  }
  await keep($, withPatch(saved, patch))
}

/** Replaces the saved choices: they now decide, over the files and /config. */
async function keep($: EngineInterface, saved: Record<string, unknown>): Promise<void> {
  try {
    await $.store.set(SETTINGS_KEY, saved)
  } catch {
    // the choice holds for this session
  }
  const before = config
  layers = [...layers.filter(layer => layer.name !== CHOSEN), { name: CHOSEN, raw: saved }]
  config = layers.reduce((c, layer) => merge(c, layer.raw), DEFAULTS)
  stamp = await configStamp($)
  await applied($, before)
}

/** The toast after a setting changes: its new value, and when it takes effect if not at once. */
function changedText(setting: Setting): string {
  const value = said(setting, config)
  const note = setting.key === 'claude_reads'
    ? (config.claudeReads ? ' Claude can call g-line\'s status tool from your next message.' : ' The status tool now answers that it is off, and is gone in new sessions.')
    : setting.key === 'pulse' && config.pulse ? ' Headlines from g-line\'s feed on long turns and in /g-line; one static file, fetched every 45 minutes.'
      : setting.key === 'pulse' ? ' No fetches.' : ''
  return `${setting.label}: ${value}.${note}`
}

// ------------------------------------------------------------------ cache

/** A model id without its context-size tag or date: `claude-opus-5-5[1m]` and `claude-opus-5-5` are one model. */
function plainModel(id: string): string {
  return modelName(id).replace(' (1M)', '')
}

function truthy(value: string | undefined): boolean {
  return value !== undefined && value !== '' && value !== '0' && value.toLowerCase() !== 'false'
}

/**
 * The TTL Claude Code writes for the main conversation, by its documented
 * rule: FORCE_PROMPT_CACHING_5M, CLAUDE_CODE_PROMPT_CACHE_TTL, the
 * promptCacheTtl setting, ENABLE_PROMPT_CACHING_1H; unset, one hour on a
 * subscription within its limits and five minutes otherwise. A hit or miss
 * the mod observed after an idle gap overrides the rule.
 */
async function explicitTtl($: EngineInterface, config: Config): Promise<'5m' | '1h' | undefined> {
  if (config.cacheTtl !== 'auto') return config.cacheTtl
  if (truthy(await $.env.get('FORCE_PROMPT_CACHING_5M'))) return '5m'
  const env = await $.env.get('CLAUDE_CODE_PROMPT_CACHE_TTL')
  if (env === '5m' || env === '1h') return env
  try {
    const setting = (await $.settings.read()).promptCacheTtl
    if (setting === '5m' || setting === '1h') return setting
  } catch {
    // settings unreadable: fall through to the automatic rule
  }
  if (truthy(await $.env.get('ENABLE_PROMPT_CACHING_1H'))) return '1h'
  return undefined
}

/**
 * Claude Code's idle compaction: it summarises an idle conversation at 90% of
 * an hour-long cache's life, when it holds at least
 * `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` (200k unset, never under 100k). On
 * unless `"idleCompaction": false` or compaction is off altogether
 * (`autoCompactEnabled: false`, `DISABLE_COMPACT`, `DISABLE_AUTO_COMPACT`).
 * Claude Code also turns it on per account, out of sight: `seen` is true once
 * a session on this account was seen compacting while idle (for 14 days),
 * false once a big conversation here went past that point uncompacted, and
 * unknown until either. g-line never turns it off; keep-warm works around it.
 */
type IdleCompaction = { minTokens: number; seen: boolean | undefined }

/** Claude Code's merged settings as last read, and when (s); `null` when they could not be read. */
let settingsRead: { value: Record<string, unknown> | null; at: number } | undefined
/** How long a settings read stands (s). */
const SETTINGS_READ_S = 60

/**
 * Claude Code's merged settings, read at most once a minute. Claude Code checks
 * every settings read a mod makes, and keep-warm's look read them on every
 * 15-second beat of every session holding a cache (until 0.33.2); a settings
 * file edited mid-session now takes up to a minute to count here. `null` when
 * they can't be read.
 */
async function settingsNow($: EngineInterface): Promise<Record<string, unknown> | null> {
  const now = await nowSeconds($)
  if (settingsRead && now - settingsRead.at < SETTINGS_READ_S) return settingsRead.value
  let value: Record<string, unknown> | null
  try {
    value = { ...(await $.settings.read()) }
  } catch {
    value = null
  }
  settingsRead = { value, at: now }
  return value
}

async function idleCompactionOf($: EngineInterface, store?: StoreSnapshot): Promise<IdleCompaction | undefined> {
  // Unreadable settings: Claude Code's default, on.
  const settings = await settingsNow($)
  if (settings?.idleCompaction === false || settings?.autoCompactEnabled === false) return undefined
  if (truthy(await $.env.get('DISABLE_COMPACT')) || truthy(await $.env.get('DISABLE_AUTO_COMPACT'))) return undefined
  let seen: boolean | undefined
  try {
    const stored = await storeRead($, idleSeenKey((await read($, snap)).account), store)
    const at = Number(stored)
    if (stored === 0) seen = false
    else if (at > 0 && (await nowMs($)) - at <= IDLE_SEEN_MS) seen = true
  } catch {
    // no store: unknown
  }
  const min = Number(await $.env.get('CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS'))
  return { minTokens: Number.isFinite(min) && min > 0 ? Math.max(100_000, min) : 200_000, seen }
}

/**
 * Where hooks.json's SessionStart command leaves Claude Code's own figures for
 * a resumed conversation (`--resume`, `--continue`, a terminal brought back
 * after a restart): how long ago its last response came, what the next request
 * sends, and whether Claude Code reckons the cache expired. Such a process has
 * made no request, so there's nothing of its own to time the cache from. A
 * command hook runs beneath every hooks module, so a managed plugin seated
 * ahead can't send the event on past it. One file per session, read once.
 */
const RESUME_DIR = '.cache/g-line/resume'
/** Beats left to look for the file: the command may finish after `session.start`. */
let resumeLooks = 8

async function readResumed($: EngineInterface): Promise<void> {
  if (resumeLooks <= 0) return
  resumeLooks -= 1
  try {
    const home = await $.env.get('HOME')
    if (!home || !sessionId) return
    const path = `${home}/${RESUME_DIR}/${sessionId}.json`
    let figures: Record<string, unknown>
    try {
      figures = JSON.parse(String(await $.fs.read(path))) as Record<string, unknown>
    } catch {
      return
    }
    resumeLooks = 0
    await hooksRan($)
    noteStarted('resume notes (~/.cache/g-line/resume)')
    await $.process.run(['rm', '-f', path], { timeoutMs: 2000 }).catch(() => undefined)
    const now = await nowSeconds($)
    const { at, since, context, expired } = figures
    if (typeof at !== 'number' || typeof since !== 'number' || typeof context !== 'number') return
    // Written for this start, not left over from an earlier one.
    if (since < 0 || context <= 0 || Math.abs(now - at) > 600) return
    // Claude Code's own verdict settles the lifetime where the age alone can't.
    const learned = expired === true && since < 3600 ? '5m' : expired === false && since > 300 ? '1h' : undefined
    const cache: NonNullable<Snap['cache']> = { lastAt: Math.floor(at - since), cached: true, prefix: context, restored: true }
    if (learned) cache.learned = learned
    // A request this process made since knows better.
    await update($, snap, s => (s.cache && !s.cache.restored ? s : { ...s, cache }))
  } catch {
    // the line waits for the first request, as before
  }
}

/** When a session on an account last compacted while idle (ms), and how long that counts. */
const IDLE_SEEN_MS = 14 * 86_400_000

/**
 * The store's name for that sighting on an account. One machine can run many
 * accounts, and a sighting on one says nothing about another: a machine-wide
 * key left every other account's big conversations to a compaction that never came.
 * Sightings before 0.20 (`idle-compaction-seen…`) counted a `/clear` or `/compact`
 * as one, so they are dropped rather than trusted.
 */
function idleSeenKey(account: string | null | undefined): string {
  return `idle-compacts:${accountKey(account)}`
}

/** Slash commands that replace the conversation: a shrink after one is theirs, not idle compaction's. */
const REPLACING = new Set(['clear', 'reset', 'new', 'compact', 'resume', 'rewind', 'branch', 'fork'])
/** When the person last ran one (seconds). */
let replacedAt = 0

/** An idle compaction seen: from now on Claude Code's idle compaction counts on this account. */
async function idleCompactionSeen($: EngineInterface): Promise<void> {
  try {
    await $.store.set(idleSeenKey((await read($, snap)).account), await nowMs($))
  } catch {
    // this session's own view
  }
  idle = await idleCompactionOf($)
}

/**
 * A big idle conversation went past Claude Code's idle-compaction point with
 * nothing compacting it: on this account Claude Code doesn't compact idle
 * conversations (or no longer does), so keep-warm keeps them warm itself.
 * Seen compacting again later, the account counts as compacting again.
 */
async function idleCompactionMissed($: EngineInterface): Promise<void> {
  const was = idle?.seen
  try {
    await $.store.set(idleSeenKey((await read($, snap)).account), 0)
  } catch {
    return
  }
  idle = await idleCompactionOf($)
  if (config.guard.keepWarm && was !== false) {
    await toast($, was
      ? '◆ big conversations here are kept warm again · no idle compaction came'
      : '◆ Claude Code didn\'t compact this idle conversation · keep-warm keeps big ones here warm', 10_000)
  }
}

// ---------------------------------------------------------------- payload

/**
 * The model the session is on: `/model`'s choice as `$.session.model()` reads it, else the last request's. Its
 * effort is the last request's, kept only while that request ran on the same model: another model's effort
 * isn't known until its first request. What actually answered a turn stays on that turn's receipt (`servedBy`).
 */
function onModel(s: Snap): { model?: string; effort?: string; effortSet?: string } {
  const model = s.selected ?? s.model
  if (model && s.model && plainModel(model) !== plainModel(s.model)) return { model }
  return { model, effort: s.effort, effortSet: s.effortSet }
}

/** The roster's words for this session's model and effort: line 2's (`onModel`). */
function modelWords(s: Snap): { model?: string; effort?: string } {
  const chosen = onModel(s)
  return { ...(chosen.model ? { model: modelName(chosen.model) } : {}), ...(chosen.effort ? { effort: chosen.effort } : {}) }
}

/** The statusLine-shaped view of what the mod knows, for the core. */
export function payload(s: Snap, nowSeconds: number, ttl: '5m' | '1h' | undefined, idle?: IdleCompaction): Payload {
  const p: Payload = {}
  const chosen = onModel(s)
  if (chosen.model) p.model = { display_name: modelName(chosen.model) }
  if (chosen.effort) p.effort = { level: chosen.effort, ...(chosen.effortSet ? { set: chosen.effortSet } : {}) }
  if (s.context && s.context.percent !== undefined) {
    p.context_window = { used_percentage: s.context.percent, context_window_size: s.context.window,
      total_input_tokens: s.context.tokens }
  }
  const limits: NonNullable<Payload['rate_limits']> = {}
  for (const limit of s.rateLimits ?? []) {
    if (limit.kind === 'five_hour' || limit.kind === 'seven_day' || limit.kind === 'spend_limit') {
      limits[limit.kind] = { used_percentage: limit.percentUsed, resets_at: limit.resetsAt,
        ...(limit.at !== undefined ? { observed_at: limit.at } : {}), source: limit.src ?? 'engine' }
    }
  }
  if (Object.keys(limits).length) p.rate_limits = limits
  if (s.costUsd !== undefined || s.startedAt !== undefined) {
    p.cost = { total_cost_usd: s.costUsd,
      total_duration_ms: s.startedAt !== undefined ? nowSeconds * 1000 - s.startedAt : undefined }
  }
  if (s.cache?.cached) {
    const effective = cacheTtl(s.cache, ttl, s.rateLimits, nowSeconds)
    const expires = s.cache.lastAt + (effective === '1h' ? 3600 : 300)
    const compacted = s.cache.compactedTo !== undefined
    const moved = s.cache.accountChanged === true
    // A cache belongs to the model that wrote it: after `/model` the next turn writes the new model's,
    // and switching back before the hour is out finds the old one still there.
    const swapped = !!s.selected && !!s.cache.selected && plainModel(s.selected) !== plainModel(s.cache.selected)
    p.prompt_cache = { caching_observed: true, ttl: effective, warm: !compacted && !moved && !swapped && expires > nowSeconds, expires_at: expires,
      recache_tokens_if_cold: compacted ? s.cache.compactedTo || undefined : s.cache.prefix }
    if (compacted) {
      p.prompt_cache.compacted = true
      if (s.cache.compactedBy) p.prompt_cache.compacted_by = s.cache.compactedBy
    }
    else if (moved) p.prompt_cache.account_changed = true
    else if (swapped) p.prompt_cache.model_changed = true
    else if (idle?.seen && effective === '1h' && s.cache.prefix >= idle.minTokens) p.prompt_cache.idle_compacts = true
  }
  if (s.git) p.git = s.git
  return p
}

// ------------------------------------------------------------------ mod

let config: Config = DEFAULTS
/** Whether this load of the mod has read its config yet: until then `config` is only the defaults. */
let configRead = false
/** Where config came from, lowest first: `/g-line settings` names the layer each value is from. */
let layers: Layer[] = []
/** The config files' times and the saved choices when last read. */
let stamp = ''
let startOptions: Record<string, unknown> = {}
let statusRegistered = false
let ttl: '5m' | '1h' | undefined
let idle: IdleCompaction | undefined
let beats = 0
let idleCadence = false
let liveFile: string | undefined
let stateFile: string | undefined
let sessionId: string | undefined
/** The receipt of the main-loop turn that just ended, until its closing line is appended. */
let pending: Promise<Receipt> | undefined
/** The hint line's last text: `1 shell` and the like say background work is running. */
let lastHint = ''
/** The standing hint this session last showed between turns: line 1 keeps to its room while a turn runs. */
let standingHint: string | undefined
/** Whether this turn's first request rebuilt a cold cache. */
let coldThisTurn = false
/** Whether the last account reading failed or ran out of time. */
let accountMissed = false
/** When the account was last read (ms): after a turn it's read again if older than two minutes. */
let accountAt = 0
/** A reading is due within two minutes of a turn, so the account its cache was written under gets confirmed. */
let accountSoon = false
/**
 * Whether hooks.json's commands run on this install: true once a note of
 * theirs was read here in the last two weeks (the store remembers it for every
 * session). Where they run, a compaction arrives as the PostCompact command's
 * note, and the idle watch is only a backstop.
 */
let hooksRun: boolean | undefined
const HOOKS_SEEN = 'hooks-seen'
const HOOKS_SEEN_MS = 14 * 86_400_000

async function hooksSeen($: EngineInterface, store?: StoreSnapshot): Promise<boolean> {
  if (hooksRun === undefined) {
    try {
      const at = Number(await storeRead($, HOOKS_SEEN, store))
      hooksRun = at > 0 && (await nowMs($)) - at <= HOOKS_SEEN_MS
    } catch {
      hooksRun = false
    }
  }
  return hooksRun
}

/** A note one of hooks.json's commands left was just read: they run here. */
async function hooksRan($: EngineInterface): Promise<void> {
  if (hooksRun) return
  hooksRun = true
  await $.store.set(HOOKS_SEEN, await nowMs($)).catch(() => undefined)
}

/** Within six minutes of Claude Code's idle-compaction point for the last real request. */
function nearIdlePoint(now: number): boolean {
  return realReq !== undefined && Math.abs(now - realReq.at - IDLE_COMPACTION_AT) < 6 * 60
}
/** Pulse's 8-second beats so far; the row moves on every `PULSE_BEATS[speed]` of them. */
let pulseBeats = 0
/** Earliest time a resting headline could replace the one on the row. */
let pulseWakeAt = 0
/** Consecutive failures per agent, tool and target. */
const streaks = new Map<string, number>()

const UNREADABLE = JSON.stringify({ schema: 2, state: 'unavailable' })
const STATUS_OFF = JSON.stringify({ schema: 2, state: 'disabled', note: 'The person turned this tool off (/g-line set claude_reads on turns it back on).' })
const BACKGROUND = /\b\d+ (?:shells?|monitors?|tasks?|agents?|workflows?|background)\b/i
/** Columns a receipt leaves for Claude Code's own words on a closing line that reports background work. */
const BACKGROUND_ROOM = 64
/** The settings the details view offers at once; the rest are a key away. */
const QUICK = SETTINGS.filter(setting => ['lines', 'receipt', 'pulse'].includes(setting.key))

async function nowMs($: EngineInterface): Promise<number> {
  return $.clock.now()
}

/**
 * What isn't working, by name: since when, how many times running, and the
 * error's few words. A part of g-line that fails (a command of the person's
 * that exits non-zero, a figure that throws) used to stop without a word; the
 * `/g-line` pane now lists it, and the rest of the beat and the line go on.
 */
const faults = new Map<string, { since: number; count: number; why: string }>()

function fault(name: string, why: unknown, at = 0): number {
  const words = str(String(why instanceof Error ? why.message : why).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' '), 100) ?? 'failed'
  const was = faults.get(name)
  const count = (was?.count ?? 0) + 1
  faults.set(name, { since: was?.since ?? at, count, why: words })
  return count
}

function mended(name: string): void {
  faults.delete(name)
}

/** One step of the beat, by itself: what it throws is noted under its name, and the steps after it still run. */
async function step($: EngineInterface, name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
    mended(name)
  } catch (error) {
    fault(name, error, await nowMs($).catch(() => 0))
  }
}

async function nowSeconds($: EngineInterface): Promise<number> {
  return (await $.clock.now()) / 1000
}

/**
 * The zone this machine keeps its clock in, as the system has it now. Read from
 * the system and not from the process: a laptop that travels changes zone while
 * a session runs, and a `TZ` the session was launched with says where it was
 * started for, not where the machine's clock is. Undefined until read, or where
 * the system doesn't say: then the process's own zone stands in.
 */
let systemZone: string | undefined
/** Whether the system has been asked since this load of the mod: until then the first beat asks. */
let zoneAsked = false

async function readSystemZone($: EngineInterface): Promise<void> {
  zoneAsked = true
  let found: string | undefined
  try {
    noteStarted('time zone (readlink /etc/localtime)')
    const run = await $.process.run(['readlink', '/etc/localtime'], { timeoutMs: 2000 })
    if (run.exitCode === 0) found = zoneNamed(run.stdout)
  } catch {
    // no readlink, or no link: the file below
  }
  if (!found) {
    try {
      found = zoneNamed(String(await $.fs.read('/etc/timezone')))
    } catch {
      // the process's own zone stands in
    }
  }
  if (found === systemZone) return
  systemZone = found
  await update($, tick, n => n + 1).catch(() => undefined)
}

/** Minutes east of UTC at `ms` on this machine's own clock. */
const machineOffset = (ms: number) => zoneOffset(systemZone, ms) ?? -new Date(ms).getTimezoneOffset()

/** Minutes east of UTC at `ms` where the person is: their `tz`, else the machine's zone. */
const offsetAt = (ms: number) => zoneOffset(config.tz, ms) ?? machineOffset(ms)

/** The same for a moment in Unix seconds: each clock time takes the offset of its own moment, so one past a clock change is right. */
const zoneClock: Offset = seconds => offsetAt(seconds * 1000)

/**
 * Whose clock g-line's times are on, where that could be mistaken: `UTC+11`
 * when the person's `tz` isn't the zone this machine's clock is in (a box in
 * Europe read from the Pacific, a laptop carried to another zone), so a time
 * can't be taken for the one on the wall. Nothing otherwise.
 */
const zoneAt = (ms: number) => {
  const mine = config.tz ? zoneOffset(config.tz, ms) : undefined
  return mine !== undefined && mine !== machineOffset(ms) ? utcLabel(mine) : undefined
}

/** The last usage readings sessions on this machine shared for an account. */
let shared: { account: string; limits: unknown } | undefined

/** What the person's `usage_command` last printed, for the account it was read under. */
let fed: { account: string; limits: Limit[] } | undefined
/** The banked resets `usage_command` last printed, for the account it was read under. */
let fedBanked: { account: string; banked: Banked } | undefined
/** What `notices_command` last printed, and when it last ran (ms). */
let notices: Notice[] = []
let noticesAt = 0
/** When the last good list was read (ms), why the last run failed, and the run in flight. */
let noticesGoodAt = 0
let noticesFailure: NoticesFailure | undefined
let noticesRun: Promise<void> | undefined
/** When `usage_command` last ran (ms); it runs about every two minutes. */
let usageAt = 0
/**
 * When this session last got an API response (seconds): the engine's usage
 * figures come from the latest one, so this is when they were observed. Until
 * the first, the engine's figures carry no time and any timed reading wins.
 */
let lastResponseAt: number | undefined

/**
 * The engine's usage figures count as this account's from a response at or
 * after this moment (ms); 0 until an account switch is seen. They are as of
 * the session's last response, which a switch that came while idle leaves on
 * the account before: read under the new name, the old account's window showed
 * on line 1, steered the guard, and was shared with every session on the new one.
 */
let ownSince = 0
/** In-process fence for a request already inside a host dispatch, whose
 * state reads may still see the dispatch's original snapshot. */
let accountEpoch = 0
/** The account is to be read again on the next beat: a reading waits to be shared until it is. */
let accountDue = false

type Figure = { percentUsed: number; resetsAt?: number }

/** One figure read twice: the same percent, and a reset no more than the engine's second or so apart. */
const sameFigure = (a: Figure, b: Figure) => a.percentUsed === b.percentUsed && sameWindow(a.resetsAt, b.resetsAt)

/**
 * The engine's readings as this session's own, or none while they may still be
 * another account's. Each is as new as the session's last response (a main
 * turn's or a re-read's); asking the engine again reads nothing new. After a
 * reload, which forgets that time, a figure the session already held keeps the
 * time it held; any other has none: one the engine had at start is its own, of
 * unknown age.
 */
function ownLimits(list: readonly { kind: string; percentUsed: number; resetsAt?: string }[], held: Snap['rateLimits'], observed: number | undefined): Snap['rateLimits'] {
  if (ownSince && (observed === undefined || observed * 1000 < ownSince)) return []
  return limitsOf(list).map(l => {
    const at = observed ?? held?.find(h => h.kind === l.kind && h.src === 'engine' && sameFigure(h, l))?.at
    return at !== undefined ? { ...l, at } : l
  })
}

/**
 * The account changed under this session: what it knew of the old account's
 * windows says nothing about the new one's. Its readings go, and the engine's
 * figure waits for the next response. Nothing it shared needs taking back:
 * a reading is shared only once the account was read again after it (`shareLimits`).
 */
function forgetReadings(at: number): void {
  accountEpoch += 1
  ownSince = at
  activityGeneration += 1
  lastResponseAt = undefined
  shared = undefined
  fed = undefined
  fedBanked = undefined
  usageAt = 0
  steadyWindows = undefined
  verdict = { active: {}, rules: [] }
}

/** This session's reading with what other sessions on the same account last shared, and `usage_command` printed. */
function withShared(account: string | null | undefined, own: Snap['rateLimits'], now: number): Snap['rateLimits'] {
  if (!config.accountCommand || !account) return own
  const key = accountKey(account)
  let out = own
  if (shared && shared.account === key) out = mergeLimits(out, shared.limits, now)
  if (config.usageCommand && fed && fed.account === key) out = mergeLimits(out, fed.limits, now)
  return out
}

const USAGE_REFRESH_MS = 120_000

/**
 * Runs the person's `usage_command` about every two minutes, only with an
 * `account_command` and a known account: it can say what another machine spent.
 * Output that isn't the JSON, or a failure, leaves the readings alone; a good
 * one merges like a shared reading, so it raises a figure and never lowers it.
 */
async function refreshUsage($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const command = config.usageCommand
  if (!command || !config.accountCommand) return
  const now = await nowMs($)
  if (now - usageAt < USAGE_REFRESH_MS) return
  usageAt = now
  try {
    const started = await read($, snap)
    const account = started.account
    if (!account) {
      usageAt = 0
      return
    }
    const key = accountKey(account)
    const subject = started.accountSubject ?? accountIdentity(account).toLowerCase()
    // With `usage_shared`, a run another session on this account made in the last two minutes is this one's too.
    const copy = config.usageShared ? await sharedUsage($, key, subject, command, now, store) : undefined
    const stdout = copy ?? await runUsage($, command)
    if (stdout === undefined) return
    // The account changed while the command ran: its figures are for the one before.
    if ((await read($, snap)).accountGeneration !== started.accountGeneration || (await read($, snap)).account !== account) {
      usageAt = 0
      return
    }
    // This session's own run, for the others on the account (`usage_shared`): published only now it's known to be this account's.
    if (config.usageShared && copy === undefined && stdout.length <= 4000) {
      await $.store.set(`${USAGE_SHARED}${key}`, { subject, at: now, command: command.join('\u0000'), line: stdout }).catch(() => undefined)
    }
    // A good run that names no banked resets clears the last count: it may have been used.
    const banked = parseBanked(stdout)
    fedBanked = banked ? { account: key, banked } : undefined
    const limits = parseUsage(stdout, Math.floor(now / 1000))
    if (!limits) return
    const at = (await nowMs($)) / 1000
    fed = { account: key, limits: mergeLimits(fed?.account === key ? fed.limits : [], limits, at) }
    await update($, snap, x => {
      if (x.accountGeneration !== started.accountGeneration || x.account !== account) return x
      const merged = mergeLimits(x.rateLimits, limits, at)
      return { ...x, rateLimits: merged, peaks: peaksOf(x, merged) }
    })
  } catch (error) {
    // the command failed or ran out of time: the readings stand
    await commandFailed($, 'usage_command', error)
  }
}

/** Runs the `usage_command`: its first line, or undefined when it failed. */
async function runUsage($: EngineInterface, command: string[]): Promise<string | undefined> {
  noteStarted('your usage_command')
  const run = await $.process.run(command, { timeoutMs: 5000 })
  if (run.exitCode !== 0) {
    await commandFailed($, 'usage_command', `exit ${run.exitCode}`)
    return undefined
  }
  mended('usage_command')
  return run.stdout.split('\n')[0] ?? ''
}

/** Where a shared run of the `usage_command` is kept, per account: one session runs it, the others read its line. */
const USAGE_SHARED = 'usage-run:v2:'

/**
 * The line another session's run of the same command printed for this
 * account, under two minutes old; undefined when there is none, so this
 * session runs it. Opt-in (`usage_shared`): a command whose answer depends on
 * where it runs (its directory, its environment) mustn't stand in for another
 * session's. Sessions share a store only within one Claude Code config dir.
 */
async function sharedUsage($: EngineInterface, key: string, subject: string, command: string[], now: number, store?: StoreSnapshot): Promise<string | undefined> {
  try {
    const copy = (await storeRead($, `${USAGE_SHARED}${key}`, store)) as { subject?: unknown; at?: unknown; command?: unknown; line?: unknown } | undefined
    if (!copy || copy.subject !== subject || typeof copy.at !== 'number' || !Number.isFinite(copy.at) || typeof copy.line !== 'string' || copy.command !== command.join('\u0000')) return undefined
    if (now - copy.at >= 115_000 || copy.at > now + 5_000) return undefined
    noteStarted('your usage_command (another session\'s run, shared)')
    // Another session's good run of the same command: the command works.
    mended('usage_command')
    return copy.line
  } catch {
    return undefined
  }
}

const NOTICES_SEEN = 'notices-seen'

/**
 * Runs the person's `notices_command` every `notices_interval_minutes`, off the
 * drawing path, with a 5-second limit. Output that isn't the JSON, or a
 * failure, means no notices. Each warn or urgent notice then shows once as a
 * toast; when each last showed is kept in the plugin store, so sessions on one
 * machine don't repeat each other.
 */
async function refreshNotices($: EngineInterface): Promise<void> {
  // One run at a time: the timer, `/g-line notices` and the pane's Refresh share it, so a notice toasts once.
  if (noticesRun) return noticesRun
  noticesRun = runNotices($).finally(() => { noticesRun = undefined })
  return noticesRun
}

async function runNotices($: EngineInterface): Promise<void> {
  const command = config.noticesCommand
  if (!command) {
    notices = []
    noticesFailure = undefined
    return
  }
  const now = await nowMs($)
  if (noticesAt && now - noticesAt < config.noticesIntervalMinutes * 60_000) return
  noticesAt = now
  try {
    let failure: NoticesFailure | undefined
    let got: Notice[] | undefined
    try {
      noteStarted('your notices_command')
      const run = await $.process.run(command, { timeoutMs: 5000 })
      failure = runFailure(run)
      if (!failure) {
        const read = readNotices(run.stdout, Math.floor(now / 1000))
        failure = read.failure
        got = read.notices
      }
    } catch (error) {
      failure = runFailure(error)
    }
    noticesFailure = failure
    if (got) {
      notices = got
      noticesGoodAt = now
    } else if (!keepsLast(noticesGoodAt, now, config.noticesIntervalMinutes)) {
      // The last good list is kept for two intervals; past that, no notices.
      notices = []
    }
    if (got) await toastNotices($, got, now)
  } finally {
    await update($, tick, n => n + 1).catch(() => undefined)
  }
}

/** One toast for the run's due notices: the most severe, and how many more. */
async function toastNotices($: EngineInterface, list: Notice[], now: number): Promise<void> {
  try {
    let seen: NoticeSeen = {}
    try {
      const held = await $.store.get(NOTICES_SEEN)
      if (held && typeof held === 'object') seen = held as NoticeSeen
    } catch {
      // nothing shown yet
    }
    const due = toastsDue(list, seen, now, config.noticesRepeatHours)
    if (!due.length || !config.toasts || (await read($, hidden))) return
    const next: NoticeSeen = {}
    for (const n of list) if (seen[n.id] !== undefined) next[n.id] = seen[n.id] as number
    for (const n of due) next[n.id] = now
    const text = toastFor(due)
    if (text) $.ui.toast(text, { timeoutMs: toastMs(text, 8000) })
    await $.store.set(NOTICES_SEEN, next)
  } catch {
    // the marker still shows
  }
}

/** The notices in force now. */
async function noticesNow($: EngineInterface): Promise<Notice[]> {
  return inForce(notices, await nowSeconds($))
}

/**
 * Shares this session's usage readings with the other sessions on this machine
 * on the same account, and takes theirs: an idle terminal reads what a busy one
 * on the same account just spent. Only with an account reading, so two
 * accounts never mix.
 */
const limitsWriter = Math.random().toString(36).slice(2)
let sharingLimits = false

async function shareLimits($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  if (sharingLimits) return
  sharingLimits = true
  try {
    await shareLimitsOnce($, store)
  } finally {
    sharingLimits = false
  }
}

async function shareLimitsOnce($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const s = await read($, snap)
  if (!config.accountCommand || !s.account || !sessionId) return
  try {
    const key = accountKey(s.account)
    const subject = s.accountSubject ?? accountIdentity(s.account).toLowerCase()
    const prefix = `${LIMITS_PREFIX}${key}:`
    const writer = `${prefix}${sessionId}:${limitsWriter}`
    const rows = (await storeEntries($, key => key.startsWith(prefix), store)).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    const now = (await nowMs($)) / 1000
    let stored: unknown
    let theirs: Limit[] = []
    for (const { key: slot, value } of rows) {
      const row = value as { subject?: unknown; limits?: unknown } | undefined
      if (row?.subject !== subject) continue
      if (slot === writer) stored = row.limits
      else theirs = mergeLimits(theirs, relayed(row.limits), now)
    }
    let merged: Limit[] | undefined
    await update($, snap, x => {
      if (x.accountGeneration !== s.accountGeneration || x.account !== s.account) return x
      merged = mergeLimits(x.rateLimits, theirs, now)
      return { ...x, rateLimits: merged, peaks: peaksOf(x, merged) }
    })
    if (!merged || (await read($, snap)).accountGeneration !== s.accountGeneration) return
    shared = { account: key, limits: theirs }
    // A reading is the account's it was taken under, and that is known only once the account has been
    // read again after it: an account manager can switch accounts under a running turn, and its
    // responses then carry the new account's windows while this session still holds the old name.
    // Written under that name, they stood there for every session on the old account. So a reading
    // newer than the last account reading waits, and that reading is asked for (two minutes on at most).
    if (lastResponseAt !== undefined && lastResponseAt * 1000 > accountAt) {
      if ((await nowMs($)) - accountAt > 120_000) accountDue = true
      return
    }
    // Written only when it says something the store doesn't: thirty idle sessions on one account
    // each rewrote the same readings every beat.
    // The store keeps where each reading was taken (an engine or a command), not who passed it on.
    // Each module load owns its row. A delayed writer can neither overwrite
    // a peer nor turn a relayed reading into a new observation.
    const origin = merged.filter(l => l.src !== 'shared')
    if (origin.length && !sameLimits(origin, stored)) {
      await $.store.set(writer, { subject, at: await nowMs($), limits: origin })
    }
  } catch {
    // the store is busy: this session's own reading stands
  }
}

function limitsOf(list: readonly { kind: string; percentUsed: number; resetsAt?: string }[]): NonNullable<Snap['rateLimits']> {
  return list.map(l => ({ kind: l.kind, percentUsed: l.percentUsed,
    resetsAt: l.resetsAt ? Math.floor(Date.parse(l.resetsAt) / 1000) : undefined, src: 'engine' as const }))
}

/**
 * Readings the store holds, as this session holds them: one an engine read is
 * `shared` here (this session's own wins a tie, so it keeps its own name). Its
 * time stays the one it was read at.
 */
function relayed(list: unknown): unknown {
  return Array.isArray(list)
    ? list.map(l => {
      if (!l || typeof l !== 'object') return l
      const src = (l as { src?: unknown }).src
      // Written before 0.31, with no source: still another session's reading, never this one's own.
      return src === 'engine' || src === undefined ? { ...l, src: 'shared' } : l
    })
    : list
}

/** The highest percent each window has reached, so a reset can say what it freed. */
function peaksOf(s: Snap, limits: Snap['rateLimits']): Snap['peaks'] {
  const peaks = { ...(s.peaks ?? {}) }
  for (const l of limits ?? []) {
    if ((l.kind === 'five_hour' || l.kind === 'seven_day') && l.resetsAt) {
      const key = `${l.kind}:${l.resetsAt}`
      peaks[key] = Math.max(peaks[key] ?? 0, l.percentUsed)
    }
  }
  return peaks
}

/**
 * The cache once the engine's context count falls below half the last
 * request's prefix with no request since: a compaction replaced the
 * conversation, whether or not its PostCompact note was read yet.
 */
function shrunk(cache: Snap['cache'], context: number | undefined): Snap['cache'] {
  if (!cache || context === undefined || context <= 0 || cache.compactedTo) return cache
  return context < cache.prefix / 2 ? { ...cache, compactedTo: context } : cache
}

/** Marks the cached conversation replaced by a compaction, `after` tokens when known, and by whom when known. */
async function markCompacted($: EngineInterface, after?: number, by?: 'claude' | 'g-line'): Promise<void> {
  await update($, snap, s => (s.cache
    ? { ...s, cache: { ...s.cache, compactedTo: after ?? s.cache.compactedTo ?? 0, ...(by ? { compactedBy: by } : {}) } }
    : s))
}

/**
 * A compaction that stood, in the day's tally, the forecast, the cache and,
 * when it came during the live turn, that turn's receipt; `say` toasts it.
 */
async function noteCompaction($: EngineInterface, c: { at: number; trigger: string; before?: number; after?: number }, say: boolean,
  by?: 'claude' | 'g-line'): Promise<void> {
  await update($, totals, t => ({ ...t, compactions: [...t.compactions, c].slice(-20), growth: [] }))
  await update($, outlook, () => null)
  await markCompacted($, c.after, by)
  // The note's second is whole: a second's slack for a compaction as the turn began.
  await update($, turnNow, live => (live && c.at >= live.startAt - 1000 ? { ...live, compacted: { before: c.before, after: c.after } } : live))
  if (say) await toast($, compactionText(c), 8000)
}

/**
 * A compaction where hooks.json's commands don't run (hooks switched off),
 * found from Claude Code's own figures for the context, never the
 * conversation itself. The engine's own count of the context as it now stands
 * (`breakdown`) settles it: under half of what was cached is a compaction, and
 * an empty conversation is one emptied, not compacted. Where no count answers,
 * the context figure does: one that fell under half, or went (a compaction
 * clears it until the next response), with no request since. With nobody having
 * typed a command that replaces the conversation (`/clear`, `/compact`,
 * `/rewind`), it is Claude Code's idle compaction, seen on this account: line 2
 * shows the summary's size. True when it found one.
 *
 * Until 0.31 it counted the conversation's messages, which reads the whole
 * transcript (several megabytes for a large one), and is why the plugin
 * catalogue said g-line reads it.
 */
async function watchIdle($: EngineInterface): Promise<boolean> {
  const cache = (await read($, snap))?.cache
  if (!cache?.cached || cache.restored || cache.compactedTo !== undefined || compactingIdle) return false
  const now = await nowSeconds($)
  if (now - cache.lastAt < 60 || (await read($, turnNow)) !== null) return false
  const tokens = (await $.session.usage()).context.tokens
  let counted: number | undefined
  try {
    counted = (await $.session.usage({ breakdown: 'summary' })).context.breakdown?.totalTokens
  } catch {
    counted = undefined
  }
  const fell = (n: number | undefined) => n !== undefined && n < cache.prefix / 2
  if (counted !== undefined ? !fell(counted) : !(tokens === undefined || fell(tokens))) return false
  const size = fell(tokens) ? tokens : counted !== undefined && counted > 0 ? counted : undefined
  // An emptied conversation (`/clear`), or a command that replaced it since its last request, is the person's own.
  if (counted !== 0 && replacedAt < cache.lastAt) {
    await noteCompaction($, { at: now * 1000, trigger: 'idle', before: cache.prefix, after: size }, true, 'claude')
    await idleCompactionSeen($)
  } else await markCompacted($, size)
  await measure($).catch(() => undefined)
  return true
}

/**
 * Where hooks.json's PreCompact and PostCompact commands meet the module: the
 * one way g-line defers and sees a compaction. Command hooks run beneath every
 * hooks module, so no plugin seated above passes them over (the managed
 * `cc-plugin-sec-default` passes `session.compact` over user plugins, and
 * Claude Code says so of each hook it skips). `hold/<session>`
 * holds the Unix second until which keep-warm holds the cache: while it's in
 * the future the PreCompact command defers Claude Code's automatic compaction
 * (`{"decision":"block"}`) and leaves `hold/<session>.deferred`.
 * `compacted/<session>.json` is the PostCompact command's note of a
 * compaction: when and by which trigger.
 */
const HOLD_DIR = '.cache/g-line/hold'
const COMPACTED_DIR = '.cache/g-line/compacted'
/** The second the hold file says now, when this session wrote one. */
let holdUntil = 0
/** The latest second any hold of this idle stretch named: past Claude Code's idle-compaction point, the stretch deferred it. */
let heldThrough: number | undefined
/** Where Claude Code compacts the conversation on its own (tokens), as its last context count said; unknown until one. */
let autoCompactAt: number | undefined
/** Claude Code's idle compaction was deferred this stretch, and said. */
let deferredSaid = false
/** The last real request of the main conversation: when it started and how long its answer took (seconds). */
let realReq: { at: number; answered: number } | undefined

async function homeFile($: EngineInterface, dir: string, name: string): Promise<string | undefined> {
  const home = await $.env.get('HOME')
  return home && sessionId && /^[A-Za-z0-9_.-]+$/.test(sessionId) ? `${home}/${dir}/${name}` : undefined
}

/**
 * Keep-warm holds the cache, or lets go of it. Holding, the hold file is kept
 * two minutes ahead; let go (re-reads out, a turn started, keep-warm off), it's
 * removed, so Claude Code's idle compaction is its own again.
 */
async function holdCache($: EngineInterface, on: boolean, now: number): Promise<void> {
  holding = on
  const path = await homeFile($, HOLD_DIR, sessionId ?? '')
  if (!path) return
  try {
    if (on && holdUntil - now < 60) {
      // Whole seconds: the PreCompact command compares them with `date +%s`.
      noteStarted('keep-warm hold file')
      await $.fs.write(path, `${Math.floor(now) + 120}\n`)
      holdUntil = Math.floor(now) + 120
      heldThrough = Math.max(heldThrough ?? 0, holdUntil)
    } else if (!on && holdUntil) {
      holdUntil = 0
      noteStarted('keep-warm hold file')
      await $.process.run(['rm', '-f', path], { timeoutMs: 2000 })
      // The deferral's mark goes with the hold: left behind, the next stretch's hold said "deferred" before anything was.
      await $.process.run(['rm', '-f', `${path}.deferred`], { timeoutMs: 2000 })
    }
  } catch {
    // unwritable home: Claude Code compacts as it would without keep-warm
  }
}

/**
 * No hold from this session stands, whatever it remembers of one: a reload of
 * the mod forgets `holding` while the file it wrote is good for two more
 * minutes, and a turn that begins then may need Claude Code's own compaction.
 * Run as a turn starts and as a session does.
 */
async function dropHold($: EngineInterface): Promise<void> {
  holding = false
  holdUntil = 0
  const path = await homeFile($, HOLD_DIR, sessionId ?? '')
  if (!path) return
  noteStarted('keep-warm hold file')
  await $.process.run(['rm', '-f', path], { timeoutMs: 2000 }).catch(() => undefined)
  await $.process.run(['rm', '-f', `${path}.deferred`], { timeoutMs: 2000 }).catch(() => undefined)
}

/**
 * Claude Code's own idle compaction for this conversation, while it may still
 * act on it: an hour-long cache at or above its size since a real request, on
 * an account not known to go without it. `idle` counts from that request (a
 * re-read doesn't move Claude Code's clock), `until` is when it would have come.
 */
function nativeOf(c: NonNullable<Snap['cache']>, ttlNow: '5m' | '1h', now: number): { idle: number; until: number } | undefined {
  if (!idle || idle.seen === false || ttlNow !== '1h' || c.compactedTo !== undefined || !realReq || c.prefix < idle.minTokens) return undefined
  return { idle: now - realReq.at, until: idleCompactionDue(realReq.answered) }
}

/** Which stage a held conversation is in, for the pane and `/g-line guard why`. */
function stageWhy(k: KeepWarm, due: { code: WarmCode; why: string }, handedFor: number): string {
  const kept = `kept warm ${warmed}/${k.max}`
  if (handedFor > 0 && OUT_OF_REREADS.includes(due.code)) {
    return `${kept}, handed to Claude Code: its own idle compaction comes at about ${Math.round(IDLE_COMPACTION_AT / 60)}m idle; g-line compacts if it doesn't (${due.why})`
  }
  if (holding) return `${kept}, Claude Code's idle compaction deferred while keep-warm holds the cache (${due.why})`
  return due.why
}

/**
 * The compaction hooks.json's commands saw: a PostCompact note newer than the
 * last request, and a deferral the PreCompact command made. Read every beat
 * and before each main-loop request, so a compaction mid-turn reaches that
 * turn's receipt with the size it had before.
 */
async function watchCompaction($: EngineInterface): Promise<void> {
  const deferred = await homeFile($, HOLD_DIR, `${sessionId}.deferred`)
  if (deferred && holdUntil && !deferredSaid) {
    try {
      await $.fs.read(deferred)
      deferredSaid = true
      noteStarted('keep-warm hold file')
      await $.process.run(['rm', '-f', deferred], { timeoutMs: 2000 }).catch(() => undefined)
      await toast($, `◆ Claude Code's idle compaction deferred · keep-warm holds the cache (kept warm ${warmed}/${config.guard.keepWarm?.max ?? 0})`, 8000)
      await update($, tick, n => n + 1)
    } catch {
      // none
    }
  }
  const path = await homeFile($, COMPACTED_DIR, `${sessionId}.json`)
  if (!path) return
  let note: { at?: unknown; trigger?: unknown }
  try {
    note = JSON.parse(String(await $.fs.read(path))) as { at?: unknown; trigger?: unknown }
  } catch {
    return
  }
  noteStarted('compaction notes (~/.cache/g-line/compacted)')
  await $.process.run(['rm', '-f', path], { timeoutMs: 2000 }).catch(() => undefined)
  await hooksRan($)
  const cache = (await read($, snap)).cache
  const at = Number(note.at)
  // Keep-warm's own compaction notes itself (`compactIdle`).
  // The note's second is whole (`date +%s`), the request's isn't.
  if (!cache?.cached || cache.compactedTo !== undefined || !(at >= Math.floor(cache.lastAt)) || compactingIdle) return
  let size: number | undefined
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    const t = usage.context.tokens
    const counted = usage.context.breakdown?.totalTokens
    size = t !== undefined && t < cache.prefix / 2 ? t : counted !== undefined && counted > 0 && counted < cache.prefix / 2 ? counted : undefined
  } catch {
    // the size stays unknown
  }
  // Automatic and nobody's command since: Claude Code's, mid-turn or, with no turn running, its idle compaction.
  // Otherwise the person's `/compact`.
  const auto = note.trigger === 'auto' && replacedAt < cache.lastAt
  const idleNow = auto && (await read($, turnNow)) === null
  const c = { at: at * 1000, trigger: idleNow ? 'idle' : auto ? 'auto' : 'manual', before: cache.prefix, after: size }
  await noteCompaction($, c, true, auto ? 'claude' : undefined)
  if (idleNow) await idleCompactionSeen($)
  await measure($).catch(() => undefined)
}

async function measure($: EngineInterface): Promise<void> {
  const began = await read($, snap)
  const observed = lastResponseAt
  const usage = await $.session.usage()
  const seconds = await nowSeconds($)
  await update($, snap, s => {
    if (s.accountGeneration !== began.accountGeneration) return s
    const limits = withShared(s.account, ownLimits(usage.rateLimits, s.rateLimits, observed), seconds)
    return {
    ...s,
    startedAt: usage.startedAt,
    context: { tokens: usage.context.tokens, window: usage.context.window, percent: usage.context.percent },
    rateLimits: limits,
    costUsd: usage.cost?.usd,
    peaks: peaksOf(s, limits),
    cache: shrunk(s.cache, usage.context.tokens),
    }
  })
}

/** The branch. `asked`: for the pane the person opened, which shows it whether or not the lines do. */
async function refreshGit($: EngineInterface, asked = false): Promise<void> {
  if (!asked && !layoutHas('git')) return
  try {
    noteStarted('git status')
    const run = await $.process.run(
      ['git', '--no-optional-locks', 'status', '--porcelain=v1', '--branch', '--untracked-files=no'],
      { timeoutMs: 2000 })
    if (run.exitCode !== 0) {
      await update($, snap, s => ({ ...s, git: null }))
      return
    }
    const [head = '', ...rest] = run.stdout.split('\n')
    const name = head.replace(/^## /, '').replace(/^No commits yet on /, '').split('...')[0]?.split(' ')[0]
    const branch = name === 'HEAD' ? 'detached' : str(name, 40)
    await update($, snap, s => ({ ...s, git: { branch, dirty: rest.some(line => line.trim()) } }))
  } catch {
    // no git, or too slow: keep the last reading
  }
}

/**
 * The account line, read again every ten minutes. A command that answers says
 * what is now known, an empty line included; one that fails or runs past its
 * time on a loaded box says nothing, so the last reading stays and the next
 * try comes a minute later.
 */
async function refreshAccount($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  // One reading at a time: the beat, a turn's start and its end may all ask in the same moment.
  if (accountRun) return accountRun
  accountRun = readAccount($, store).finally(() => { accountRun = undefined })
  return accountRun
}

/** The account reading in flight, if one is. */
let accountRun: Promise<void> | undefined

async function readAccount($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const command = config.accountCommand
  if (!command) return
  try {
    noteStarted('your account_command')
    const run = await $.process.run(command, { timeoutMs: 5000 })
    accountMissed = run.exitCode !== 0
    if (accountMissed) {
      await commandFailed($, 'account_command', `exit ${run.exitCode}`)
      return
    }
    mended('account_command')
    const confirmedAt = accountAt
    const observedAt = await nowMs($)
    // A command that colours its output still names the account: the escapes go, the words stay.
    // Read as it came, a coloured line was no account at all, and nothing said so.
    const raw = run.stdout.split('\n')[0] ?? ''
    const line = raw.length <= 4096 ? str(clean(raw, 4096), 4096) : undefined
    accountMissed = !line
    const was = await read($, snap)
    const before = was.account || was.knownAccount
    // Another account: caches are kept per organization, so the cache this
    // session counted on isn't the new account's. Count it cold, but only a
    // cache written before the old account's last confirmed reading: one
    // written since may already be the new account's (the switch came while
    // idle and the turn after it ran on the new one before this reading).
    // Compared with the last account named, so a reading that named none between two accounts can't
    // carry the first one's figures over to the second.
    const subject = line ? accountIdentity(line).toLowerCase() : null
    const moved = !!before && !!line && accountIdentity(before).toLowerCase() !== subject
    const cold = (c: Snap['cache']) => moved && !!c?.cached && c.lastAt * 1000 <= confirmedAt
    const changed = !!before && (was.accountSubject ?? (was.account ? accountIdentity(was.account).toLowerCase() : null)) !== subject
    if (moved || changed) forgetReadings(observedAt)
    else ownSince = was.accountChangedAt ?? ownSince
    await update($, snap, s => ({ ...s, account: line ?? null, accountSubject: subject, accountConfirmedAt: line ? observedAt : 0, ...(line ? { knownAccount: line } : {}),
      ...(moved || changed ? { rateLimits: [], peaks: {}, accountGeneration: (s.accountGeneration ?? 0) + 1, accountChangedAt: observedAt } : {}),
      cache: cold(s.cache) && s.cache ? { ...s.cache, accountChanged: true } : s.cache }))
    accountAt = line ? observedAt : 0
    if (cold((await read($, snap)).cache)) {
      await toast($, '◆ account changed · the next turn starts a new cache', 10_000)
    }
    await sayUngrouped($, line, store)
  } catch (error) {
    accountMissed = true
    await commandFailed($, 'account_command', error)
  }
}

/**
 * A command of the person's failed: noted for the pane, and said once it has
 * failed three times running. Until 0.29 nothing said so, while every figure
 * and rule that needs the account or the usage it reads stood still.
 */
async function commandFailed($: EngineInterface, name: 'account_command' | 'usage_command', why: unknown): Promise<void> {
  const count = fault(name, why, await nowMs($).catch(() => 0))
  if (count !== 3) return
  const lost = name === 'account_command'
    ? 'the account on line 2, rules and groups that name accounts, and usage shared between sessions wait for it'
    : 'usage spent on other machines is not counted until it answers'
  await toast($, `g-line: ${name} failed 3 times (${faults.get(name)?.why ?? 'failed'}) · ${lost} · /g-line lists what isn't working`, 12_000)
}

/**
 * An account in none of the person's groups falls under the rules written for
 * `other`: said once per account on this machine, so a seat nobody listed
 * isn't held, or left unprotected, by rules the person thought were for
 * someone else.
 */
async function sayUngrouped($: EngineInterface, line: string | undefined, store?: StoreSnapshot): Promise<void> {
  if (!line || !config.guard.on || !config.guard.groups?.length) return
  if (groupOf(config.guard.groups, line)?.name !== 'other') return
  if (!config.guard.rules.some(rule => rule.groups?.includes('other'))) return
  if (!(await firstAcrossSessions($, `ungrouped:${accountKey(line)}`, store))) return
  if (await read($, hidden)) return
  tell($, `◆ guard · ${accountIdentity(line)} is in none of your groups: the rules for "other" apply to it · add it to a group in config.json to change that`, 12_000)
}

function optionsAt(seconds: number): Options {
  const zone = zoneAt(seconds * 1000)
  return { now: seconds, preset: config.preset, segments: config.segments, icons: config.icons,
    utcOffsetMinutes: zoneClock, ...(zone ? { zone } : {}) }
}

/** A heads-up that reaches you in another app, or a toast when no channel takes it. */
async function heads($: EngineInterface, text: string, title: string, notify: boolean): Promise<void> {
  if (await read($, hidden)) return
  if (notify) {
    try {
      if ((await $.ui.notify(text, { title })).isSent) return
    } catch {
      // a hook refused it, or the write failed: fall back to the toast
    }
  }
  await toast($, text, 12_000)
}

/** When each unasked toast was last shown, by its text: the same heads-up within ten minutes is no news. */
const toastedAt = new Map<string, number>()

/**
 * A heads-up g-line raises on its own: a terminal toast, unless toasts are off
 * or `/g-line off` hid the mod, shown about as long as it takes to read
 * (`toastMs`) and not again within ten minutes.
 */
async function toast($: EngineInterface, text: string, timeoutMs: number): Promise<void> {
  if (!config.toasts || (await read($, hidden))) return
  const at = await nowMs($)
  const last = toastedAt.get(text)
  if (last !== undefined && at - last < 10 * 60_000) return
  toastedAt.set(text, at)
  if (toastedAt.size > 100) toastedAt.delete(toastedAt.keys().next().value as string)
  $.ui.toast(text, { timeoutMs: toastMs(text, timeoutMs) })
}

/** The answer to something the person asked (a command, a key): always shown, for as long as it takes to read. */
function tell($: EngineInterface, text: string, timeoutMs = 4000): void {
  $.ui.toast(text, { timeoutMs: toastMs(text, timeoutMs) })
}

/** Puts a command in the prompt box for Tab to take, unless the mod is hidden. */
async function suggest($: EngineInterface, text: string): Promise<void> {
  if (!(await read($, hidden))) await $.prompt.suggest({ text }).catch(() => undefined)
}

/** Ids this load of the mod has handled: checked and marked in one step, before anything is awaited. */
const handled = new Set<string>()

/**
 * Marks an id as handled; true the first time. The beat and `session.measure`
 * both ask: with the check and the mark an await apart, two askers each heard
 * "first" and the same heads-up went out twice.
 */
async function once($: EngineInterface, id: string): Promise<boolean> {
  if (handled.has(id)) return false
  handled.add(id)
  if (handled.size > 400) handled.delete(handled.values().next().value as string)
  if ((await read($, seen)).includes(id)) return false
  await update($, seen, list => (list.includes(id) ? list : [...list, id].slice(-100)))
  return true
}

/** True the first time any session asks about `key`; the store keeps it across sessions. */
async function firstAcrossSessions($: EngineInterface, key: string, store?: StoreSnapshot): Promise<boolean> {
  try {
    if ((await storeRead($, key, store)) !== undefined) return false
    await $.store.set(key, Math.floor(await nowSeconds($)))
    return true
  } catch {
    return true
  }
}

async function nudge($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const seconds = await nowSeconds($)
  const s = await read($, snap)
  const p = payload(s, seconds, ttl, idle)
  for (const alert of alerts(p, optionsAt(seconds))) {
    if (!(await once($, alert.id))) continue
    if (alert.id.startsWith('cache:')) {
      await heads($, alert.text, 'Prompt cache', config.notify.cache)
      continue
    }
    // The coach speaks once per 5-hour window across every session, so a new
    // session in a hot window doesn't name the same command again. Its words
    // are the heads-up: nothing goes in the prompt box, where it would stay
    // long after the window had cooled.
    const advice = config.coach && alert.id.startsWith('five_hour:') && (await firstAcrossSessions($, `coach:${alert.id}`, store))
      ? coach('five_hour', p.rate_limits?.five_hour, seconds, s.effort, zoneClock) : undefined
    await toast($, advice ? advice.text : alert.text, 15_000)
  }
  // A window that reset while you were near or at its limit.
  for (const [key, peak] of Object.entries(s.peaks ?? {})) {
    const [kind, at] = key.split(':')
    const resetAt = Number(at)
    if (!Number.isFinite(resetAt) || resetAt > seconds || seconds - resetAt > 6 * 3600) continue
    if (peak < config.resetThreshold || !(await once($, `reset:${key}`))) continue
    const name = kind === 'five_hour' ? '5-hour' : 'weekly'
    await heads($, `Your ${name} usage window has reset. You'd reached ${pct(peak)} of it.`, 'Usage window reset', config.notify.reset)
  }
}

/**
 * Whether Claude Code's settings name a `statusLine` command: only such a
 * command reads the live marker. Read at the start and each minute.
 * Unknown counts as named, so a command that might read the marker is never
 * left drawing the same figures twice.
 */
let statusLineSet = true

async function readStatusLine($: EngineInterface): Promise<void> {
  const settings = await settingsNow($)
  statusLineSet = settings === null || Boolean(settings.statusLine)
}

/**
 * Tells any status line command configured in this session (an older
 * glanceline, a team's own) that the mod draws these figures, so they never
 * show twice: such a command reads the file named after its session id and
 * steps aside while it is under a minute old. Nothing else is in it.
 *
 * Written only while a `statusLine` is configured (0.33.2). With none, nothing
 * reads it, and every write of a mod's file is checked by Claude Code first:
 * one 11-byte write every 15 s cost an idle session about 4% of a CPU.
 */
async function markLive($: EngineInterface): Promise<void> {
  if (!liveFile || !statusLineSet) return
  try {
    noteStarted('live marker file')
    await $.fs.write(liveFile, `${Math.floor(await nowSeconds($))}\n`)
  } catch {
    // unwritable home: such a command keeps drawing, which is only redundant
  }
}

async function setupLive($: EngineInterface): Promise<void> {
  try {
    const home = await $.env.get('HOME')
    const id = await $.session.id()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return
    if (sessionId !== id) {
      idleCadence = false
      // Another conversation has a total of its own.
      booked = undefined
    }
    sessionId = id
    if (!home) return
    liveFile = `${home}/${LIVE_DIR}/${id}`
    stateFile = config.exportState ? `${home}/${STATE_DIR}/${id}.json` : undefined
    exported = undefined
    await markLive($)
    // Forget sessions that ended more than a day ago.
    noteStarted('old live and state files cleared')
    await $.process.run(['find', `${home}/${LIVE_DIR}`, '-type', 'f', '-mmin', '+1440', '-delete'], { timeoutMs: 2000 })
    if (stateFile) await $.process.run(['find', `${home}/${STATE_DIR}`, '-type', 'f', '-mmin', '+1440', '-delete'], { timeoutMs: 2000 })
  } catch {
    // best effort
  }
}

/** A window's percent used while its reading is current; undefined when it's old, untimed or past its reset. */
function currentPercent(w: Window | undefined, seconds: number): number | undefined {
  return w?.used_percentage !== undefined && standing(w, seconds).state === 'current' ? w.used_percentage : undefined
}

/** A window's last reading with where it stands, for the exported state. */
function windowState(w: Window | undefined, seconds: number): Record<string, unknown> | undefined {
  if (w?.used_percentage === undefined) return undefined
  const st = standing(w, seconds)
  return { standing: st.state, lastReading: w.used_percentage, ...(w.source ? { source: w.source } : {}),
    ...(w.observed_at !== undefined ? { observedAt: w.observed_at } : {}), ...(st.age !== undefined ? { ageSeconds: Math.round(st.age) } : {}) }
}

/** The state file last written: where, its figures (less the times that move on every beat) and when (s). */
let exported: { path: string; figures: string; at: number } | undefined
/** How long an unchanged state file stands before it is written again, so a bar still sees `updatedAt` move (s). */
const EXPORT_REFRESH_S = 300

/**
 * The figures as JSON for tmux, sketchybar and other bars, when `export_state` is on.
 * Written when a figure changes, and otherwise every five minutes (0.33.2): until
 * then every 15-second beat rewrote the same figures with a new `updatedAt`.
 */
async function exportState($: EngineInterface): Promise<void> {
  if (!stateFile) return
  try {
    const seconds = await nowSeconds($)
    const s = await read($, snap)
    const p = payload(s, seconds, ttl, idle)
    const active = (await read($, agents)).filter(row => isActive(row.status)).length
    const body = {
      updatedAt: Math.floor(seconds), line: joined(inline(p, optionsAt(seconds))),
      model: p.model?.display_name, context: p.context_window?.used_percentage,
      // A figure only while current; the last reading, its age and source beside it, so a bar can't show an old one as now.
      fiveHour: currentPercent(p.rate_limits?.five_hour, seconds), sevenDay: currentPercent(p.rate_limits?.seven_day, seconds),
      windows: { five_hour: windowState(p.rate_limits?.five_hour, seconds), seven_day: windowState(p.rate_limits?.seven_day, seconds) },
      cache: p.prompt_cache ? { warm: p.prompt_cache.warm, expiresAt: p.prompt_cache.expires_at } : undefined,
      agents: active, cost: s.costUsd,
    }
    const path = stateFile
    const figures = JSON.stringify(body, (key, value) => (key === 'updatedAt' || key === 'ageSeconds' ? undefined : value))
    if (exported?.path === path && exported.figures === figures && seconds - exported.at < EXPORT_REFRESH_S) return
    noteStarted('state file (export_state)')
    await $.fs.write(path, `${JSON.stringify(body)}\n`)
    exported = { path, figures, at: seconds }
  } catch {
    // best effort
  }
}

// ----------------------------------------------------------------- agents

/** Reads the engine's agent list and says when a background agent ends. */
async function refreshAgents($: EngineInterface): Promise<void> {
  let list
  try {
    list = await $.agent.list()
  } catch {
    return
  }
  const at = await nowMs($)
  const before = await read($, agents)
  const ended: AgentRow[] = []
  const rows = before.map(row => {
    const live = list.find(one => one.id === row.id)
    const status = live?.status ?? (isActive(row.status) ? 'ended' : row.status)
    const next = { ...row, status, endedAt: row.endedAt ?? (isEnded(status) ? at : undefined) }
    if (isActive(row.status) && isEnded(status)) ended.push(next)
    return next
  })
  for (const one of list) {
    if (rows.some(row => row.id === one.id)) continue
    rows.push({ id: one.id, description: one.description, type: one.type, status: one.status,
      background: true, teammate: one.teammateId !== undefined, startedAt: at,
      endedAt: isEnded(one.status) ? at : undefined })
  }
  await update($, agents, () => rows.slice(-50))
  if (ended.some(row => row.background) && !(await read($, turnNow))) await bookBetween($)
  for (const row of ended) {
    if (!row.background) continue
    const what = `"${row.description.slice(0, 60)}"`
    if (row.status === 'failed' || row.status === 'killed') {
      await heads($, `Background agent ${what} ${row.status === 'failed' ? 'failed' : 'was stopped'}.`, 'Agent', config.notify.agents)
    } else if (config.notify.agents) {
      await heads($, `Background agent ${what} finished.`, 'Agent', true)
    }
  }
}

// ----------------------------------------------------------------- turns

/** The receipt of a main-loop turn, from the engine's ledger and the turn's usage. */
async function receiptOf($: EngineInterface, e: { durationMs: number; usage?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number } }): Promise<Receipt> {
  const live = await read($, turnNow)
  const ended = await read($, snap)
  let cost: number | undefined
  let context: number | undefined
  let planEnd: PlanPoints | undefined
  try {
    const usage = await $.session.usage()
    if (usage.cost && live?.costAt !== undefined) {
      cost = Math.max(0, usage.cost.usd - live.costAt)
      booked = usage.cost.usd
    }
    if (usage.context.tokens !== undefined && live?.contextAt !== undefined) context = usage.context.tokens - live.contextAt
    planEnd = planPointsOf(ownLimits(usage.rateLimits, ended.rateLimits, lastResponseAt))
  } catch {
    // no ledger: the receipt shows what the turn's usage says
  }
  const rows = await read($, agents)
  const active = rows.some(row => isActive(row.status))
  const overlap = (live?.overlap ?? false) || rows.some(row => row.background && isActive(row.status))
  const earlier = Object.values(await read($, receipts)).sort((x, y) => x.endAt - y.endAt).slice(-20)
    .filter(one => one.cost !== undefined && one.cost > 0 && !one.overlap).map(one => one.cost as number)
  let window: number | undefined
  try {
    window = (await read($, snap)).context?.window
  } catch {
    window = undefined
  }
  return {
    cost, context, cacheHit: e.usage ? cacheHit(e.usage) : undefined,
    tools: live?.tools ?? 0, agents: live?.agents ?? 0, output: e.usage?.output_tokens,
    endAt: await nowMs($), durationMs: e.durationMs, background: active || BACKGROUND.test(lastHint),
    cacheWrite: live?.cacheWrite, warmBefore: live?.warmBefore, failures: live?.failures,
    failedTool: live?.failedTool ?? undefined, overlap, cold: live?.cold, coldWhy: live?.coldWhy ? WARM_MISS[live.coldWhy as WarmCode] : undefined, compacted: live?.compacted, window,
    ratio: costRatio(cost, overlap, earlier),
    guardEffort: live?.guardEffort, guardAgents: live?.guardAgents, guardEnded: live?.guardEnded, servedBy: live?.servedBy, accountChanged: live?.accountChanged, modelChanged: live?.modelChanged,
    ...(await planOf($, live, ended, planEnd, overlap)),
  }
}

/** The plan windows' readings in a list, as the receipt's arithmetic takes them. */
function planPointsOf(list: Snap['rateLimits']): PlanPoints {
  const out: PlanPoints = {}
  for (const l of list ?? []) {
    if (l.kind === 'five_hour' || l.kind === 'seven_day') out[l.kind] = { percentUsed: l.percentUsed, resetsAt: l.resetsAt, at: l.at }
  }
  return out
}

/**
 * Whether another session on this account (or on one this session can't tell
 * apart from it) was working from `since` (ms) on: its spend shows in the
 * account's figures too. Sessions on other machines don't show here at all,
 * which is why a receipt's movement is the account's, never the turn's.
 */
function peersBusy(account: string | null | undefined, since: number): boolean {
  return others.some(o => (o.state === 'working' || o.since >= since)
    && (!account || !o.account || accountIdentity(o.account) === accountIdentity(account)))
}

/**
 * The turn's plan movement for its receipt, only where it can be read as the
 * turn's: nothing when a background agent, or another session on the account,
 * was working meanwhile, or the account changed under it.
 */
async function planOf($: EngineInterface, live: TurnLive | null, ended: Snap, end: PlanPoints | undefined, overlap: boolean): Promise<Pick<Receipt, 'plan'>> {
  if (!live?.planAt || overlap || live.planShared || peersBusy(ended.account, live.startAt)) return {}
  if (accountKey(ended.account) !== live.planAccount) return {}
  const plan = planMoves(live.planAt, end, Math.floor(live.startAt / 1000), await nowSeconds($))
  return plan ? { plan } : {}
}

/**
 * Another conversation takes this process over (`/clear`, `/resume`), under
 * another session id and with no `session.start`. Everything held about the
 * one before goes with it: its cache, its forecast and context view, its idle
 * stretch and keep-warm's count of it, the hold file under its id. Left
 * behind, the new conversation wore the old one's "compacts in ~2 turns", and
 * a resumed one kept writing the old id's files while its own went unread.
 */
async function resetConversation($: EngineInterface): Promise<void> {
  // The hold file is named for the old id: it goes before the id changes.
  await dropHold($)
  // What g-line promised the old conversation is not the new one's to receive: a held prompt, a
  // "continue" after a limit's reset.
  queued = undefined
  autoSaid = undefined
  await dropResume($)
  await saveOutbox($)
  await update($, snap, s => ({ ...s, cache: undefined }))
  await update($, outlook, () => null)
  await update($, contextAtom, () => null)
  await update($, totals, t => ({ ...t, growth: [] }))
  await update($, turnNow, () => null)
  realReq = undefined
  autoCompactAt = undefined
  effortLatch = undefined
  endSpared = undefined
  effortWaits = false
  heldPrompt = undefined
  passOnce = undefined
  askSince = undefined
  // Keep-warm starts over, switched on again: "off for this session" was the old conversation's.
  await afterRealRequest($, false, true)
  warmOff = false
  warmOffWhy = ''
  warmStrikes = 0
}

/** After a main-loop turn: totals, the forecast, the context view and the day's ledger. */
async function afterTurn($: EngineInterface, r: Receipt, aborted: boolean): Promise<void> {
  let context: number | undefined
  let percent: number | undefined
  let breakdown
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    context = usage.context.tokens
    percent = usage.context.percent
    breakdown = usage.context.breakdown
    await update($, snap, s => ({ ...s, context: { tokens: usage.context.tokens, window: usage.context.window,
      percent: usage.context.percent }, costUsd: usage.cost?.usd ?? s.costUsd }))
  } catch {
    // keep the last figures
  }
  const cold = r.cold === true
  const t = await update($, totals, x => ({
    ...x, turns: x.turns + 1, colds: x.colds + (cold ? 1 : 0),
    peakContext: Math.max(x.peakContext, percent ?? 0),
    growth: r.context !== undefined && r.context >= 0 ? [...x.growth, r.context].slice(-8) : x.growth,
  }))
  const at = await nowMs($)
  if (breakdown) {
    await update($, contextAtom, () => contextView(breakdown, at))
    autoCompactAt = breakdown.isAutoCompactEnabled ? breakdown.autoCompactThreshold : undefined
  }
  const f = forecast(context, breakdown?.isAutoCompactEnabled ? breakdown.autoCompactThreshold : undefined, t.growth) ?? null
  await update($, outlook, () => f)
  if (f && f.turns <= 2 && (await once($, `compact:${t.compactions.length}`))) {
    await toast($, `◆ context compacts ${f.turns <= 1 ? 'soon' : `in ~${f.turns} turns`} · /compact with a note now keeps what matters${config.coach ? ' (Tab)' : ''}`, 15_000)
    if (config.coach) await suggest($, '/compact keep ')
  }
  if (!aborted && r.durationMs >= config.longTurnSeconds * 1000 && config.notify.longTurn) {
    const cost = r.cost !== undefined && r.cost > 0 ? ` · ${money(r.cost)}` : ''
    await heads($, `Turn finished after ${turnLength(r.durationMs)}${cost}.`, 'Claude Code', true)
  }
  await addToDay($, r, cold, at)
}

type DayEntry = Partial<Record<'cost' | 'turns' | 'tools' | 'colds' | 'agents' | 'warms' | 'warmCost' | 'compacts', number>> & { coldWhy?: Record<string, number> }

/**
 * The day's entries are each session's own (`d:<day>:<session>`), so sessions
 * never write over one another. Within a session, a turn's receipt and a
 * re-read that answers late can land together: each change waits for the one
 * before, so neither reads the entry before the other's write and loses it.
 */
let dayWrites: Promise<void> = Promise.resolve()

/** Changes this session's entry for the day `at` falls on, after any change still being written, then sums every session's. */
function changeDay($: EngineInterface, at: number, change: (old: DayEntry) => DayEntry, id = sessionId): Promise<void> {
  if (!id) return Promise.resolve()
  const key = `d:${dayOf(at, offsetAt(at))}:${id}`
  const write = dayWrites.then(async () => {
    try {
      await $.store.set(key, change(((await storeRead($, key)) ?? {}) as DayEntry))
      await refreshLedger($, at, await readStoreSnapshot($))
    } catch {
      // the store is full or unwritable: the line and pane go on without it
    }
  })
  dayWrites = write
  return write
}

/** Adds the turn to this session's entry for the day. */
function addToDay($: EngineInterface, r: Receipt, cold: boolean, at: number): Promise<void> {
  return changeDay($, at, old => ({
    ...old, cost: (old.cost ?? 0) + (r.cost ?? 0), turns: (old.turns ?? 0) + 1, tools: (old.tools ?? 0) + r.tools,
    colds: (old.colds ?? 0) + (cold ? 1 : 0), agents: (old.agents ?? 0) + r.agents,
    // Why each cold rebuild happened, counted by keep-warm's few words: the dashboard's tally.
    ...(cold && r.coldWhy ? { coldWhy: { ...(old.coldWhy ?? {}), [r.coldWhy]: (old.coldWhy?.[r.coldWhy] ?? 0) + 1 } } : {}),
  }))
}

/** The session's cost, in the engine's own total, up to which the day's ledger has it. None before the first turn. */
let booked: number | undefined

/**
 * What the session spent between turns, into the day's ledger: background agents at work after the turn that sent
 * them, or a /compact. No receipt has it and the engine's total does. `total`: as a turn starts, whose own spend
 * its receipt counts from there.
 */
async function bookBetween($: EngineInterface, total?: number): Promise<void> {
  const now = total ?? (await $.session.usage().catch(() => undefined))?.cost?.usd
  if (now === undefined) return
  const more = booked === undefined ? 0 : now - booked
  if (more > 0 || total !== undefined) booked = now
  if (more > 0) await changeDay($, await nowMs($), old => ({ ...old, cost: (old.cost ?? 0) + more }))
}

/** A request g-line made between turns, into the day's ledger: a re-read counts as one (`warms`), a compaction only by its cost. */
function addWarmToDay($: EngineInterface, cost: number | undefined, at: number, kind: 'warm' | 'compact' = 'warm', id = sessionId): Promise<void> {
  if (cost !== undefined && booked !== undefined) booked += cost
  return changeDay($, at, old => kind === 'compact'
    ? { ...old, cost: (old.cost ?? 0) + (cost ?? 0), compacts: (old.compacts ?? 0) + 1 }
    : { ...old, cost: (old.cost ?? 0) + (cost ?? 0), warms: (old.warms ?? 0) + 1, warmCost: (old.warmCost ?? 0) + (cost ?? 0) }, id)
}

async function refreshLedger($: EngineInterface, at: number, store?: StoreSnapshot): Promise<void> {
  const today = dayOf(at, offsetAt(at))
  const entries = await storeEntries($, key => key.startsWith('d:') && !staleKeys([key], today, 7).length, store)
  const l = ledger(entries, today)
  await update($, ledgerAtom, () => l)
  if (config.budget && l.today.cost >= config.budget && (await once($, `budget:${today}`))) {
    await heads($, `Today's usage across sessions reached ${money(l.today.cost)} at API prices, past your ${money(config.budget)} budget.`, 'Daily budget', false)
  }
}

async function pruneLedger($: EngineInterface): Promise<void> {
  try {
    const at = await nowMs($)
    const store = await readStoreSnapshot($)
    const keys = store ? [...store.keys()] : await $.store.keys()
    // Keep the dashboard's 14 days, plus two dates for sessions sharing the store from different zones.
    for (const key of staleKeys(keys, dayOf(at, offsetAt(at)), 15)) await $.store.delete(key)
    // Old idle sightings and leases have moved to other keys or files.
    for (const key of keys.filter(k => k.startsWith('idle-compaction-seen') || k.startsWith('lease:'))) await $.store.delete(key)
    // Recheck old rows with the engine before deleting. A peer may have refreshed one since the snapshot.
    const limitRows = await storeEntries($, key => key.startsWith(LIMITS_PREFIX), store)
    const rosterRows = await storeEntries($, key => key.startsWith(ROSTER_PREFIX), store)
    const expired = new Set([...staleLimitsKeys(limitRows, at), ...staleRosterKeys(rosterRows, at)])
    for (const { key, value } of [...limitRows, ...rosterRows]) {
      if (expired.has(key)) await deleteUnchanged($, key, value).catch(() => undefined)
    }
    // Keep-warm's hourly counts matter for their hour only.
    for (const key of keys.filter(k => k.startsWith('warm:'))) {
      const hour = Number(key.split(':').pop())
      if (!Number.isFinite(hour) || hour < Math.floor(at / 3_600_000) - 1) await $.store.delete(key)
    }
    // Coach marks outlive their window by a day at most.
    for (const key of keys.filter(k => k.startsWith('coach:'))) {
      const resets = Number(key.split(':').pop())
      if (!Number.isFinite(resets) || resets * 1000 < at - 86_400_000) await $.store.delete(key)
    }
    await refreshLedger($, at, store)
  } catch {
    // best effort
  }
}

/** Reads what the engine knows now: the session's id, model, usage, git and agents. */
async function resync($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  await setupLive($)
  try {
    const id = await $.session.model()
    await update($, snap, s => ({ ...s, model: s.model ?? id, selected: id }))
  } catch {
    // the first request names the model
  }
  await Promise.all([measure($).catch(() => undefined), refreshGit($), refreshAccount($, store), refreshAgents($),
    store ? nowMs($).then(at => refreshLedger($, at, store)) : pruneLedger($),
    readSystemZone($).catch(() => undefined)])
}

/** The main loop's model as Claude Code holds it now (`$.session.model()`), so `/model` shows before the next turn. */
async function readModel($: EngineInterface): Promise<void> {
  try {
    const id = await $.session.model()
    if (typeof id === 'string' && id && (await read($, snap)).selected !== id) await update($, snap, s => ({ ...s, selected: id }))
  } catch {
    // the last request's model stands
  }
}

async function heartbeat($: EngineInterface): Promise<void> {
  beats += 1
  if (idleCadence && !queued && !resumePlan && !accountDue && beats % IDLE_TICK_STRIDE !== 0) {
    // A usage command can be due between the minute beats, based on when it last ran.
    if (!config.accountCommand || !config.usageCommand || await nowMs($) - usageAt < USAGE_REFRESH_MS) return
  }
  const activity = activityGeneration
  const store = await readStoreSnapshot($)
  await flushAudit($)
  // Another conversation under this process that no event announced: its id says so.
  const id = await $.session.id().catch(() => undefined)
  if (id && sessionId && id !== sessionId) {
    await leaveRoster($)
    await resetConversation($)
    resumeLooks = 8
    await resync($, store)
  }
  await markLive($)
  if (config.guard.rules.length) await pausedFor($, store)
  await update($, tick, () => beats)
  // The picker, `/config` and a fallback change the model without a command g-line sees.
  await readModel($)
  await step($, 'heads-ups', () => nudge($, store))
  // The branch: every 30 seconds while the session works or just has, every two minutes once it has
  // sat idle five; a turn's own end reads it at once. 30 idle sessions ran 3,600 git processes an hour.
  const quiet = (await read($, turnNow)) === null && (realReq === undefined || (await nowSeconds($)) - realReq.at > 300)
  if (beats % (quiet ? 8 : 2) === 0) await refreshGit($)
  // The account line: every ten minutes; within a minute of a reading that failed; and every two
  // minutes where a rule names accounts (an account manager may have switched them), whatever
  // else the beat does. One reading a beat at most.
  if (accountDue || beats % 40 === 0 || (accountMissed && beats % 4 === 0) || (beats % 8 === 0 && config.guard.rules.some(namesAccounts))) {
    accountDue = false
    await refreshAccount($, store)
  }
  // The machine's own zone, every five minutes: a laptop crosses zones with its sessions open.
  // And on the first beat of a load that hasn't asked yet, so a reload of the mod doesn't spend
  // five minutes on the process's zone.
  if (!zoneAsked || beats % 20 === (idleCadence ? 0 : 10)) void readSystemZone($).catch(() => undefined)
  // Whether a status line command is set, which decides the live marker: each minute, from the settings read.
  if (beats % 4 === (idleCadence ? 0 : 2)) await readStatusLine($)
  await watchCompaction($).catch(() => undefined)
  // Claude Code's context figure, every two minutes, and every beat around its idle-compaction point.
  if (beats % 8 === 0 || (nearIdlePoint(await nowSeconds($)) && !(await hooksSeen($, store)))) await watchIdle($).catch(() => undefined)
  if (resumeLooks > 0) await readResumed($)
  await step($, 'config reload', async () => {
    if ((await configStamp($, store)) !== stamp) await reloadConfig($, store)
  })
  let hasAgents = true
  await step($, 'agents', async () => {
    hasAgents = (await read($, agents)).some(row => isActive(row.status))
    if (hasAgents) await refreshAgents($)
  })
  await refreshUsage($, store)
  await shareLimits($, store)
  await guardNow($, store).catch(() => undefined)
  await drainNudge($).catch(() => undefined)
  await queueTick($, store).catch(() => undefined)
  await keepWarm($, store).catch(() => undefined)
  await exportState($)
  // Once the terminal is settled, check the display and shared state once a minute.
  // Keep the regular beat while a command or a warm cache can need attention sooner.
  const watchWarmCache = quiet && config.guard.on && config.guard.keepWarm && !warmOff
    && payload(await read($, snap), await nowSeconds($), ttl, idle).prompt_cache?.warm === true
  const settled = activity === activityGeneration && quiet && !hasAgents && !statusLineSet
    && resumeLooks === 0 && !queued && !resumePlan && !holding && !forkInFlight && !watchWarmCache
  await heartbeatRoster($, store, !settled)
  idleCadence = settled && activity === activityGeneration
}

// ------------------------------------------------------------- the line

function layoutHas(key: string): boolean {
  if (key === 'git' && config.lines === 2) return config.git
  return layoutKeys({ now: 0, preset: config.preset, segments: config.segments }).flat().includes(key)
}

type Extras = Partial<Record<string, Segment | undefined>>

/** The banked resets `usage_command` reported for the account this session is on. */
function bankedFor(account: string | null | undefined): Banked | undefined {
  if (!config.usageCommand || !config.accountCommand || !account || !fedBanked) return undefined
  return fedBanked.account === accountKey(account) ? fedBanked.banked : undefined
}

async function extrasNow($: EngineInterface): Promise<Extras> {
  // Each figure by itself: one that throws is left out and noted, and the line keeps the rest.
  // Before 0.29 one bad figure took line 1's tail and all of line 2 with it, on every draw.
  const one = async (name: string, make: () => Segment | undefined | Promise<Segment | undefined>): Promise<Segment | undefined> => {
    try {
      const segment = await make()
      mended(`line: ${name}`)
      return segment
    } catch (error) {
      fault(`line: ${name}`, error)
      return undefined
    }
  }
  return {
    agents: await one('agents', async () => agentsSegment(await read($, agents))),
    // In how many turns it compacts, where the turns say; else, close to that point, how much room is left.
    compact: await one('compaction', async () => {
      const s = await read($, snap)
      return forecastSegment(await read($, outlook))
        ?? (s.cache?.compactedTo === undefined ? nearCompactSegment(s.context?.tokens, autoCompactAt) : undefined)
    }),
    today: await one('today', async () => todaySegment((await read($, ledgerAtom))?.today, config.budget)),
    guard: await one('guard', () => guardSegment($)),
    resume: await one('resume', () => resumeSegment($)),
    others: await one('others', () => (config.roster ? othersSegment(others) : undefined)),
    banked: await one('banked', async () => bankedSegment(bankedFor((await read($, snap)).account), await nowSeconds($))),
    notices: await one('notices', async () => noticeSegment(await noticesNow($))),
  }
}

/** The labels g-line adds to the footer's mode labels: what the layout doesn't place on the hint. */
function footerLabels(extras: Extras): string[] {
  if (config.lines === 2) return []
  // What the guard is doing always shows: it acts on your behalf.
  const guard = [extras.guard?.forms[1], extras.resume?.forms[0]].filter((label): label is string => Boolean(label))
  // A warn or urgent notice always shows, like the guard: it asks for a look.
  const notice = extras.notices?.forms[1]
  if (notice) guard.push(notice)
  if (!config.footerLabels) return guard
  return [...(['agents', 'compact', 'others'] as const)
    .filter(key => !layoutHas(key))
    .map(key => extras[key]?.forms[0])
    .filter((label): label is string => Boolean(label)), ...guard]
}

// ---------------------------------------------------------------- the pane

type Row = { key: string; text: string; tone?: Tone; bold?: boolean }

/** Where a reading came from and when, for the pane: `read 3m ago (14:02) by this session`. */
function readFrom(l: { at?: number; src?: Source }, seconds: number): string {
  const from = l.src === 'command' ? 'by your usage_command' : l.src === 'shared' ? 'by another session here' : 'by this session'
  if (l.at === undefined || !Number.isFinite(l.at) || l.at > seconds) return `${from}, at a time it didn't say`
  const age = seconds - l.at
  return `read ${age < 60 ? 'just now' : `${ago(age * 1000)} ago`} (${clock(l.at, seconds, zoneClock)}) ${from}${age >= FRESH_SECONDS ? ', so the figure may be behind' : ''}`
}

/** A span for the pane: seconds under a minute, then the line's own spelling (`8h 45m`, `1d 2h`). */
function ago(ms: number): string {
  const s = Math.floor(ms / 1000)
  return s < 60 ? `${Math.max(0, s)}s` : duration(s)
}

const bar = (value: number, cells = 10) => {
  const filled = Math.max(0, Math.min(cells, Math.round(value * cells)))
  return '█'.repeat(filled) + '░'.repeat(cells - filled)
}

async function detailRows($: EngineInterface, seconds: number, columns?: number): Promise<Row[]> {
  const s = await read($, snap)
  const p = payload(s, seconds, ttl, idle)
  const opts = { ...optionsAt(seconds), preset: 'full' as const, segments: undefined }
  const rows: Row[] = segments(p, opts).flat().map(row => ({ key: row.key, text: row.forms[0] ?? '', tone: row.tone }))
  // What isn't working, where the person will see it: a failing command of theirs, a figure that throws.
  for (const [name, f] of faults) {
    rows.push({ key: `fault-${name}`, tone: 'warn', text: `not working: ${name} · ${f.why}${f.count > 1 ? ` · ${f.count} times running` : ''}${f.since ? ` · since ${clock(Math.floor(f.since / 1000), seconds, zoneClock)}` : ''}` })
  }
  // A config file that doesn't read leads the pane: what it says may not be what is in force.
  for (const e of configErrors) {
    rows.unshift({ key: `cfg-${e.name}`, tone: 'bad', bold: true, text: `${e.name} isn't valid JSON (${e.why}): ${e.kept ? 'its last good settings stay in force' : 'its settings are not in force, guard rules included'}` })
  }
  for (const l of s.rateLimits ?? []) {
    if (!['five_hour', 'seven_day', 'spend_limit'].includes(l.kind)) rows.push({ key: `limit-${l.kind}`, text: `${l.kind.replace(/_/g, ' ')} ${pct(l.percentUsed)}` })
  }
  for (const alert of alerts(p, opts)) rows.push({ key: alert.id, text: alert.text, tone: 'warn' })

  const t = await read($, totals)
  const f = await read($, outlook)
  const now = seconds * 1000

  const list = await read($, agents)
  if (list.length) {
    rows.push({ key: 'h-agents', text: 'Agents', bold: true })
    for (const row of list.slice(-8)) {
      const age = ago((row.endedAt ?? now) - row.startedAt)
      const kind = row.teammate ? 'teammate' : row.type
      const model = row.model ? ` · ${modelName(row.model)}` : ''
      rows.push({ key: `a-${row.id}`, text: `${row.status.padEnd(9)} ${row.description.slice(0, 48)} (${kind}${model}, ${age})`,
        tone: row.status === 'failed' || row.status === 'killed' ? 'bad' : isActive(row.status) ? 'ok' : 'dim' })
    }
  }

  const recent = Object.values(await read($, receipts)).sort((x, y) => x.endAt - y.endAt).slice(-5)
  if (recent.length) {
    rows.push({ key: 'h-turns', text: 'Last turns', bold: true })
    for (const r of recent) {
      rows.push({ key: `t-${r.endAt}`, tone: 'dim',
        text: `${turnLength(r.durationMs).padStart(8)}${receiptText(r, RECEIPT_PRESETS.full ?? [], columns === undefined ? undefined : columns - 8)}` })
    }
  }

  const c = await read($, contextAtom)
  if (c) {
    rows.push({ key: 'h-context', text: contextTitle(c, p.context_window?.context_window_size), bold: true })
    for (const row of c.rows.slice(0, 7)) {
      rows.push({ key: `c-${row.name}`, text: `${bar(row.tokens / Math.max(1, c.total))} ${tokens(row.tokens).padStart(5)}  ${row.name}` })
    }
    if (c.memoryFiles) rows.push({ key: 'c-mem', tone: 'dim', text: `${c.memoryFiles} memory ${c.memoryFiles === 1 ? 'file' : 'files'}, ${tokens(c.memoryTokens)}` })
    if (c.skills) rows.push({ key: 'c-skills', tone: 'dim', text: `${c.skills.count} skills listed, ${tokens(c.skills.tokens)}` })
    for (const u of unusedServers(c, t.byTool).slice(0, 4)) {
      rows.push({ key: `c-mcp-${u.server}`, tone: 'warn', text: `MCP ${u.server}: ${tokens(u.tokens)} of tool definitions, none called this session` })
    }
    if (f) rows.push({ key: 'c-forecast', tone: f.turns <= 2 ? 'warn' : undefined, text: `${pct(f.percent)} of the auto-compact threshold; at this rate it compacts in ~${f.turns} turns` })
  }
  for (const k of t.compactions.slice(-3)) rows.push({ key: `k-${k.at}`, tone: 'dim', text: compactionText(k) })

  const tools = Object.entries(t.byTool).sort((x, y) => y[1].calls - x[1].calls).slice(0, 6)
  if (tools.length) {
    rows.push({ key: 'h-tools', text: `Tools (${t.tools} calls, ${t.failures} failed)`, bold: true })
    for (const [name, v] of tools) {
      rows.push({ key: `tool-${name}`, tone: v.failures ? 'warn' : 'dim', text: `${String(v.calls).padStart(4)}  ${name}${v.failures ? `  (${v.failures} failed)` : ''}` })
    }
  }

  const l = await read($, ledgerAtom)
  if (l && l.week.some(d => d.turns)) {
    rows.push({ key: 'h-day', text: 'Today and this week, every session on this machine', bold: true })
    rows.push({ key: 'd-today', text: `today ${money(l.today.cost)} at API prices · ${l.today.turns} ${l.today.turns === 1 ? 'turn' : 'turns'} · ${l.today.sessions} ${l.today.sessions === 1 ? 'session' : 'sessions'}${l.today.colds ? ` · ${l.today.colds} cold-cache ${l.today.colds === 1 ? 'rebuild' : 'rebuilds'}` : ''}${l.today.warms ? ` · kept warm ${l.today.warms}×${l.today.warmCost ? ` (${money(l.today.warmCost)})` : ''}` : ''}` })
    const week = l.week.reduce((sum, d) => sum + d.cost, 0)
    rows.push({ key: 'd-week', text: `7 days ${spark(l.week.map(d => d.cost))} ${money(week)}` })
  }
  // The windows' resets on your own clock, and where each reading came from and when.
  const windows = (s.rateLimits ?? []).filter(l => (l.kind === 'five_hour' || l.kind === 'seven_day') && l.resetsAt)
  if (windows.length) {
    rows.push({ key: 'h-windows', text: 'Usage windows (your local time)', bold: true })
    for (const l of windows) {
      const at = l.resetsAt ?? 0
      const name = l.kind === 'five_hour' ? '5-hour' : 'weekly'
      if (at <= seconds) {
        rows.push({ key: `w-${l.kind}`, text: `${name} reset ${clock(at, seconds, zoneClock)} · awaiting a reading of the new window (the last read ${pct(l.percentUsed)})` })
        continue
      }
      const old = l.at !== undefined && seconds - l.at >= FRESH_SECONDS
      rows.push({ key: `w-${l.kind}`, ...(old || l.at === undefined || l.at > seconds ? { tone: 'warn' as const } : {}),
        text: `${name} ${pct(l.percentUsed)} used, resets ${clock(at, seconds, zoneClock)} (in ${ago((at - seconds) * 1000)}) · ${readFrom(l, seconds)}` })
    }
  }
  const banked = bankedFor(s.account)
  if (banked && banked.count > 0) {
    const words = bankedWords(banked, seconds)
    const when = words.expires ? `, ${words.expires}` : ''
    rows.push({ key: 'w-banked', ...(words.soon ? { tone: 'warn' as const } : {}), text: `${words.count}${when}` })
  }
  if (resumePlan) {
    rows.push({ key: 'w-resume', tone: 'accent', text: `"${resumePlan.text}" goes at ${clock(Math.floor(resumePlan.at / 1000), seconds, zoneClock)}, after the reset (/g-line guard cancel)` })
  }
  if (config.roster && others.length) {
    rows.push({ key: 'h-roster', text: 'Sessions on this machine', bold: true })
    const mine = rosterState && sessionId ? [{ id: sessionId, at: now, state: rosterState.state, since: rosterState.since,
      ...(s.context?.percent !== undefined ? { ctx: s.context.percent } : {}), ...modelWords(s), ...(config.rosterNames && folder ? { name: folder } : {}) }] : []
    for (const entry of [...mine, ...others].slice(0, 10)) {
      rows.push({ key: `r-${entry.id}`, tone: entry.state === 'waiting' ? 'warn' : entry.id === sessionId ? undefined : 'dim', text: rosterRow(entry, now, entry.id === sessionId) })
    }
  }
  if (config.guard.rules.length || config.guard.keepWarm) {
    rows.push({ key: 'h-guard', text: `Guard (your rules${config.guard.on ? '' : ', off'}; /g-line guard once|pause|off)`, bold: true })
    const mine = groupOf(config.guard.groups, s.account)
    for (const g of config.guard.groups ?? []) {
      rows.push({ key: `gg-${g.name}`, tone: mine?.name === g.name ? 'accent' : 'dim', text: `${mine?.name === g.name ? 'this one ' : '         '}group ${g.name}: ${g.words.join(', ')} (kept for ${g.keepFor})` })
    }
    if (config.guard.groups?.length && mine?.name === 'other') rows.push({ key: 'gg-other', tone: 'accent', text: 'this one group other: this account is in none of your groups' })
    for (const rule of config.guard.rules) {
      const on = verdict.active[rule.id] !== undefined
      rows.push({ key: `g-${rule.id}`, tone: on ? (rule.stop ? 'bad' : 'warn') : 'dim', text: `${on ? 'in force ' : '         '}${ruleText(rule)}` })
    }
    const k = config.guard.keepWarm
    if (k) rows.push({ key: 'g-warm', tone: 'dim', text: `keep-warm: after ${Math.round(k.after / 60)}m idle, up to ${k.max} times, ${tokens(k.minContext)}+ context${warmOff ? ' (off for this session)' : `, ${warmed} so far`}${warmNow ? ` · now: ${warmNow}` : ''}` })
    if (config.guard.rules.length) {
      for (const [i, line] of (await whyNow($)).entries()) rows.push({ key: `g-why-${i}`, tone: line.startsWith('Held:') ? 'bad' : 'dim', text: line })
    }
    for (const error of config.guard.errors) rows.push({ key: `g-err-${error}`, tone: 'warn', text: `not read: ${error}` })
  }
  const label = utcLabel(offsetAt(seconds * 1000))
  const wall = utcLabel(machineOffset(seconds * 1000))
  // A zone that isn't this machine's is said in amber: a time here is not the one on the wall.
  const foreign = zoneAt(seconds * 1000) !== undefined
  rows.push({ key: 'tz', tone: foreign ? 'warn' : 'dim', text: config.tz
    ? `Times are in ${config.tz} (${label})${foreign ? `; this machine's clock is on ${systemZone ? `${systemZone} (${wall})` : wall}` : ''}. "tz" in config.json sets yours; "auto" follows this machine.`
    : `Times are this machine's (${systemZone ? `${systemZone}, ` : ''}${label}); "tz" in config.json sets yours.` })
  rows.push({ key: 'note', tone: 'dim', text: `Pace projects your average rate since each window opened. Totals count only sessions g-line ran in. Layout: ${layoutKeys(optionsAt(seconds)).map(x => x.join(',')).join(' | ')}.` })
  // `/g-line guard why` asked about the guard: its figures and rules before the rest.
  const from = paneLead === 'guard' ? rows.findIndex(row => row.key === 'h-guard') : -1
  if (from > 0) {
    let to = from + 1
    while (rows[to]?.key.startsWith('g')) to += 1
    rows.unshift(...rows.splice(from, to - from))
  }
  return rows
}

async function cardText($: EngineInterface, seconds: number): Promise<string[]> {
  const s = await read($, snap)
  const t = await read($, totals)
  const p = payload(s, seconds, ttl, idle)
  return cardLines({
    model: p.model?.display_name,
    elapsedSeconds: s.startedAt !== undefined ? seconds - s.startedAt / 1000 : undefined,
    totals: t, cost: s.costUsd,
    // Weighted by tokens over the whole session, not an average of turns.
    cacheHit: t.inputTokens ? ((t.cacheRead ?? 0) / t.inputTokens) * 100 : undefined,
    fiveHour: currentPercent(p.rate_limits?.five_hour, seconds),
    agentsNow: (await read($, agents)).filter(row => isActive(row.status)).length,
    today: (await read($, ledgerAtom))?.today,
  })
}

/** What the pane was asked about: that part comes first. */
let paneLead: 'guard' | undefined

async function openPane($: EngineInterface, mode: 'details' | 'card' | 'settings' | 'news' | 'notices' | 'audit', lead?: 'guard'): Promise<Record<string, never>> {
  paneLead = lead
  await update($, view, () => mode)
  // A /compact or an agent may have spent since the last turn: with no turn running, today's total takes it in first.
  if (!(await read($, turnNow))) await bookBetween($)
  await Promise.all([pruneLedger($), refreshGit($, true)])
  try {
    const usage = await $.session.usage({ breakdown: 'summary' })
    const b = usage.context.breakdown
    if (b) {
      const at = await nowMs($)
      await update($, contextAtom, () => contextView(b, at))
    }
  } catch {
    // the pane shows the rest
  }
  void refreshPulse($)
  const title = mode === 'card' ? 'g-line card' : mode === 'settings' ? 'g-line settings' : mode === 'news' ? 'Pulse'
    : mode === 'notices' ? 'g-line notices' : mode === 'audit' ? 'g-line audit' : 'g-line'
  // The reader, the settings, the notices and the audit answer keys: they take the keyboard, asked for by the command.
  const opened = await $.ui.open({ id: PANE, title, ...(mode === 'news' || mode === 'settings' || mode === 'notices' || mode === 'audit' ? { focus: true as const, rows: 40 } : {}) })
  if (!opened.isPlaced) tell($, 'g-line: widen the terminal to see the pane.', 5000)
  // Nothing goes back into the conversation: a command's text is read by Claude.
  return {}
}

// ------------------------------------------------------------------ pulse

/** Fetches g-line's static headline feed when it is on and the copy is old, then puts a headline up if none shows. Never on the drawing path. */
async function refreshPulse($: EngineInterface, force = false, store?: StoreSnapshot): Promise<void> {
  await fetchPulse($, force, store)
  await turnPulse($, true).catch(() => undefined)
}

async function fetchPulse($: EngineInterface, force: boolean, store?: StoreSnapshot): Promise<void> {
  if (!config.pulse) return
  try {
    const at = await nowMs($)
    const held = await read($, pulseAtom)
    if (!force && held && at - held.fetchedAt < PULSE_TTL_MS) return
    const stored = (await storeRead($, 'pulse', store)) as { fetchedAt?: number; raw?: string } | undefined
    if (!force && stored?.raw && stored.fetchedAt && at - stored.fetchedAt < PULSE_TTL_MS) {
      const feed = parseFeed(stored.raw, stored.fetchedAt)
      if (feed) await update($, pulseAtom, () => feed)
      return
    }
    // One GET of a static file, nothing sent; given up after five seconds.
    noteStarted('Pulse feed (network: raw.githubusercontent.com)')
    const response = await Promise.race([$.http.fetch(PULSE_URL), $.clock.sleep(5000).then(() => undefined)])
    const feed = response && response.ok && response.text.length <= 262_144 ? parseFeed(response.text, at) : undefined
    if (feed) {
      await $.store.set('pulse', { fetchedAt: at, raw: response?.text })
      await update($, pulseAtom, () => feed)
    } else if (!held && stored?.raw && stored.fetchedAt) {
      // Offline: the last copy fetched, rather than nothing.
      const old = parseFeed(stored.raw, stored.fetchedAt)
      if (old) await update($, pulseAtom, () => old)
    }
  } catch {
    // offline or refused: the spinner and pane go on without headlines
  }
}

/** The feed less the sources the person muted: what the row and the spinner show. */
async function shownFeed($: EngineInterface): Promise<PulseFeed | null> {
  const feed = await read($, pulseAtom)
  if (!feed || !config.pulseMute.length) return feed
  return { ...feed, items: feed.items.filter(item => !muted(item, config.pulseMute)) }
}

/**
 * Mutes the item's source on Pulse's row and spinner, or unmutes whatever
 * mutes it; saved like any other choice. The reader keeps showing it.
 */
async function toggleMute($: EngineInterface, item: PulseItem): Promise<void> {
  const was = muted(item, config.pulseMute)
  await choose($, { pulse_mute: was ? config.pulseMute.filter(word => !muted(item, [word])) : [...config.pulseMute, item.source] })
  await turnPulse($, true)
  tell($, was ? `${item.source} is back on Pulse.` : `Muted ${item.source} on Pulse's row and spinner; m here unmutes it.`, 5000)
}

/** How many times each headline was shown today, on this machine; `$.store` shares it between sessions. */
const SHOWN_KEY = 'pulse_shown'
let shownCounts: Shown = {}

async function loadShown($: EngineInterface): Promise<Shown> {
  try {
    shownCounts = mergedShown(shownCounts, keptShown(await storeRead($, SHOWN_KEY), await nowMs($)))
  } catch {
    // this session's own counts
  }
  return shownCounts
}

/** The item Pulse shows now, by the cycle's rules; nothing without a feed. */
async function shownItem($: EngineInterface): Promise<PulseItem | undefined> {
  const feed = await shownFeed($)
  if (!feed?.items.length) return undefined
  return itemNow(feed.items, shownCounts, await read($, pulseNow), await nowMs($))
}

/**
 * Pulse's row under the prompt, while Pulse is on: whose post, how long ago,
 * and the headline. The cycle's rules (hooks/pulse.ts) pick the headline.
 *
 * Where Claude Code reports clicks (the fullscreen terminal) the headline is
 * g-line's own control: a plain click opens it in the browser here, or copies
 * it over SSH, whatever the terminal or multiplexer does with links. On the
 * main screen, where a click is the terminal's, it's a link where Claude Code
 * draws links (cmd-click or ctrl-click opens it). `/g-line open` works anywhere.
 */
async function pulseLine($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], columns: number | undefined): Promise<JSX.Element | null> {
  if (!config.pulse || config.lines === 0 || columns === undefined) return null
  const item = await shownItem($)
  const row = pulseRow(item, columns - 4, await nowMs($))
  if (!item || !row) return null
  const { Box, Text, Link, Button } = $.ui.resolve(e)
  const clicks = (e as { viewport?: { isFullscreen?: boolean } }).viewport?.isFullscreen === true
  return (
    <Box key="pulse" flexDirection="row">
      {row.lead ? <Text dimColor>{`${row.lead}: `}</Text> : null}
      {clicks
        ? <Button key="pulse-open" plain onPress={press => void openLink($, item.url, press.surface)}><Text underline>{row.title}</Text></Button>
        : links ? <Link href={item.url} label={row.title} /> : <Text wrap="truncate-end">{row.title}</Text>}
      {row.tail ? <Text dimColor>{row.tail}</Text> : null}
    </Box>
  )
}

/** Whether Claude Code draws OSC 8 links in this terminal, read once at the start, by its own rule. */
let links = false
/** `Darwin`, `Linux`: where a browser can open. */
let os = ''

async function readTerminal($: EngineInterface): Promise<void> {
  // Claude Code decides link support on every render, from its own environment, so
  // setting the variable here (after it started) makes Pulse's headlines links in herdr,
  // Zellij and SSH sessions. hooks.json's SessionStart hook unsets it for Bash commands.
  if (config.pulse && interactive && !(await $.env.get('FORCE_HYPERLINK'))) {
    try {
      await $.env.set('FORCE_HYPERLINK', '1')
    } catch {
      // refused or unavailable: Claude Code's own rule decides, as before
    }
  }
  links = linksDrawn({
    FORCE_HYPERLINK: await $.env.get('FORCE_HYPERLINK'), NETLIFY: await $.env.get('NETLIFY'), CI: await $.env.get('CI'),
    TEAMCITY_VERSION: await $.env.get('TEAMCITY_VERSION'), WT_SESSION: await $.env.get('WT_SESSION'),
    TERM_PROGRAM: await $.env.get('TERM_PROGRAM'), TERM_PROGRAM_VERSION: await $.env.get('TERM_PROGRAM_VERSION'),
    VTE_VERSION: await $.env.get('VTE_VERSION'), TERM: await $.env.get('TERM'), TERMINAL_EMULATOR: await $.env.get('TERMINAL_EMULATOR'),
    TMUX: await $.env.get('TMUX'), LC_TERMINAL: await $.env.get('LC_TERMINAL'),
  })
  try {
    noteStarted('terminal check (uname)')
    const ran = await $.process.run(['uname', '-s'], { timeoutMs: 2000 })
    if (ran.exitCode === 0) os = ran.stdout.trim()
  } catch {
    // unknown: a browser opens only where a display is set
  }
}

/**
 * Moves Pulse on by the cycle's rules, while there is a row (or, receipts
 * only, a long turn's spinner) to show it. `settle` only puts a headline up
 * when none of the feed's is showing: a fresh feed, a mute, Pulse turned on.
 */
async function turnPulse($: EngineInterface, settle = false): Promise<void> {
  if (settle) pulseWakeAt = 0
  if (!config.pulse || (pulseWakeAt > 0 && await nowMs($) < pulseWakeAt) || (await read($, hidden))) return
  if (config.lines === 0) {
    const live = await read($, turnNow)
    if (settle || !live || (await nowMs($)) - live.startAt < PULSE_AFTER_MS) return
  }
  const feed = await shownFeed($)
  if (!feed?.items.length) return
  const current = await read($, pulseNow)
  const held = feed.items.some(item => item.url === current)
  if (settle) {
    if (held) return
  } else {
    const beats = PULSE_BEATS[config.pulseSpeed]
    pulseBeats += 1
    if (held && (beats === 0 || pulseBeats % beats !== 0)) return
  }
  const at = await nowMs($)
  // Other sessions can only increase these counts or extend a rest. If our
  // counts already rule out a change, there is nothing to read from the store.
  if (held && !pickNext(feed.items, shownCounts, current, at)) {
    if (config.lines !== 0 && config.pulseSpeed === 'normal') {
      const restEnds = feed.items.filter(item => item.url !== current)
        .map(item => (shownCounts[item.url]?.at ?? -Infinity) + PULSE_REST_MS)
        .filter(until => until > at)
      pulseWakeAt = Math.min(at + PULSE_REFRESH_MS, ...restEnds)
    }
    return
  }
  await loadShown($)
  const next = pickNext(feed.items, shownCounts, current, at) ?? (held ? undefined : itemNow(feed.items, shownCounts, current, at))
  if (!next) return
  await update($, pulseNow, () => next.url)
  shownCounts = withShow(shownCounts, next.url, at)
  try {
    await $.store.set(SHOWN_KEY, mergedShown(keptShown(await $.store.get(SHOWN_KEY), at), shownCounts))
  } catch {
    // this session keeps its own count
  }
  if (!links && config.lines !== 0 && (await firstAcrossSessions($, 'hint:links'))) {
    await toast($, '◆ Pulse headlines are plain text here (FORCE_HYPERLINK=0) · /g-line open opens one', 15_000)
  }
}

/**
 * Opens a link in the browser where one can open for the person: `open` on
 * macOS, `xdg-open` on a Linux desktop. Over SSH, on a box with no display,
 * or when neither works, the link is copied instead, which reaches the
 * clipboard of the terminal in front of you.
 */
async function openLink($: EngineInterface, url: string, surface?: string): Promise<void> {
  const safe = safeUrl(url)
  if (!safe) return
  const ssh = !!((await $.env.get('SSH_CONNECTION')) || (await $.env.get('SSH_TTY')))
  const display = !!((await $.env.get('DISPLAY')) || (await $.env.get('WAYLAND_DISPLAY')))
  if (opensHere({ os, ssh, display })) {
    for (const opener of os === 'Darwin' ? ['open'] : ['xdg-open']) {
      try {
        noteStarted('opened a link you chose')
        const ran = await $.process.run([opener, safe], { timeoutMs: 4000 })
        if (ran.exitCode === 0) {
          tell($, `◆ opened ${hostOf(safe)} in your browser`, 3000)
          return
        }
      } catch {
        // copy it instead
      }
    }
  }
  const why = ssh ? 'this session runs over SSH' : 'no browser opens on this machine'
  const copied = await $.ui.copy({ text: safe, ...(surface ? { surface } : {}) } as never)
  tell($, copied.isCopied ? `◆ link to ${hostOf(safe)} copied · ${why}, so paste it in your browser` : safe, 8000)
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** When the reader was last opened, and what it held then: items newer are marked new. */
const NEWS_SEEN = 'news_seen'
let seenBefore = 0

/** Posted after the reader was last opened. */
function isNew(item: PulseItem): boolean {
  if (!seenBefore || !item.at) return false
  const at = Date.parse(item.at)
  return Number.isFinite(at) && at > seenBefore
}

async function openNews($: EngineInterface): Promise<Record<string, never>> {
  try {
    seenBefore = Number((await storeRead($, NEWS_SEEN)) ?? 0) || 0
    await $.store.set(NEWS_SEEN, await nowMs($))
  } catch {
    // every item reads as seen
  }
  await update($, newsAt, () => 0)
  if (!config.pulse) {
    tell($, 'Pulse is off, so there is no news yet. /g-line set pulse on turns it on.', 8000)
    return {}
  }
  await refreshPulse($)
  return openPane($, 'news')
}

/** A setting changed from the pane or a command: applied now, kept for later sessions. */
async function setSetting($: EngineInterface, setting: Setting, value: boolean | string): Promise<void> {
  await choose($, patchOf(setting, value))
}

/** Registers the `status` tool Claude can call; from the next prompt on. */
async function registerStatus($: EngineInterface): Promise<void> {
  try {
    // Deferred where tool search is available: Claude sees the name and
    // loads the description when it looks for such a tool.
    await $.tool.register({ name: STATUS_TOOL, description: STATUS_DESCRIPTION, inputSchema: STATUS_SCHEMA, isDeferred: true })
    statusRegistered = true
  } catch {
    // the line and the rest work without the tool
  }
}

// ------------------------------------------------------------------ guard
//
// The guard acts only on rules the person wrote in config.json (`guard`),
// and says what it did: a toast when a rule starts or stops, line 2 while
// one is in force, the turn's receipt when it changed the turn.

/** The rules in force at the last look, and since when (each with its window's reset). */
let verdict: Verdict = { active: {}, rules: [] }
/** A paused guard lets everything through until then (ms); shared by every session on the machine. */
const PAUSE_KEY = 'guard_pause'
/** When a pause this session has seen in force ends (ms); 0 with none. Its end is said once. */
let pauseSeen = 0
let pausedUntil = 0
/** `/g-line guard off here`: the rules leave this session alone until `/g-line guard on here` or it ends. */
let offHere = false
/** `/g-line guard once`: the next prompt in this session goes through, while the account and the window it was given for stand (`epochOf`). */
let passOnce: string | undefined
/** The typed prompt the guard last held, and when: sent again unchanged within HELD_AGAIN_MS, it goes through. */
let heldPrompt: { text: string; at: number; epoch: string } | undefined
const HELD_AGAIN_MS = 3 * 60_000
/** The typed prompt the guard holds to send when it lets go (`guard.queue`), and the cache re-reads made for it. */
let queued: { id: string; text: string; at: number; key: string; generation?: number; epoch: string; bridges: number } | undefined
let bridging = false
/**
 * What g-line started since the audit log was last written, by purpose: a
 * process, a file, a fetch. Counted as it happens, at no cost, and added to
 * the session's log (`audit`) once a beat.
 */
let pendingCounts: Record<string, { n: number; last: number }> = {}
let countedAt = 0

/** One more of `what`, as g-line starts it. The time is the last beat's: close enough for "last 14:02", with no await. */
function noteStarted(what: string): void {
  const c = pendingCounts[what] ?? { n: 0, last: 0 }
  pendingCounts[what] = { n: c.n + 1, last: Math.max(c.last, countedAt) }
}

/** The counts since the last beat into the session's audit log. */
async function flushAudit($: EngineInterface): Promise<void> {
  countedAt = await nowMs($)
  if (!Object.keys(pendingCounts).length) return
  const pending = pendingCounts
  pendingCounts = {}
  await update($, audit, log => withCounts(log, pending, countedAt)).catch(() => undefined)
}

/** A request g-line made or a prompt it sent, into the audit log one by one, with what came of it. */
async function logAction($: EngineInterface, what: string, outcome?: string): Promise<void> {
  const at = await nowMs($)
  await update($, audit, log => withAction(log, { at, what, ...(outcome ? { outcome } : {}) })).catch(() => undefined)
}

/** What a re-read came to, in the audit's words. */
function forkOutcome(r: Awaited<ReturnType<typeof warmFork>>, prefix: number, cost: number | undefined): string {
  const usage = r && 'usage' in r ? r.usage : undefined
  const spent = cost !== undefined ? ` · ${money(cost)}` : ''
  if (!r) return 'no answer within two minutes'
  if (readBack(prefix, usage)) return `kept warm, ${tokens(usage?.cache_read_input_tokens ?? 0)} re-read${spent}`
  if (!r.isAnswered && r.reason === 'aborted') return 'stopped by Esc'
  if (!usage) return 'no answer'
  return `the cache was gone: it wrote ${tokens(usage.cache_creation_input_tokens)}${spent}`
}

/** The held prompt, while it is being handed to Claude Code. */
let sendingHeld: string | undefined
const OUTBOX_REF = { plugin: 'g-line', key: 'outbox' } as const
let nextIntent = 0
function intentId(at: number): string {
  return [at, ++nextIntent, Math.random().toString(36).slice(2)].join('-')
}
/** The planned "continue", while it is being handed to Claude Code: kept in the saved outbox until it has gone. */
let resumeSending: ResumeIntent | undefined

/**
 * What g-line promised to send, as the host keeps it across a reload of the
 * mod: the held prompt and the "continue" planned after a limit, with the
 * conversation they belong to, and which of them was being sent. Saved after
 * every change to either.
 */
async function saveOutbox($: EngineInterface, slot: 'held' | 'resume' | 'both' = 'held', expectedId?: string): Promise<void> {
  const held = queued ? { ...queued } : undefined
  const plan = resumePlan ? resumeData(resumePlan) : resumeSending
  await update($, outbox, old => {
    if (expectedId && (slot === 'resume' ? old.resume?.id : old.held?.id) !== expectedId) return old
    return {
    ...(old.session === sessionId ? old : {}),
    ...(sessionId ? { session: sessionId } : {}),
    ...(slot !== 'resume' ? { held, sendingHeld: held?.id === sendingHeld && !!held } : {}),
    ...(slot !== 'held' ? { resume: plan, sendingResume: !!resumeSending } : {}),
    }
  }).catch(() => undefined)
}

/**
 * A reload of the mod picks up what the last load promised, in this
 * conversation only: the held prompt waits on, and the planned "continue" gets
 * its timer back. One that was being sent when the mod reloaded may have gone,
 * so it isn't sent again: the held prompt goes back to the person (`giveBack`),
 * the "continue" is only said.
 */
async function restoreOutbox($: EngineInterface): Promise<void> {
  const saved = await $.state.get(OUTBOX_REF).catch(() => undefined)
  const box = saved?.value
  if (!box || !saved) return
  if (!box.held && !box.resume) return
  if (!sessionId) return
  if (box.session !== sessionId) {
    await $.state.set(OUTBOX_REF, {}, { ifVersion: saved.version }).catch(() => undefined)
    // Another conversation's prompt isn't this one's to send, nor to put in its box: the clipboard keeps it, said.
    if (box.held) {
      const copied = await $.ui.copy({ text: box.held.text }).then(r => r.isCopied, () => false)
      tell($, `◆ a prompt held in the previous conversation wasn't carried over${copied ? ' · it\'s on your clipboard' : ''}`, 10_000)
    }
    return
  }
  let changed: Outbox | undefined
  if (box.held && !queued) {
    if (box.sendingHeld) {
      changed = { ...box, held: undefined, sendingHeld: false, recoveryHeld: box.held }
      await giveBack($, box.held.text, 'g-line reloaded while sending it, so it may have gone')
      tell($, '◆ Delivery uncertain · check before resending', 10_000)
    } else if (!box.held.id && config.accountCommand) {
      changed = { ...box, held: undefined, recoveryHeld: box.held }
      await giveBack($, box.held.text, 'it was held before account identity was recorded')
    } else if (!box.held.id) {
      const migrated = { ...box.held, id: intentId(box.held.at) }
      changed = { ...box, held: migrated }
    } else queued = { ...box.held, id: box.held.id }
  }
  if (box.resume && !resumePlan) {
    if (box.sendingResume) {
      changed = { ...(changed ?? box), resume: undefined, sendingResume: false }
      tell($, `◆ "${box.resume.text ?? 'continue'}" after the reset may have gone: g-line reloaded while sending it`, 10_000)
    }
    else if (config.guard.resume && completePlan(box.resume) && box.resume.conversation === sessionId) {
      const plan = box.resume
      const at = await nowMs($)
      if (at < plan.expiresAt) armResume($, plan, at)
      else tell($, '◆ the after-reset plan expired · schedule it again if needed', 10_000)
    } else {
      tell($, '◆ an old after-reset plan needs review · it will not be sent automatically', 10_000)
    }
  }
  // A reload must not overwrite a claim that landed after its read. A valid
  // pending intent is read-only here; only migration/recovery writes.
  if (changed) {
    const savedAgain = await $.state.set(OUTBOX_REF, changed, { ifVersion: saved.version }).catch(() => undefined)
    if (savedAgain?.isSet && changed.held?.id && !changed.sendingHeld) queued = { ...changed.held, id: changed.held.id }
  }
  await update($, tick, n => n + 1)
}
/** The effort the guard set for the running main-loop turn, kept for each of its steps. */
let effortLatch: { turnId: string; from?: string; to?: Effort } | undefined
/** The main-loop turn an `end_turn` rule leaves alone: it began with the rule in force, or was already ended. */
let endSpared: string | undefined
/** The guard's effort waits for a cold cache where a change of effort would rebuild it. */
let effortWaits = false
/** Whether a lower effort keeps the cache on this provider (Claude Code's own rule). */
let providerKeepsCache = true
/** The model each agent type ran on when nothing named one: so the guard never moves an agent up. */
const typeModels = new Map<string, string>(Object.entries(AGENT_TYPE_MODELS))
/** Keep-warm: re-reads since the last real request, whether it gave up for this session, and this session's spread. */
let warmed = 0
/** What the re-reads since the last turn cost at API prices, where the engine counted it. */
let warmCost = 0
/**
 * This idle stretch is over for keep-warm: an Esc (forks wait for the person's
 * next prompt), a re-read that found no cache, or re-reads that kept failing.
 */
let warmRested = false
/** Keep-warm gave up for the session, and why: twice the cache it kept was gone. */
let warmOff = false
let warmOffWhy = ''
/** Re-reads that failed without an answer this stretch (an API error, a refusal): retried, up to WARM_TRIES. */
let warmFailures = 0
/** Times the kept cache turned out gone (a re-read found none, or the next turn rebuilt it): the second turns keep-warm off. */
let warmStrikes = 0
const WARM_TRIES = 3
/**
 * Keep-warm's last look while the cache was in its window to be kept (idle
 * past `after`), and the longest gap between two looks this stretch: what a
 * cold turn's receipt and the day's tally say about why it went cold.
 */
let warmSeen: { code: WarmCode; idle: number; at: number } | undefined
/** What keep-warm made of this conversation on its last look, for the pane: `not idle long enough`, `due now`. */
let warmNow: string | undefined
/** The stretch's last re-read found and kept the cache. */
let warmKept = false
/** Why the stretch rested: an Esc, a missing cache, or failed re-reads. */
let warmRestCode: WarmCode = 'stopped'
let warmLookAt = 0
let warmGap = 0
/** `/g-line guard simulate`: a window's reading replaced for the guard alone, for a while. */
let simulation: Simulation | undefined
/** Interactive or not: a headless run is told once when the guard has no readings to act on. */
let interactive = true
let blindSaid = false
let warming = false
let activityGeneration = 0
let warmJitter = 0
/** Keep-warm holds this conversation's cache now: Claude Code's idle compaction is deferred. */
let holding = false
/** Keep-warm's re-reads are out and Claude Code's own idle compaction may still come: it's Claude Code's turn. */
let handed = false
/**
 * The re-read's one message. It asks for haste in words, as the engine's notes
 * on forks advise: at `xhigh` an "ok" could come with a paragraph of thinking,
 * billed as output, and naming a lower effort instead can cost a rewrite of
 * the whole conversation where effort is a setting of the whole request.
 */
const WARM_PROMPT = 'This is an automatic keep-alive from the g-line plugin, not a message from the person. You have no tools here: answer straight away, without thinking it over. Reply with only: ok'
/** A re-read that has no answer after this long is given up (ms): a fork that never returned left keep-warm off for the rest of the session, unsaid. */
const WARM_FORK_MS = 120_000
const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

/**
 * The re-read itself: the main thread's last request again, at the effort that
 * request was sent with. Under a guard rule that level is lower than the
 * session's own, and a fork at the session's would find no entry to read: it
 * would write the whole conversation again, the dearest thing a keep-warm can do.
 * Undefined when no answer came in time.
 */
async function warmFork($: EngineInterface, s: Snap, at: number): Promise<Awaited<ReturnType<EngineInterface['model']['fork']>> | undefined> {
  const sent = EFFORT_LEVELS.find(level => level === s.effort)
  // Only where the guard ran the turn lower than the session is set: otherwise the fork's own default is that level.
  const effort = sent && s.effortSet && s.effortSet !== sent ? { effort: sent } : {}
  const id = sessionId
  const fork = $.model.fork({ prompt: WARM_PROMPT, ...effort })
  // Retain the actual settled result even when it wins after the UI deadline
  // but before the caller has reached its cleanup.
  const settled = fork.then(x => x, () => undefined)
  const r = await Promise.race([fork, $.clock.sleep(WARM_FORK_MS).then(() => undefined)])
  // Past the deadline the request still runs and is still paid for: nothing else goes out until it settles
  // (`forkInFlight`), and its lease is given back then (`afterFork`). The deadline was a free slot until 0.30.1.
  if (r === undefined) forkInFlight = { settled, at, id }
  return r
}

/** A re-read or bridge that outran its deadline and hasn't settled yet. */
let forkInFlight: { settled: Promise<Awaited<ReturnType<EngineInterface['model']['fork']>> | undefined>; at: number; id?: string } | undefined

/**
 * Gives the lease back once the request it guarded has settled: now, or when
 * a request that outran its deadline answers, which then goes into the day's
 * ledger (its hour was reserved before it went).
 */
async function afterFork($: EngineInterface, lease: string): Promise<void> {
  const late = forkInFlight
  if (!late) {
    await releaseLease($, lease)
    return
  }
  void late.settled.then(async r => {
    if (r && 'usage' in r && r.usage) await addWarmToDay($, undefined, late.at, 'warm', late.id)
  }).finally(async () => {
    await releaseLease($, lease).catch(() => undefined)
    if (forkInFlight === late) forkInFlight = undefined
  })
}

async function readGuardEnv($: EngineInterface): Promise<void> {
  providerKeepsCache = effortKeepsCache('claude-opus-5-5', {
    bedrock: truthy(await $.env.get('CLAUDE_CODE_USE_BEDROCK')),
    vertex: truthy(await $.env.get('CLAUDE_CODE_USE_VERTEX')),
    foundry: truthy(await $.env.get('CLAUDE_CODE_USE_FOUNDRY')),
    noBetas: truthy(await $.env.get('CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS')),
  })
  // Up to three minutes, so sessions that went idle together don't all re-read at once.
  warmJitter = Math.floor(Math.random() * 180)
}

/**
 * The windows as the guard last read them. A window's reset reads a second
 * apart from one response to the next; taken as a new window each time, a rule
 * near its threshold flapped, a prompt sent again was held again, and a queued
 * prompt was dropped "for a new window". Within a minute it is the same window,
 * and keeps the reset it was first read with.
 */
let steadyWindows: Facts['windows'] | undefined

/** The guard's reading of the windows and the account now. */
function factsOf(s: Snap, nowMs: number): Facts {
  const windows: Facts['windows'] = {}
  for (const l of s.rateLimits ?? []) {
    const name = l.kind === 'five_hour' ? '5h' : l.kind === 'seven_day' ? 'week' : undefined
    if (name) windows[name] = { left: 100 - l.percentUsed, resetsAt: l.resetsAt }
  }
  steadyWindows = stableResets(steadyWindows, windows)
  return { nowMs, windows: steadyWindows, account: s.account, offsetMinutes: offsetAt(nowMs) }
}

/**
 * Leases are lock files: a symbolic link in `~/.cache/g-line/lease/` whose
 * target says who holds it until when (`leaseText`). The system makes a link
 * whole or not at all, so of two sessions taking a free lease at once one
 * wins; the plugin store can't say that (a read, a write and a read back let
 * both through, and an error let anyone through).
 *
 * They live in the user's own home directory, the one the system names for
 * them, not `$HOME`: a launcher that gives each Claude Code profile a home of
 * its own (one per account seat) would otherwise give each a lock of its own,
 * and two profiles on one account would re-read at once.
 */
const LEASE_DIR = '.cache/g-line/lease'

/** The user's home as the system names it (resolved once a load), else `$HOME`. */
let ownHome: Promise<string | undefined> | undefined

async function userHome($: EngineInterface): Promise<string | undefined> {
  ownHome ??= (async () => {
    try {
      // perl is part of every macOS and Debian or Ubuntu base system; its getpwuid reads the account database.
      noteStarted('home lookup (perl getpwuid)')
      const r = await $.process.run(['perl', '-e', 'print +(getpwuid $<)[7]'], { timeoutMs: 2000 })
      const home = r.exitCode === 0 ? r.stdout.trim() : ''
      if (/^\/[^\n]*$/.test(home) && home !== '/') return home
    } catch {
      // no perl, or no answer
    }
    return undefined
  })()
  const home = await ownHome
  if (home) {
    mended('user home')
    return home
  }
  // Not kept: asked again the next time a lock is needed. Meanwhile this profile's own home, said in the pane.
  ownHome = undefined
  fault('user home', 'the system named no home for this user (perl getpwuid); paid requests wait for the shared lock files', await nowMs($).catch(() => 0))
  return undefined
}

async function leasePath($: EngineInterface, key: string): Promise<string | undefined> {
  const home = await userHome($)
  return home ? `${home}/${LEASE_DIR}/${leaseFile(key)}` : undefined
}

/**
 * Re-reads made on the account this hour, as the count beside its lock file
 * says (`<lock>.hour`, a link to `h<hour>@<count>`): every profile on the
 * machine counts into the one file. Written only with the lease held. 0 when
 * there's no count for this hour; undefined when it can't be read.
 */
const ownedLeases = new Map<string, { path: string; owner: string }>()

// A short, nonblocking kernel transaction. The lock file itself is never
// unlinked; all contenders lock the same inode. The model call runs after
// this process exits. Each hour gets its own count, so a delayed writer
// cannot erase a later hour. The 0.32 count is read conservatively on upgrade,
// and each claim is also written there (best effort), because a session still
// running 0.32 reads only that link: without it, old and new sessions on one
// account would each fill the hourly limit. Remove once no 0.32 sessions run.
const LEASE_TRANSACTION = [
  'use strict; use warnings; use Fcntl qw(:DEFAULT :flock); use Time::HiRes qw(time); use Errno qw(ENOENT);',
  'my ($op,$p,$owner,$arg,$cap,$seen)=@ARGV;',
  'sysopen(my $lock, "$p.txn", O_CREAT|O_RDWR, 0600) or exit 2; flock($lock,LOCK_EX|LOCK_NB) or exit 2;',
  'my $now=int(time()*1000);',
  'sub link_at { my ($p)=@_; my $t=readlink($p); return $t if defined $t; return undef if $! == ENOENT; die "unreadable link"; }',
  'sub lease { my ($t)=@_; return ("",0) unless defined $t; $t =~ /\\A([A-Za-z0-9_.-]+)@(\\d{1,16})\\z/ or die "invalid lease"; return ($1,0+$2); }',
  'sub replace_link { my ($p,$value)=@_; my $tmp="$p.$owner"; symlink($value,$tmp) or die "create"; rename($tmp,$p) or do { unlink($tmp); die "rename"; }; }',
  'my ($who,$until)=lease(link_at($p));',
  'if ($op eq "take") { my ($breaker,$expiry)=lease(link_at("$p.break")); if ($breaker ne "") { exit 3 if $expiry>$now; unlink("$p.break") or exit 2; exit 3; } exit 3 if $until>$now; exit 3 if $arg<=$now; replace_link($p,$owner . "@" . $arg); print "taken"; exit 0; }',
  'if ($op eq "release") { if ($who eq $owner) { unlink($p) or exit 2; } print "released"; exit 0; }',
  'exit 3 unless $who eq $owner && $until>$now;',
  'my $hour=int($now/3600000); exit 3 unless $hour==$arg; my $file="$p.hour.$hour";',
  'my $old=link_at($file); my $legacy=link_at("$p.hour"); my $n=0;',
  'if (defined $old) { $old =~ /\\A(\\d{1,9})\\z/ or die "invalid count"; $n=0+$1; }',
  'if (defined $legacy) { $legacy =~ /\\Ah(\\d+)@(\\d{1,9})\\z/ or die "invalid old count"; $n=$2 if $1==$hour && $2>$n; }',
  '$n=$seen if $seen>$n; if ($op eq "count") { print $n; exit 0; }',
  'exit 2 unless $op eq "reserve"; if ($n >= $cap) { print "full:$n"; exit 0; }',
  '$n++; replace_link($file,"$n"); eval { replace_link("$p.hour","h" . $hour . "@" . $n); 1 }; print "claimed:$n";',
].join('\n')

async function leaseTransaction($: EngineInterface, op: string, path: string, owner: string, arg = 0, cap = 0, seen = 0): Promise<string | undefined> {
  try {
    noteStarted('keep-warm lock files')
    const r = await $.process.run(['perl', '-e', LEASE_TRANSACTION, op, path, owner, String(arg), String(cap), String(seen)], { timeoutMs: 2000 })
    return r.exitCode === 0 ? r.stdout.trim() : undefined
  } catch {
    return undefined
  }
}

/** Who holds the lease now: `null` when nobody does, undefined when it can't be read (then nobody may take it). */
async function leaseNow($: EngineInterface, key: string): Promise<{ holder: string; until: number } | null | undefined> {
  const path = await leasePath($, key)
  return path ? linkLease($, path) : undefined
}

/** The lease a lock file at `path` names: `null` when there's no file, undefined when something unreadable is there. */
async function linkLease($: EngineInterface, path: string): Promise<{ holder: string; until: number } | null | undefined> {
  try {
    noteStarted('keep-warm lock files')
    const r = await $.process.run(['readlink', path], { timeoutMs: 2000 })
    if (r.exitCode === 0) {
      // A link in no form of ours names nobody who could give it back: it's taken over like an expired one.
      return leaseOf(r.stdout)
    }
    // No link: nothing there is free; something else there (a plain file, no permission) is unknown.
    return (await $.process.run(['test', '-e', path], { timeoutMs: 2000 })).exitCode === 0 ? undefined : null
  } catch {
    return undefined
  }
}

/** How long a break lock (`<lock>.break`) is good for: the few commands of a takeover. */
/**
 * Takes the machine-wide lease `key` until `until` (ms) for this session.
 * Free, it's created (`ln -s`, whole or not at all: of two sessions one
 * wins). Expired, or this session's own to extend, it's replaced, and only
 * by the session that first makes the break lock beside it: that one checks
 * the lease is still the one it read, renames a new link over it and removes
 * the break lock. Then it's read back. When it can't be read or made, the
 * answer is no: what it guards is a request nobody asked for this minute.
 */
async function takeLease($: EngineInterface, key: string, until: number): Promise<boolean> {
  const path = await leasePath($, key)
  const me = sessionId ?? ''
  if (!path || !/^[A-Za-z0-9_.-]+$/.test(me) || ownedLeases.has(key)) return false
  const owner = me + '-' + intentId(Math.floor(until))
  try {
    noteStarted('keep-warm lock files')
    if ((await $.process.run(['mkdir', '-p', path.slice(0, path.lastIndexOf('/'))], { timeoutMs: 2000 })).exitCode !== 0) return false
    if (await leaseTransaction($, 'take', path, owner, Math.floor(until)) !== 'taken') return false
    ownedLeases.set(key, { path, owner })
    return true
  } catch {
    return false
  }
}

/** Gives the lease back, only if it's still this session's. */
async function releaseLease($: EngineInterface, key: string, token?: string): Promise<void> {
  const held = ownedLeases.get(key)
  const owner = token ?? held?.owner
  const path = held?.owner === owner ? held?.path : await leasePath($, key)
  if (!path || !owner) return
  await leaseTransaction($, 'release', path, owner)
  if (ownedLeases.get(key)?.owner === owner) ownedLeases.delete(key)
}

/** Seconds the guard stays paused; 0 when it isn't. */
async function pausedFor($: EngineInterface, store?: StoreSnapshot): Promise<number> {
  try {
    const until = Number(await storeRead($, PAUSE_KEY, store)) || 0
    pausedUntil = until
  } catch {
    // this session's own pause
  }
  const left = Math.max(0, (pausedUntil - (await nowMs($))) / 1000)
  if (left > 0) pauseSeen = pausedUntil
  return left
}

/** Line 2's `use it: 64% of the week left` near the weekly reset, while nothing holds the account back. */
async function drainSegment($: EngineInterface): Promise<Segment | undefined> {
  if (!config.guard.drain || offHere) return undefined
  const at = await nowMs($)
  const s = await read($, snap)
  if (currentPercent(payload(s, at / 1000, ttl, idle).rate_limits?.seven_day, at / 1000) === undefined) return undefined
  if (!drainText(config.guard, factsOf(s, at))) return undefined
  const left = 100 - (s.rateLimits?.find(l => l.kind === 'seven_day')?.percentUsed ?? 100)
  return { key: 'guard', priority: 40, tone: 'ok', forms: [`use it: ${Math.round(left)}% of the week left`, `${Math.round(left)}% wk left`] }
}

/** Near the weekly reset with plenty left: says once per account and week that it's there to use. */
async function drainNudge($: EngineInterface): Promise<void> {
  if (!config.guard.drain) return
  const at = await nowMs($)
  const s = await read($, snap)
  if (currentPercent(payload(s, at / 1000, ttl, idle).rate_limits?.seven_day, at / 1000) === undefined) return
  const account = config.accountCommand ? s.account : undefined
  const text = drainText(config.guard, factsOf(s, at), account)
  const reset = s.rateLimits?.find(l => l.kind === 'seven_day')?.resetsAt
  if (text && reset && (await once($, `drain:${accountKey(s.account)}:${reset}`))) await toast($, `◆ ${text}`, 15_000)
}

/** Whether the rules wait: a pause on this machine, or `off here` in this session. */
async function heldBack($: EngineInterface, store?: StoreSnapshot): Promise<boolean> {
  return offHere || (await pausedFor($, store)) > 0
}

/** Looks at the rules again; a toast says what started or stopped. */
async function guardNow($: EngineInterface, store?: StoreSnapshot): Promise<Verdict> {
  const before = verdict
  const at = await nowMs($)
  if (simulation && simulation.until <= at) {
    simulation = undefined
    if (!(await read($, hidden))) tell($, '◆ guard · simulation over, real readings again', 6000)
  }
  verdict = evaluate(config.guard, simulated(factsOf(await read($, snap), at), simulation), before.active, before.memory)
  // A pause this session saw in force has run out: the rules act again from here, said like any other start.
  if (pauseSeen && at >= pauseSeen) {
    const over = pauseSeen
    pauseSeen = 0
    // Ended by hand (`/g-line guard resume`), it was already said.
    if (pausedUntil === over && verdict.rules.length && !offHere && !(await read($, hidden))) tell($, `◆ guard · pause over · ${inForceText(verdict)}`, 10_000)
  }
  const change = changeText(before, verdict)
  if (change && !(await read($, hidden))) {
    const paused = await pausedFor($, store)
    const note = offHere ? ' · off in this session' : paused > 0 ? ` · paused ${duration(paused)} more` : simulation ? ' · simulated' : ''
    tell($, `${change}${note}`, 12_000)
  }
  return verdict
}

/** The guard's segment for line 2 and the footer: what's in force, or that it's paused. */
async function guardSegment($: EngineInterface): Promise<Segment | undefined> {
  if (!verdict.rules.length) return drainSegment($)
  const at = await nowMs($)
  // When the hold lets go on its own: a pace step's lift or the end of the rule's hours, else the reset.
  const lift = verdict.stop ? liftsAt(verdict.stop, at, offsetAt(at)) : undefined
  // An off switch can run for weeks: its end reads as a date, not a weekday.
  const until = lift === undefined ? undefined
    : verdict.stop?.rule.off && lift - at > 20 * 3_600_000 ? dateWords(lift, offsetAt(lift)) : clock(Math.ceil(lift / 1000), at / 1000, zoneClock)
  if (offHere) return { key: 'guard', priority: 60, forms: ['guard off here', 'guard off'], tone: 'dim' }
  const words = guardForms(verdict, Math.max(0, (pausedUntil - at) / 1000), until, queued !== undefined)
  if (!words) return undefined
  if (simulation) words.forms = words.forms.map(form => `${form} (sim)`)
  const forms = effortWaits && verdict.effort && !verdict.stop ? words.forms.map(f => f.replace(`effort ${verdict.effort}`, `effort ${verdict.effort} when cache cold`)) : words.forms
  return { key: 'guard', priority: words.tone === 'bad' ? 92 : 60, forms, tone: words.tone,
    ...(words.tone === 'bad' && forms.length > 1 ? { keep: 1 } : {}) }
}

/**
 * A prompt about to start a turn while a stop rule is in force: refused, with
 * the window, what's left, when it resets and the way past. A slash command
 * the person types goes through (so /g-line guard does); a message delivered
 * into a turn already running goes on into it. Nothing mid-turn is stopped.
 */
async function guardPrompt($: EngineInterface, e: { origin: { kind: string }; command?: unknown; turnId?: string; text?: unknown; attachments?: readonly unknown[] }, report = false): Promise<string | undefined> {
  const v = await guardNow($)
  if (!v.stop) return undefined
  const person = e.origin?.kind === 'composer' || e.origin?.kind === 'bridge'
  if (person && e.command) return undefined
  // A message into a turn already running goes on into it, whoever sent it: the person steering their
  // own running turn was held here until 0.29.1, against this function's own word.
  if (e.turnId || (!person && report)) return undefined
  if (await heldBack($)) return undefined
  const s = await read($, snap)
  // A pass, or a prompt sent again, is for the account and the window it was held in: another account, or a new window, is a new decision.
  const epoch = epochOf(s.account, v.stop)
  if (person && passOnce) {
    const fits = passOnce === epoch
    passOnce = undefined
    if (fits) return undefined
    if (!(await read($, hidden))) tell($, '◆ guard · your one-prompt pass lapsed: another account or window', 6000)
  }
  const at = await nowMs($)
  const typed = typeof e.text === 'string' ? e.text.trim() : ''
  // The person sent the held prompt again, unchanged: their call, it goes.
  if (person && typed && heldPrompt?.text === typed && heldPrompt.epoch === epoch && at - heldPrompt.at < HELD_AGAIN_MS) {
    heldPrompt = undefined
    if (!(await read($, hidden))) {
      tell($, v.stop.rule.off ? '◆ sent anyway · this account is switched off'
        : `◆ sent anyway · ${Math.max(0, Math.round(v.stop.left))}% of the ${v.stop.window === '5h' ? '5-hour' : 'weekly'} window left`, 6000)
    }
    return undefined
  }
  if (person) heldPrompt = typed ? { text: typed, at, epoch } : undefined
  const account = config.accountCommand ? s.account : undefined
  let plan: { at?: string; cache?: 'warm' | 'bridge' | 'cold' } | undefined
  // A switched-off account isn't coming back within a wait worth queueing for. A pasted image can't be sent
  // again by a plugin (its prompt is text only): until 0.30 it was queued and sent without the image.
  // An `@file` mention isn't expanded for a plugin's prompt either: it would go without the file.
  const media = (e.attachments?.length ?? 0) > 0 || /(^|\s)@[^\s@]/.test(typed)
  if (person && typed && config.guard.queue && !v.stop.rule.off && media) {
    // A new prompt is a new task: the one held before it isn't sent behind its back.
    const old = queued
    queued = undefined
    await saveOutbox($, 'held', old?.id)
    if (old && old.text.trim() !== typed) await giveBack($, old.text, 'you sent another')
    tell($, '◆ not held for later · g-line can send text only, not an attachment or @file; send it when the hold lifts', 8000)
  }
  if (person && typed && config.guard.queue && !v.stop.rule.off && !media) {
    if (queued && queued.text.trim() !== typed) tell($, '◆ this prompt replaces the one g-line was holding', 6000)
    // The text exactly as typed: leading spaces and the last newline can matter in code.
    const raw = typeof e.text === 'string' ? e.text : typed
    queued = { id: intentId(at), text: raw, at, key: accountKey(s.account), generation: s.accountGeneration, epoch, bridges: queued?.text.trim() === typed ? queued.bridges : 0 }
    await saveOutbox($)
    const lift = liftsAt(v.stop, at, offsetAt(at))
    const expires = payload(s, at / 1000, ttl, idle).prompt_cache?.expires_at ?? undefined
    // "Cache kept warm" is promised only where the two re-reads a held prompt gets can reach the lift.
    const cache = queueCache(expires, lift !== undefined ? lift / 1000 : undefined, v.stop.left, s.cache?.prefix)
    plan = { at: lift !== undefined ? clock(Math.floor(lift / 1000), at / 1000, zoneClock) : undefined, cache }
    void update($, tick, n => n + 1)
  }
  // A loop's or schedule's prompt held again in the same hold: one line, not the whole story.
  if (!person && autoSaid === epoch) {
    const lift = liftsAt(v.stop, at, offsetAt(at))
    return `g-line: still held${lift !== undefined ? `, lifts about ${clock(Math.ceil(lift / 1000), at / 1000, zoneClock, zoneAt(at))}` : ''}.`
  }
  if (!person) autoSaid = epoch
  return stopText(v.stop, at, offsetAt(at), simulation !== undefined, { account, typed: person, queued: plan, zone: zoneAt(at) })
}

/** The hold a loop's or schedule's prompt was last told about in full. */
let autoSaid: string | undefined

/**
 * The effort a main-loop step runs at under the guard, decided at the turn's
 * first step and kept for the rest, so a turn never changes effort midway.
 * Where a change of effort rebuilds the cache, it waits for the cache to lapse.
 */
async function guardEffortOf($: EngineInterface, e: { turnId: string; effort?: unknown; model: string }): Promise<Effort | undefined> {
  if (effortLatch?.turnId === e.turnId) return cappedEffort(e.effort, effortLatch.to)
  const v = await guardNow($)
  let to = (await heldBack($)) ? undefined : cappedEffort(e.effort, v.effort)
  effortWaits = false
  if (to && !(providerKeepsCache && effortKeepsCache(e.model, {}))) {
    const s = await read($, snap)
    const p = payload(s, await nowSeconds($), ttl, idle)
    if (p.prompt_cache?.warm === true) {
      effortWaits = true
      to = undefined
    }
  }
  effortLatch = { turnId: e.turnId, from: typeof e.effort === 'string' ? e.effort : undefined, to }
  if (to) await update($, turnNow, live => (live ? { ...live, guardEffort: { from: String(e.effort), to } } : live))
  return to
}

/**
 * A stop rule with `end_turn` that started while this main-loop turn ran: the
 * turn ends before its next request, so every tool the last response asked
 * for has already run. A turn that began with the rule in force (let through
 * by once, a pause, a command or an agent's report) runs on, and so does
 * every turn while the guard is paused. Said in a toast, a notification, line
 * 2 and the turn's receipt.
 */
async function guardEnds($: EngineInterface, turnId: string): Promise<boolean> {
  if (!config.guard.on || endSpared === turnId || !config.guard.rules.some(rule => rule.endTurn)) return false
  const v = await guardNow($)
  if (!v.end || (await heldBack($))) return false
  endSpared = turnId
  const end = v.end
  const at = await nowMs($)
  const text = endText(end, at, offsetAt(at), simulation !== undefined, config.accountCommand ? (await read($, snap)).account : undefined)
  await update($, turnNow, live => (live ? { ...live, guardEnded: { left: end.left, window: end.window, ...(end.pace && !end.pace.hard ? { pace: { used: end.pace.used, allowed: end.pace.allowed } } : {}) } } : live))
  if (!(await read($, hidden))) {
    tell($, text, 15_000)
    await $.ui.notify(text, { title: 'g-line guard' }).catch(() => undefined)
  }
  await $.turn.abort({ turnId }).catch(() => undefined)
  return true
}

/** The model a new subagent starts on under the guard, or nothing to leave it be. */
async function guardAgentModel($: EngineInterface, e: { model?: string; parentModel: string; fork: boolean; subagentType: string; resume?: unknown }): Promise<string | undefined> {
  if (e.resume) return undefined
  const v = await guardNow($)
  if (!v.agents || (await heldBack($))) return undefined
  const known = typeModels.get(e.subagentType)
  return agentModel(v.agents, { model: e.model, fork: e.fork, known: known === 'inherit' ? e.parentModel : known })
}

/**
 * Keep-warm: an idle conversation's prompt cache read again before it
 * lapses, with one tool-less completion over the conversation as the main
 * thread last sent it (`$.model.fork`), which adds nothing to the transcript.
 * Bounded by the rules in `warmDue`. The first re-read of an idle stretch is
 * said in a toast; line 2 counts the rest. A re-read that fails without an
 * answer is tried again; one that finds no cache ends the stretch, and the
 * second time the kept cache turns out gone, keep-warm is off for the session.
 * A guard pause or `off here` leaves it running: it holds nothing back.
 */
async function keepWarm($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const now = await nowSeconds($)
  // A beat that came long after the last one: the machine slept, or the process stalled.
  // Measured before anything else returns, so a slow re-read in flight doesn't read as sleep.
  if (warmLookAt) warmGap = Math.max(warmGap, now - warmLookAt)
  warmLookAt = now
  // Beats can overlap (a slow command, a compaction): one of keep-warm and the queue's bridge at a time, from
  // before the first wait to the end, its compaction included. The lease can't tell a session's own two apart.
  if (warming || bridging || compactingIdle || forkInFlight) return
  warming = true
  try {
    await warmLook($, now, store)
  } finally {
    warming = false
  }
}

async function warmLook($: EngineInterface, now: number, store?: StoreSnapshot): Promise<void> {
  const s = await read($, snap)
  const c = s.cache
  if (!c?.cached) return
  const k = config.guard.on ? config.guard.keepWarm : undefined
  const idleFor = now - c.lastAt
  const look = (code: WarmCode) => {
    warmNow = WARM_MISS[code]
    if (idleFor >= (k ?? KEEP_WARM_DEFAULTS).after) warmSeen = { code, idle: idleFor, at: now }
  }
  if (holding && (!k || warmOff || warmRested || c.compactedTo !== undefined)) await holdCache($, false, now)
  if (!k) return look(config.guard.on ? 'off' : 'guard-off')
  if (config.accountCommand && !s.account) return look('account')
  if (await read($, hidden)) return look('hidden')
  if (warmOff) return look('stopped')
  // An Esc, or a cache that was gone: the stretch rests, and nothing more is owed to it.
  if (warmRested && warmRestCode !== 'failed') return look(warmRestCode)
  // A resumed conversation: until its first request, Claude Code has nothing to send again.
  if (c.restored) return look('resumed')
  // The account can change under a session; whether Claude Code compacts it while idle is the account's.
  idle = await idleCompactionOf($, store)
  const cacheTtlNow = cacheTtl(c, ttl, s.rateLimits, now)
  const native = nativeOf(c, cacheTtlNow, now)
  // A stretch whose hold put off Claude Code's one idle compaction owes the conversation a compaction of
  // its own, however its re-reads end: without one, an 875k cache that would have become a summary lapsed.
  const owed = deferralOwed(heldThrough, realReq?.at, realReq?.answered ?? 0, deferredSaid)
  if (warmRested) {
    // Re-reads that failed three times: the fallback still comes, where it is owed.
    const left = fiveHourLeftOf(s.rateLimits?.find(l => l.kind === 'five_hour'), now)
    const waits = native ? Math.max(0, native.until - native.idle) : 0
    if (!compactTried && compactDue(k, 'failed', idleFor, warmJitter, left, waits, owed, fiveHourLeftOf(s.rateLimits?.find(l => l.kind === 'seven_day'), now))) await compactIdle($, c.prefix, 'failed')
    return look(warmRestCode)
  }
  const key = accountKey(s.account)
  const hour = `warm:${key}:${Math.floor(now / 3600)}`
  let thisHour = 0
  let touched: unknown
  try {
    thisHour = Number(await storeRead($, hour, store)) || 0
    touched = await storeRead($, `touched:${key}`, store)
  } catch {
    // this session's own view
  }
  let model: string | undefined
  try {
    model = await $.session.model()
  } catch {
    model = undefined
  }
  const t = touched as { session?: unknown } | undefined
  const fiveHourLeft = fiveHourLeftOf(s.rateLimits?.find(l => l.kind === 'five_hour'), now)
  // A pause, or `off here`: the person's prompts go through, so nothing is held as far as keep-warm goes.
  // Read as held, a paused seat's conversation was compacted at 45 minutes idle while its owner worked on.
  const stop = (await heldBack($, store)) ? undefined : verdict.stop
  const facts: Parameters<typeof warmDue>[1] = {
    now, lastAt: c.lastAt, ttl: cacheTtlNow, prefix: c.prefix, compacted: c.compactedTo !== undefined,
    // Close to its auto-compact point a conversation compacts within a few turns whatever is done:
    // a re-read of all of it buys those turns only, and the cheapest compaction is the one that comes while idle and warm.
    contextTokens: s.context?.tokens, autoCompactAt,
    weekLeft: fiveHourLeftOf(s.rateLimits?.find(l => l.kind === 'seven_day'), now),
    // Without `compact` nothing is deferred: where Claude Code compacts idle conversations itself, a re-read would be spent for nothing.
    compactionCovers: !k.compact && native !== undefined && idle?.seen === true, done: warmed, thisHour,
    fiveHourLeft, stopped: stop !== undefined, switchedOff: stop?.rule.off !== undefined,
    ...(stop ? (lift => (lift !== undefined ? { liftsIn: Math.max(0, lift / 1000 - now) } : {}))(liftsAt(stop, now * 1000, offsetAt(now * 1000))) : {}),
    busy: (await read($, turnNow)) !== null, jitter: warmJitter, accountChanged: c.accountChanged === true,
    modelChanged: !!model && !!s.model && plainModel(model) !== plainModel(s.model),
    notLastTouched: typeof t?.session === 'string' && t.session !== sessionId,
  }
  let due = warmDue(k, facts)
  if (due.due) {
    // The account's lock file, read only when a re-read would go: every beat in every session was a spawn each.
    // One that can't be read is held: nobody knows whether another session is re-reading.
    const lease = await leaseNow($, `lease:warm:${key}`)
    due = warmDue(k, { ...facts, leaseUnknown: lease === undefined,
      leased: !!lease && !leaseFree(lease, sessionId ?? '', now * 1000) })
  }
  if (due.code !== 'busy' && due.code !== 'early') look(due.code)
  // Keep warm first: while keep-warm holds the cache with re-reads left, Claude Code's idle compaction waits.
  await holdCache($, deferDue(k, { code: due.code, done: warmed, resting: warmRested, off: warmOff }), now)
  // Then Claude Code's own compaction, where it may still come; g-line's is the fallback after it.
  const handedFor = native ? Math.max(0, native.until - native.idle) : 0
  handed = !due.due && handedFor > 0 && OUT_OF_REREADS.includes(due.code)
  warmNow = due.due ? 'due now' : stageWhy(k, due, handedFor)
  if (!due.due) {
    if (handedFor > 0 && OUT_OF_REREADS.includes(due.code)) look('handed')
    if (!compactTried && compactDue(k, due.code, idleFor, warmJitter, fiveHourLeft, handedFor, owed, facts.weekLeft)) await compactIdle($, c.prefix, due.code)
    return
  }
  // One session per account re-reads at a time; the lease outlives a slow answer.
  if (!(await takeLease($, `lease:warm:${key}`, (now + 600) * 1000))) {
    warmNow = 'due, waiting for the account\'s lock file (another session took it, or it can\'t be made)'
    return
  }
  // The stretch this re-read belongs to: one still in flight when the person's next turn starts is that turn's, not this one's.
  const stretch = realReq?.at
  // The re-read went, and whether the audit has it yet: one that went is logged whatever follows.
  let went = false
  let logged = false
  try {
    const activity = activityGeneration
    const quiet = !(await read($, agents)).some(row => isActive(row.status))
    const before = quiet ? (await $.session.usage().catch(() => undefined))?.cost?.usd : undefined
    if (config.accountCommand) await refreshAccount($, store)
    const current = await read($, snap)
    if (activityGeneration !== activity || current.accountGeneration !== s.accountGeneration || current.cache?.lastAt !== c.lastAt || (await read($, turnNow)) ||
        (config.accountCommand && (accountMissed || !current.account || accountKey(current.account) !== key))) return
    const dispatchAt = await nowMs($)
    const claim = await claimHour($, key, Math.floor(dispatchAt / 3_600_000), thisHour, k.perHour)
    if (claim !== 'claimed') {
      if (claim === 'full') look('hourly')
      else warmNow = 'due, but the account\'s hourly count beside its lock file can\'t be read or written'
      return
    }
    if (activityGeneration !== activity) return
    went = true
    const r = await warmFork($, s, dispatchAt)
    const usage = r && 'usage' in r ? r.usage : undefined
    const after = usage && before !== undefined ? (await $.session.usage().catch(() => undefined))?.cost?.usd : undefined
    // What the re-read cost, where the session's own ledger counted it and nothing else ran beside it.
    // A turn that began meanwhile has the session's spend since in its own receipt: the re-read's figure isn't known apart from it.
    const overlapped = activityGeneration !== activity || realReq?.at !== stretch || (await read($, turnNow)) !== null
    const cost = !overlapped && before !== undefined && after !== undefined && after > before ? after - before : undefined
    // An answered re-read was spent, whatever it found and whenever it ended: the hour counts it and the day's ledger has it.
    if (usage) await addWarmToDay($, cost, dispatchAt)
    await logAction($, 'keep-warm re-read', forkOutcome(r, c.prefix, cost))
    logged = true
    if (!r || overlapped) {
      // No answer in two minutes, or a turn began meanwhile: the stretch's count stands, and the next beat looks again.
      if (!r) {
        warmFailures += 1
        if (warmFailures >= WARM_TRIES) {
          warmRested = true
          warmRestCode = 'failed'
        }
      }
      return
    }
    if (readBack(c.prefix, usage)) {
      lastResponseAt = now
      warmed += 1
      warmFailures = 0
      warmKept = true
      // Kept: what it saw before says nothing about a later lapse.
      warmSeen = undefined
      // Line 2's `kept warm N× · $x` is what the kept re-reads cost; the day's ledger has every one.
      if (cost !== undefined) warmCost += cost
      await update($, snap, x => (x.cache && x.cache.lastAt === c.lastAt ? { ...x, cache: { ...x.cache, lastAt: now } } : x))
      // The stretch goes on: its count of the conversation stands.
      // The first of a stretch is said; line 2's `kept warm 2×` counts the rest.
      if (warmed === 1) await toast($, `◆ cache kept warm · ${tokens(usage?.cache_read_input_tokens ?? 0)} re-read after ${Math.round((now - c.lastAt) / 60)}m idle${cost !== undefined ? ` · ${money(cost)}` : ''}`, 5000)
    } else if (!r.isAnswered && r.reason === 'aborted') {
      // An Esc: forks wait for your next prompt. This idle stretch is over for keep-warm.
      warmRested = true
      warmRestCode = 'esc'
    } else if (!usage) {
      // No answer at all (an API error, an empty reply, a refusal): nothing says the cache is gone. Tried again.
      warmFailures += 1
      if (warmFailures >= WARM_TRIES) {
        warmRested = true
        warmRestCode = 'failed'
      }
    } else {
      await warmStrike($, `a re-read wrote ${tokens(usage.cache_creation_input_tokens)} of ${tokens(c.prefix)}`)
    }
  } catch {
    warmFailures += 1
    if (warmFailures >= WARM_TRIES) {
      warmRested = true
      warmRestCode = 'failed'
    }
  } finally {
    if (went && !logged) await logAction($, 'keep-warm re-read', 'ended in an error after it went')
    await afterFork($, `lease:warm:${key}`)
  }
}

/**
 * Re-reads made on the account this hour (`hour`: hours since the epoch), read
 * with its lease held: the most of what this session saw, this profile's store
 * and the machine's count beside the lock file. Undefined when that count
 * can't be read: nothing goes out on a count nobody knows.
 */
async function hourNow($: EngineInterface, key: string, hour: number, seen: number): Promise<number | undefined> {
  const held = ownedLeases.get(`lease:warm:${key}`)
  if (!held) return undefined
  const raw = await leaseTransaction($, 'count', held.path, held.owner, hour, 0, seen)
  return raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : undefined
}

/**
 * The account's hour, one more, with its lease held and before the request
 * goes, whatever comes back (an answer, none, a late one). Counted beside the
 * lock file, for every profile on the machine, and in this profile's store,
 * which keep-warm looks at every beat without starting a process. False when
 * the machine's count can't be written: then nothing is sent.
 */
/** Keep-warm's claim on the hour, its lease held: `full` at the hourly limit, `failed` when the count can't be read or written. */
async function claimHour($: EngineInterface, key: string, hour: number, seen: number, perHour: number): Promise<'claimed' | 'full' | 'failed'> {
  const held = ownedLeases.get(`lease:warm:${key}`)
  if (!held) return 'failed'
  const raw = await leaseTransaction($, 'reserve', held.path, held.owner, hour, perHour, seen)
  const match = /^(claimed|full):(\d+)$/.exec(raw ?? '')
  if (!match) return 'failed'
  void $.store.set(`warm:${key}:${hour}`, Number(match[2])).catch(() => undefined)
  return match[1] === 'claimed' ? 'claimed' : 'full'
}

/** Set while keep-warm's own compaction runs: its PostCompact note mustn't be taken for Claude Code's. */
let compactingIdle = false
/** Keep-warm compacted, or tried to, in this idle stretch. */
let compactTried = false

/**
 * Keep-warm's last resort: its own limits (`code`) end the re-reads, so the
 * idle conversation is compacted by the engine's own compaction, the call
 * `/compact` makes, while the cache it reads is still warm. The next turn then
 * sends the summary rather than rebuilding the whole conversation cold.
 */
async function compactIdle($: EngineInterface, prefix: number, code: WarmCode): Promise<void> {
  compactTried = true
  compactingIdle = true
  try {
    // What the compaction cost, where nothing else ran beside it: between turns no receipt has it, so the day's ledger does.
    const quiet = !(await read($, agents)).some(row => isActive(row.status))
    const before = quiet ? (await $.session.usage().catch(() => undefined))?.cost?.usd : undefined
    const r = await $.session.compact()
    const after = before !== undefined ? (await $.session.usage().catch(() => undefined))?.cost?.usd : undefined
    const cost = before !== undefined && after !== undefined && after > before ? after - before : undefined
    await logAction($, 'compacted the idle conversation (keep-warm\'s fallback)', r.messages === undefined ? 'another plugin\'s hook refused it'
      : `${tokens(r.tokensBefore ?? prefix)}${r.tokensAfter ? ` → ${tokens(r.tokensAfter)}` : ''}${cost !== undefined ? ` · ${money(cost)}` : ''}`)
    if (r.messages !== undefined) await addWarmToDay($, cost, await nowMs($), 'compact')
    // A hook vetoed it, and the engine says why: said, because the cache now lapses with nothing done about it.
    if (r.messages === undefined) {
      await toast($, `◆ couldn't compact the idle conversation before its cache lapses · another plugin's hook refused it · the next turn rebuilds ${tokens(prefix)}`, 10_000)
      return
    }
    if ((await read($, snap)).cache?.compactedTo === undefined) {
      await noteCompaction($, { at: await nowMs($), trigger: 'plugin', before: r.tokensBefore, after: r.tokensAfter }, false, 'g-line')
    }
    const why = code === 'near-full' ? WARM_MISS[code] : `keep-warm ${WARM_MISS[code]}`
    await toast($, `◆ idle conversation compacted before its cache lapsed · ${tokens(r.tokensBefore ?? prefix)}${r.tokensAfter ? ` → ${tokens(r.tokensAfter)}` : ''}${cost !== undefined ? ` · ${money(cost)}` : ''} · ${why}`, 10_000)
  } catch {
    // A turn started, or the engine refused: the cache lapses as it would have.
  } finally {
    compactingIdle = false
  }
}

/**
 * The cache keep-warm kept was gone: this stretch is over, and the second
 * time in a session keep-warm is off for it, said once.
 */
async function warmStrike($: EngineInterface, why: string): Promise<void> {
  warmRested = true
  warmRestCode = 'gone'
  warmKept = false
  warmStrikes += 1
  if (warmStrikes < 2 || warmOff) return
  warmOff = true
  warmOffWhy = why
  await toast($, `◆ keep-warm off in this session · twice the kept cache was gone (${why})`, 8000)
}

/**
 * The queued prompt (`guard.queue`): sent as soon as the guard would let it
 * through and no turn runs. Before then, if the cache would lapse first and a
 * re-read can carry it to the lift, one re-read keeps it warm.
 */
async function queueTick($: EngineInterface, store?: StoreSnapshot): Promise<void> {
  const q = queued
  // Claimed before the first wait: two beats that both saw the prompt sent it twice until 0.30.1.
  if (!q || bridging || warming || compactingIdle || forkInFlight) return
  bridging = true
  try {
    await queueStep($, q, store)
  } finally {
    bridging = false
  }
}

async function queueStep($: EngineInterface, q: NonNullable<typeof queued>, store?: StoreSnapshot): Promise<void> {
  if (!config.guard.on || !config.guard.queue) {
    queued = undefined
    await saveOutbox($, 'held', q.id)
    return
  }
  if (await read($, turnNow)) return
  const at = await nowMs($)
  const v = verdict
  const s = await read($, snap)
  // Cancelled, replaced or sent while this beat waited: nothing more is done with it.
  if (queued !== q) return
  if (accountKey(s.account) !== q.key || s.accountGeneration !== q.generation) {
    queued = undefined
    await saveOutbox($, 'held', q.id)
    await giveBack($, q.text, 'the account changed')
    return
  }
  // Held for another reason now (the stop it was held by lifted, another still holds): the prompt waits on.
  // It was dropped "for a new window" until 0.30, though the guard never once let it through.
  if (v.stop && epochOf(s.account, v.stop) !== q.epoch) {
    // A switched-off account isn't back within a wait worth holding a prompt for (it isn't queued at all then).
    if (v.stop.rule.off) {
      queued = undefined
      await saveOutbox($, 'held', q.id)
      await giveBack($, q.text, 'this account is switched off')
      await update($, tick, n => n + 1)
      return
    }
    q.epoch = epochOf(s.account, v.stop)
    await saveOutbox($, 'held', q.id)
    await update($, tick, n => n + 1)
  }
  if (!v.stop || (await heldBack($, store))) {
    // A plugin's prompt runs once the session is idle: sent only into an idle one, so it can't wait behind a turn
    // while the person types another or clears the conversation. Checked last, right before the send.
    if ((await read($, turnNow)) || queued !== q) return
    // Kept until Claude Code takes it: cleared before the send until 0.30, a refused send lost it. Marked
    // as sending first: a reload of the mod in between can't know whether it went, so it won't send it again.
    if (config.accountCommand) {
      await refreshAccount($, store)
      const current = await read($, snap)
      if (accountMissed || !current.account || accountKey(current.account) !== q.key || current.accountGeneration !== q.generation) return
    }
    // Another session can end the pause while this beat is checking the account.
    if (v.stop && !(await heldBack($))) return
    const held = await $.state.get(OUTBOX_REF).catch(() => undefined)
    if (!held || held.value?.session !== sessionId || held.value?.held?.id !== q.id || held.value.sendingHeld || held.value.sendingResume || queued !== q || resumeSending) return
    const claimed = await $.state.set(OUTBOX_REF, { ...held.value, sendingHeld: true }, { ifVersion: held.version }).catch(() => undefined)
    if (!claimed?.isSet || queued !== q) return
    sendingHeld = q.id
    const sent = await $.prompt.submit({ text: q.text, asUser: true }).catch(() => undefined)
    sendingHeld = undefined
    if (queued === q) queued = undefined
    // Settle this ID before the audit, without clearing a replacement or the resume slot.
    const { held: previous, sendingHeld: _sending, ...rest } = held.value
    await $.state.set(OUTBOX_REF, { ...rest, ...(!sent || ('drop' in sent && sent.drop) ? { recoveryHeld: previous } : {}) }, { ifVersion: claimed.version }).catch(() => undefined)
    // In its own words: an engine's refusal can quote the prompt or a path, which the audit never shows.
    await logAction($, 'sent the prompt it held for you', sent && !('drop' in sent && sent.drop) ? 'Claude Code took it' : 'Claude Code didn\'t take it; it went back to you')
    // Said whatever happened meanwhile: a `/clear` or a prompt you typed cleared the queue, and this one went or didn't.
    if (sent && !('drop' in sent && sent.drop)) {
      // The person's own copy is theirs to clear: emptying the box could take an edit made a moment before.
      let copy = false
      try {
        copy = (await $.prompt.read()).text.trim() === q.text.trim()
      } catch {
        // the box is the person's
      }
      tell($, `◆ sent the prompt g-line was holding${copy ? ' · your copy is still in the prompt box' : ''}`, 8000)
    } else if (sent) await giveBack($, q.text, 'drop' in sent && sent.drop ? String(sent.drop) : 'Claude Code refused it')
    else await giveBack($, q.text, 'delivery uncertain · check before resending')
    await update($, tick, n => n + 1)
    return
  }
  const c = s.cache
  const expires = payload(s, at / 1000, ttl, idle).prompt_cache?.expires_at ?? undefined
  const lift = liftsAt(v.stop, at, offsetAt(at))
  // A bridge only where the re-reads a held prompt gets can reach the lift: what the refusal promised, and nothing past it.
  if (queueCache(expires, lift !== undefined ? lift / 1000 : undefined, v.stop.left, c?.prefix) !== 'bridge') return
  const k = config.guard.keepWarm ?? KEEP_WARM_DEFAULTS
  const key = accountKey(s.account)
  const hour = `warm:${key}:${Math.floor(at / 3_600_000)}`
  const thisHour = Number(await storeRead($, hour, store).catch(() => 0)) || 0
  const facts = { now: at / 1000, expiresAt: expires, sendAt: lift !== undefined ? lift / 1000 : undefined, left: v.stop.left, bridges: q.bridges,
    prefix: c?.prefix ?? 0, thisHour, fiveHourLeft: fiveHourLeftOf(s.rateLimits?.find(l => l.kind === 'five_hour'), at / 1000),
    weekLeft: fiveHourLeftOf(s.rateLimits?.find(l => l.kind === 'seven_day'), at / 1000) }
  if (!c?.cached || c.restored || !bridgeDue(facts, k)) return
  // One way in for every request g-line makes on an account: keep-warm's lease, so a bridge and a re-read never go together.
  const lease = `lease:warm:${key}`
  if (!(await takeLease($, lease, at + 600_000))) return
  let bridged = false
  let bridgeLogged = false
  try {
    const activity = activityGeneration
    // The count as it stands with the lease held: another session, in any profile, may have re-read since this one looked.
    const counted = await hourNow($, key, Math.floor(at / 3_600_000), thisHour)
    if (counted === undefined || queued !== q) return
    if (!bridgeDue({ ...facts, thisHour: counted }, k)) {
      if (counted > thisHour) await $.store.set(hour, counted).catch(() => undefined)
      return
    }
    // Reserved before it goes: a reservation that can't be written sends nothing.
    const quiet = !(await read($, agents)).some(row => isActive(row.status))
    const before = quiet ? (await $.session.usage().catch(() => undefined))?.cost?.usd : undefined
    // Counted on the held prompt before it goes, and saved: a reload meanwhile mustn't promise one more.
    q.bridges += 1
    await saveOutbox($, 'held', q.id)
    if (config.accountCommand) await refreshAccount($, store)
    const current = await read($, snap)
    if (queued !== q || activityGeneration !== activity || current.accountGeneration !== s.accountGeneration || current.cache?.lastAt !== c.lastAt || (await read($, turnNow)) ||
        (config.accountCommand && (accountMissed || !current.account || accountKey(current.account) !== key))) return
    const dispatchAt = await nowMs($)
    if (await claimHour($, key, Math.floor(dispatchAt / 3_600_000), counted, k.perHour) !== 'claimed') return
    if (queued !== q || activityGeneration !== activity) return
    bridged = true
    const r = await warmFork($, s, dispatchAt)
    const usage = r && 'usage' in r ? r.usage : undefined
    const after = usage && before !== undefined ? (await $.session.usage().catch(() => undefined))?.cost?.usd : undefined
    // A turn that began meanwhile has the spend since in its own receipt.
    const overlapped = activityGeneration !== activity || (await read($, turnNow)) !== null
    const cost = !overlapped && before !== undefined && after !== undefined && after > before ? after - before : undefined
    if (usage) await addWarmToDay($, cost, dispatchAt)
    await logAction($, 're-read to keep your held prompt\'s cache', forkOutcome(r, c.prefix, cost))
    bridgeLogged = true
    if (readBack(c.prefix, usage)) {
      const now = Math.floor(at / 1000)
      await update($, snap, x => (x.cache && x.cache.lastAt === c.lastAt ? { ...x, cache: { ...x.cache, lastAt: now } } : x))
      await toast($, `◆ cache kept warm for your held prompt · ${tokens(usage?.cache_read_input_tokens ?? 0)} re-read`, 8000)
    } else if (r) {
      q.bridges = 2
      await toast($, '◆ couldn\'t keep the cache warm for your held prompt · it was gone', 8000)
    }
  } catch {
    q.bridges = 2
  } finally {
    if (bridged && !bridgeLogged) await logAction($, 're-read to keep your held prompt\'s cache', 'ended in an error after it went')
    await afterFork($, lease)
    if (queued === q) await saveOutbox($, 'held', q.id)
  }
}

/**
 * A held prompt g-line won't send after all is never lost: it goes back into
 * the prompt box when that's empty (added, never replacing what's there), and
 * otherwise, or if that fails, onto the clipboard. Said either way.
 */
async function giveBack($: EngineInterface, text: string, why: string): Promise<void> {
  let where = ''
  try {
    const box = await $.prompt.read()
    if (box.text.trim() === text.trim()) where = ' · it\'s in your prompt box'
    else if (!box.text.trim() && (await $.prompt.fill({ text, mode: 'append' })).isFilled) where = ' · it\'s in your prompt box'
  } catch {
    // the box is the person's
  }
  if (!where) {
    try {
      if ((await $.ui.copy({ text })).isCopied) where = ' · copied to your clipboard'
    } catch {
      // nowhere else to put it
    }
  }
  if (!where) {
    const at = await nowMs($)
    await update($, outbox, box => ({ ...box, recoveryHeld: { id: intentId(at), text, at, key: '', epoch: '', bridges: 0 } })).catch(() => undefined)
    where = ' · /g-line guard recover retrieves the saved text'
  }
  tell($, `◆ didn't send the held prompt · ${why}${where}`, 12_000)
}

/** Deliberate recovery only; never submits the saved text. */
async function recoverHeld($: EngineInterface): Promise<void> {
  const recovered = (await read($, outbox)).recoveryHeld
  if (!recovered) {
    tell($, '◆ no held prompt in recovery', 6000)
    return
  }
  if (await $.ui.copy({ text: recovered.text }).then(r => r.isCopied, () => false)) {
    tell($, '◆ recovered text copied · check before resending', 8000)
  } else if (!(await $.prompt.read().catch(() => ({ text: 'busy' }))).text.trim() &&
      await $.prompt.fill({ text: recovered.text, mode: 'append' }).then(r => r.isFilled, () => false)) {
    tell($, '◆ recovered text in your prompt box · check before resending', 8000)
  } else tell($, '◆ could not copy or fill the prompt box · the recovered text stays saved', 8000)
}

/** The person typed in this session: on its account, it's the one keep-warm keeps (`sessions: last`). */
async function touch($: EngineInterface): Promise<void> {
  if (!config.guard.keepWarm || !sessionId) return
  try {
    await $.store.set(`touched:${accountKey((await read($, snap)).account)}`, { session: sessionId, at: await nowMs($) })
  } catch {
    // keep-warm decides by the lease alone
  }
}

/**
 * Line 2's keep-warm stage: `kept warm 2/3 · $0.18` while re-reads since the
 * last turn hold the cache (Claude Code's idle compaction waits), then
 * `handed to Claude Code` once they're out and its own compaction may come.
 */
function warmSegment(): Segment | undefined {
  const max = config.guard.on ? config.guard.keepWarm?.max : undefined
  const forms = warmForms(warmed, warmCost || undefined, max)
  // While g-line holds off Claude Code's own compaction, or has handed the conversation to it, the line
  // says so at every width: it is acting for the person, and before 0.29 a full row dropped these words first.
  if (handed) {
    const said = [...forms.map(f => `${f}, handed to Claude Code`), 'handed to Claude Code']
    return { key: 'warm', priority: 42, keep: said.length - 1, forms: said }
  }
  if (holding && forms.length) {
    // On hold: Claude Code's idle compaction would be put off if it came. Deferred: it came, and was.
    const stage = deferredSaid ? 'compaction deferred' : 'compaction on hold'
    const said = [...forms.map(f => `${f}, ${stage}`), forms[forms.length - 1] ?? '']
    return { key: 'warm', priority: 42, keep: said.length - 1, forms: said }
  }
  return forms.length ? { key: 'warm', priority: 42, forms } : undefined
}

/**
 * After a real request the stretch starts over. A rebuild despite re-reads is
 * a strike against keep-warm, unless a model or account change explains it; a
 * request that read back what keep-warm kept clears the strikes.
 */
async function afterRealRequest($: EngineInterface, rebuilt: boolean, explained: boolean): Promise<void> {
  if (warmed > 0 && !warmOff) {
    if (rebuilt && !explained) await warmStrike($, 'the next turn rebuilt it')
    // Read back what a successful re-read kept (not a cache a failed one just rewrote): keep-warm works here.
    else if (!rebuilt && warmKept) warmStrikes = 0
  }
  warmKept = false
  warmLookAt = 0
  warmed = 0
  warmCost = 0
  warmRested = false
  warmFailures = 0
  warmSeen = undefined
  warmNow = undefined
  warmGap = 0
  compactTried = false
  deferredSaid = false
  handed = false
  heldThrough = undefined
}

/** Why keep-warm didn't keep the cache a turn just rebuilt, from what it saw while the conversation sat idle. */
function warmMiss(at: number): WarmCode {
  if (warmLookAt) warmGap = Math.max(warmGap, at - warmLookAt)
  if (warmGap > 600) return 'slept'
  return warmSeen?.code ?? 'lapsed'
}

/** `/g-line guard simulate 5h 96`: the guard acts as if, for 15 minutes, saying so; nothing spent to see it. */
async function simulate($: EngineInterface, window?: '5h' | 'week', used?: number): Promise<void> {
  if (!window || used === undefined) {
    simulation = undefined
    tell($, 'g-line guard: simulation off; the real readings decide again.', 6000)
  } else {
    simulation = { window, used, until: (await nowMs($)) + 15 * 60_000 }
    // Short enough for the toast's three lines: the way out is its last words.
    tell($, `g-line guard: simulating ${used}% of the ${window === '5h' ? '5-hour' : 'weekly'} window used, 15 min. /g-line guard simulate off ends it.`, 10_000)
  }
  await guardNow($)
  await update($, tick, n => n + 1)
}

/** What `/g-line guard why` says, and the pane's guard section: the figures, each rule's state, the group, the pace allowance, when the hold lifts. */
async function whyNow($: EngineInterface): Promise<string[]> {
  const at = await nowMs($)
  const facts = simulated(factsOf(await read($, snap), at), simulation)
  const lines = whyLines(config.guard, facts, verdict, { pausedFor: await pausedFor($), simulated: simulation !== undefined })
  return offHere ? ['Off in this session: no rule acts here. /g-line guard on here brings them back.', ...lines] : lines
}

/** `/g-line guard …`: what's in force, a pass for one prompt, a pause, or the rules off and on. */
async function guardCommandRun($: EngineInterface, action: string, pause?: number): Promise<void> {
  const v = await guardNow($)
  const none = !config.guard.rules.length && !config.guard.keepWarm
  if (action === 'once') {
    passOnce = v.stop ? epochOf((await read($, snap)).account, v.stop) : undefined
    tell($, v.stop ? 'g-line guard: your next prompt goes through.' : 'g-line guard: nothing is stopped now; the next prompt would have gone through anyway.', 6000)
    return
  }
  if (action === 'why') {
    const lines = await whyNow($)
    // The toast's three lines hold the verdict; the pane lists every figure and rule.
    const head = lines.find(l => l.startsWith('Held:') || l.startsWith('In force:') || l.startsWith('Nothing is held')) ?? lines[0] ?? ''
    tell($, `g-line guard: ${head} The pane lists the figures and each rule.`, 15_000)
    await openPane($, 'details', 'guard')
    return
  }
  if (action === 'pause' || action === 'resume') {
    pausedUntil = action === 'pause' ? (await nowMs($)) + (pause ?? 3600) * 1000 : 0
    // Its end is said even where line 2 isn't drawn while it runs.
    pauseSeen = pausedUntil
    try {
      await $.store.set(PAUSE_KEY, pausedUntil)
    } catch {
      // this session's own pause
    }
    tell($, action === 'pause'
      ? `g-line guard paused ${Math.round((pause ?? 3600) / 60)} min on this machine: your prompts go through; keep-warm still runs. /g-line guard resume ends it.`
      : 'g-line guard resumed.', 8000)
    await update($, tick, n => n + 1)
    return
  }
  if (action === 'off here' || action === 'on here') {
    offHere = action === 'off here'
    passOnce = undefined
    tell($, offHere
      ? 'g-line guard off in this session: your prompts, effort and agents run as you set them. Other sessions stay guarded. /g-line guard on here brings it back.'
      : 'g-line guard: your rules apply in this session again.', 10_000)
    await guardNow($)
    await update($, tick, n => n + 1)
    return
  }
  if (action === 'on' || action === 'off') {
    await choose($, { guard: action === 'on' })
    tell($, none ? 'g-line guard has no rules: add them under "guard" in ~/.config/g-line/config.json (README: Guard).'
      : action === 'on' ? 'g-line guard: your rules apply again.' : 'g-line guard off: your rules and keep-warm wait until /g-line guard on.', 8000)
    await guardNow($)
    return
  }
  const paused = await pausedFor($)
  const lines = [
    none ? 'g-line guard has no rules (README: Guard).' : !config.guard.on ? 'g-line guard is off (/g-line guard on).' : '',
    !none && !(await read($, snap)).rateLimits?.length ? 'No usage readings yet (an API key, a cloud provider, or no request so far): the rules wait.' : '',
    simulation ? `Simulating ${simulation.used}% used of the ${simulation.window} window.` : '',
    ...configErrors.map(e => `${e.name} isn't valid JSON (${e.why}): ${e.kept ? 'its last good settings stand' : 'its settings are not in force'}.`),
    ...config.guard.errors.map(error => `Not read: ${error}.`),
    config.guard.rules.some(namesAccounts) && !config.accountCommand ? 'Rules naming accounts never apply: no account_command is set.' : '',
    config.guard.groups?.length ? (g => (g ? `This account is in group ${g.name}.` : 'No account reading yet, so no group.'))(groupOf(config.guard.groups, (await read($, snap)).account)) : '',
    // What's in force in a few words; the pane lists every rule as written.
    !none && config.guard.on ? `${config.guard.rules.length} ${config.guard.rules.length === 1 ? 'rule' : 'rules'}, ${v.rules.length} in force${v.rules.length ? `: ${inForceText(v)}` : ''}.` : '',
    offHere ? 'Off in this session (/g-line guard on here).' : '',
    paused > 0 ? `Paused for ${Math.ceil(paused / 60)} more minutes.` : '',
    config.guard.keepWarm ? `Keep-warm ${warmOff ? 'off for this session' : `on, ${warmed} re-reads since the last turn`}.` : '',
  ].filter(Boolean)
  tell($, lines.join(' '), 15_000)
}

// ----------------------------------------------------------------- roster

/** A permission ask on the main loop waiting on the person since then (ms). */
let askSince: number | undefined
/** When this session last changed state (ms), and to what. */
let rosterState: { state: RosterState; since: number } | undefined
/** The name of the folder the session was started in: the others see it only with `roster_names` on. */
let folder: string | undefined
/** The other sessions on this machine, as last read. */
let others: RosterEntry[] = []

async function stateNow($: EngineInterface): Promise<RosterState> {
  if (askSince !== undefined) return 'waiting'
  return (await read($, turnNow)) ? 'working' : 'idle'
}

/** This session's roster entry as last written (less its time), and when (ms). */
let rosterWritten: { key: string; entry: string; at: number } | undefined
/**
 * Minimum time before an unchanged roster entry is rewritten. A settled idle session
 * rewrites it once a minute, still within `ROSTER_STALE_MS`. Until 0.33.2 every beat rewrote
 * it, and with it the whole store file every session on the machine shares.
 */
const ROSTER_REFRESH_MS = 30_000
// A session that still checks every 15 seconds can wait until about a minute
// to rewrite an unchanged idle row. Keep the shorter threshold when checks slow down.
const IDLE_ROSTER_REFRESH_ON_FAST_BEAT_MS = 50_000

/** Writes this session's heartbeat and reads the others'. Machine-local: Claude Code's plugin store. */
async function heartbeatRoster($: EngineInterface, store?: StoreSnapshot, fastBeat = false): Promise<void> {
  if (!config.roster || !sessionId) return
  try {
    const at = await nowMs($)
    const state = await stateNow($)
    if (rosterState?.state !== state) rosterState = { state, since: at }
    const s = await read($, snap)
    const p = payload(s, at / 1000, ttl, idle)
    const cache = p.prompt_cache
    const own = `${ROSTER_PREFIX}${sessionId}`
    const entry = {
      state, since: rosterState.since,
      ...(s.context?.percent !== undefined ? { ctx: s.context.percent } : {}),
      ...(cache?.warm && cache.expires_at ? { cacheUntil: cache.expires_at } : {}),
      ...modelWords(s),
      ...(config.accountCommand && s.account ? { account: s.account } : {}),
      ...(config.rosterNames && folder ? { name: folder } : {}),
    }
    const words = JSON.stringify(entry)
    const refreshMs = fastBeat && state === 'idle' ? IDLE_ROSTER_REFRESH_ON_FAST_BEAT_MS : ROSTER_REFRESH_MS
    if (rosterWritten?.key !== own || rosterWritten.entry !== words || at - rosterWritten.at >= refreshMs) {
      await $.store.set(own, { at, ...entry })
      rosterWritten = { key: own, entry: words, at }
    }
    const entries = await storeEntries($, key => key.startsWith(ROSTER_PREFIX), store)
    others = rosterOf(entries, at).filter(entry => entry.id !== sessionId)
  } catch {
    // the store is busy or full: the line goes on without the others
  }
}

/** A change of state is written at once, so other sessions see a wait as it starts. */
async function rosterChanged($: EngineInterface): Promise<void> {
  if (rosterState?.state !== (await stateNow($))) await heartbeatRoster($, await readStoreSnapshot($))
}

async function leaveRoster($: EngineInterface): Promise<void> {
  rosterWritten = undefined
  if (sessionId) await $.store.delete(`${ROSTER_PREFIX}${sessionId}`).catch(() => undefined)
}

// ---------------------------------------------------------------- resume

/** A turn stopped on a usage limit: the one prompt planned for after the reset, until sent or cancelled. */
type ResumeIntent = { id: string; at: number; window: WindowName; key: string; text: string; expiresAt: number; reset: number; conversation: string; generation?: number; leaseToken: string }
type ResumeTimer = ResumeIntent & { timer?: { cancel: () => void } }
let resumePlan: ResumeTimer | undefined

function completePlan(plan: NonNullable<Outbox['resume']>): plan is ResumeIntent {
  return !!plan.id && typeof plan.text === 'string' && Number.isFinite(plan.at) && Number.isFinite(plan.expiresAt) && Number.isFinite(plan.reset) &&
    (plan.expiresAt ?? 0) > plan.at && !!plan.conversation && !!plan.leaseToken
}

function resumeData(plan: ResumeTimer): ResumeIntent {
  const { timer: _timer, ...intent } = plan
  return intent
}

function armResume($: EngineInterface, plan: ResumeIntent, now: number): void {
  resumePlan = { ...plan, timer: $.clock.after(Math.max(1000, plan.at - now), () => void resumeNow($, plan.id)) as unknown as { cancel: () => void } }
}

/**
 * A main-loop turn ended on an error while a usage window reads full: the
 * limit stopped it. Says so; with `guard.resume`, plans one prompt after the
 * reset (plus jitter), held by one session per account, shown on line 2 and
 * cancelled with `/g-line guard cancel`.
 */
async function limitStopped($: EngineInterface, requested = false): Promise<void> {
  await measure($).catch(() => undefined)
  const s = await read($, snap)
  const at = await nowMs($)
  const r = config.guard.resume
  const plan = resumeAt(s.rateLimits ?? [], at, r && config.guard.on ? Math.random() * r.jitter : 0)
  if (!plan) {
    if (requested) tell($, '◆ no full usage window with a known future reset', 6000)
    return
  }
  const when = clock(Math.floor(plan.at / 1000), at / 1000, zoneClock)
  const name = plan.window === '5h' ? '5-hour' : 'weekly'
  if (!requested || !r || !config.guard.on || resumePlan || !sessionId || (config.accountCommand && !s.account)) {
    // Keyed by the reset itself, not the jittered plan, so one limit is said once.
    const reset = resumeAt(s.rateLimits ?? [], at, 0)?.at ?? plan.at
    if (await once($, `limit:${plan.window}:${Math.floor(reset / 60_000)}`)) await toast($, `◆ the ${name} window reads full · resets ~${when}${r ? ' · to schedule your prompt: /g-line guard after-reset' : ''}`, 12_000)
    return
  }
  const key = accountKey(s.account)
  const expiresAt = plan.at + 15 * 60_000
  const lease = `lease:resume:${key}`
  if (!(await takeLease($, lease, expiresAt))) {
    await toast($, `◆ the ${name} limit stopped this turn · another session here goes on after the reset`, 12_000)
    return
  }
  const leaseToken = ownedLeases.get(lease)?.owner
  if (!leaseToken) return
  const reset = resumeAt(s.rateLimits ?? [], at, 0)?.at ?? plan.at
  armResume($, { ...plan, id: intentId(at), key, text: r.text, conversation: sessionId, generation: s.accountGeneration, reset, expiresAt, leaseToken }, at)
  await saveOutbox($, 'resume')
  await heads($, `Usage limit: g-line sends "${r.text}" at ${when}, after the ${name} reset. /g-line guard cancel stops it.`, 'Usage limit', true)
  await update($, tick, n => n + 1)
}

async function resumeNow($: EngineInterface, id: string): Promise<void> {
  const plan = resumePlan
  if (!plan || plan.id !== id || !config.guard.resume || sendingHeld || resumeSending) return
  const lease = `lease:resume:${plan.key}`
  const at = await nowMs($)
  if (config.accountCommand) await refreshAccount($)
  const s = await read($, snap)
  const owner = await leaseNow($, lease)
  // Said whatever the toasts setting: g-line is about to type for the person, or chose not to.
  const paused = await heldBack($)
  if (!config.guard.on || paused || (await read($, turnNow)) || plan.expiresAt <= at || at < plan.at ||
      plan.conversation !== sessionId || owner?.holder !== plan.leaseToken || owner.until <= at) {
    if (resumePlan === plan) await dropResume($)
    tell($, paused ? `◆ didn't send "${plan.text}" · the guard is paused` : '◆ after-reset prompt not sent · the plan is no longer eligible', 8000)
    return
  }
  // The plan was made for the account that hit its limit: on another one now, it isn't that account's to send.
  if (accountKey(s.account) !== plan.key || s.accountGeneration !== plan.generation || (config.accountCommand && (accountMissed || !s.account))) {
    if (resumePlan === plan) await dropResume($)
    tell($, '◆ after-reset prompt not sent · the account changed or could not be confirmed', 8000)
    return
  }
  const held = await $.state.get(OUTBOX_REF).catch(() => undefined)
  if (!held || held.value?.session !== sessionId || held.value?.resume?.id !== id || held.value.sendingResume || held.value.sendingHeld || resumePlan !== plan || sendingHeld) return
  const claimed = await $.state.set(OUTBOX_REF, { ...held.value, sendingResume: true }, { ifVersion: held.version }).catch(() => undefined)
  if (!claimed?.isSet || resumePlan !== plan || sendingHeld) return
  const dispatchAt = await nowMs($)
  const currentLease = await leaseNow($, lease)
  if (resumePlan !== plan || dispatchAt >= plan.expiresAt || currentLease?.holder !== plan.leaseToken || currentLease.until <= dispatchAt ||
      await $.session.id().catch(() => undefined) !== plan.conversation) {
    if (resumePlan === plan) await dropResume($)
    return
  }
  resumeSending = resumeData(plan)
  const sent = await $.prompt.submit({ text: plan.text }).catch(() => undefined)
  resumeSending = undefined
  if (resumePlan === plan) resumePlan = undefined
  const { resume: _plan, sendingResume: _sending, ...rest } = held.value
  await $.state.set(OUTBOX_REF, rest, { ifVersion: claimed.version }).catch(() => undefined)
  await releaseLease($, lease, plan.leaseToken)
  await logAction($, 'sent the planned prompt after the reset', sent && !sent.drop ? 'Claude Code took it' : 'Claude Code did not confirm it')
  tell($, sent && !sent.drop ? `◆ sent "${plan.text}" after the reset` : '◆ after-reset prompt delivery uncertain or refused · check before resending', 10_000)
  await update($, tick, n => n + 1)
}

/** Drops the plan, its timer and its lease, quietly: what's left is the caller's to say. */
async function dropResume($: EngineInterface): Promise<boolean> {
  const plan = resumePlan
  if (plan && resumeSending?.id === plan.id) return false
  resumePlan = undefined
  try {
    plan?.timer?.cancel()
  } catch {
    // the timer had fired
  }
  if (plan) {
    await saveOutbox($, 'resume', plan.id)
    await releaseLease($, `lease:resume:${plan.key}`, plan.leaseToken)
  }
  return !!plan
}

async function cancelResume($: EngineInterface): Promise<void> {
  const had = await dropResume($)
  const held = queued
  if ((held && sendingHeld === held.id) || resumeSending) {
    tell($, '◆ already handing the prompt to Claude Code · check delivery before resending', 8000)
    return
  }
  queued = undefined
  await saveOutbox($, 'held', held?.id)
  tell($, held ? 'g-line won\'t send the prompt it was holding; it\'s still in your prompt box if you left it there.'
    : had ? 'g-line won\'t send anything after the reset.' : 'g-line has nothing planned after a reset.', 6000)
  await update($, tick, n => n + 1)
}

/** Line 2's `resumes 14:17` while a prompt is planned after the reset. */
async function resumeSegment($: EngineInterface): Promise<Segment | undefined> {
  if (!resumePlan) return undefined
  const at = await nowMs($)
  const when = clock(Math.floor(resumePlan.at / 1000), at / 1000, zoneClock)
  return { key: 'resume', priority: 70, tone: 'accent', forms: [`resumes ${when}`] }
}

// -------------------------------------------------------------- dashboard

const DASHBOARD_FILE = '.cache/g-line/dashboard.html'

/** g-line's version from its own manifest; null when it can't be read. */
async function versionOf($: EngineInterface): Promise<string | null> {
  try {
    const manifest = JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)) as { version?: unknown }
    return typeof manifest.version === 'string' ? manifest.version.slice(0, 20) : null
  } catch {
    return null
  }
}

/**
 * `/g-line dashboard`: writes one self-contained page of what g-line holds now
 * (no script, nothing remote, no refresh) and opens it the way a link opens;
 * over SSH or with no display, a toast says where the file is instead.
 */
async function openDashboard($: EngineInterface): Promise<void> {
  const home = await $.env.get('HOME')
  if (!home) {
    tell($, 'g-line: no home directory to write the dashboard in.', 6000)
    return
  }
  const path = `${home}/${DASHBOARD_FILE}`
  try {
    const at = await nowMs($)
    const seconds = at / 1000
    await Promise.all([pruneLedger($), refreshAccount($)])
    const s = await read($, snap)
    const store = await readStoreSnapshot($)
    const today = dayOf(at, offsetAt(at))
    const ledger = await storeEntries($, key => key.startsWith('d:') && !staleKeys([key], today, 13).length, store)
    const stored = rosterOf(await storeEntries($, key => key.startsWith(ROSTER_PREFIX), store), at)
      .filter(entry => entry.id !== sessionId)
    const state = await stateNow($)
    const mine: RosterEntry = { id: sessionId ?? 'this', at, state, since: rosterState?.state === state ? rosterState.since : at,
      ...(s.context?.percent !== undefined ? { ctx: s.context.percent } : {}), ...modelWords(s),
      ...(config.accountCommand && s.account ? { account: s.account } : {}), ...(config.rosterNames && folder ? { name: folder } : {}) }
    const p = payload(s, seconds, ttl, idle)
    const k = config.guard.keepWarm
    const html = dashboardHtml({
      nowSeconds: seconds, utcOffsetMinutes: offsetAt(at), ...(config.tz ? { tz: config.tz } : {}),
      version: await versionOf($), payload: p,
      sessions: [{ entry: mine, mine: true }, ...(config.roster ? stored : []).map(entry => ({ entry, mine: false }))],
      showAccount: !!config.accountCommand, ledger,
      guard: {
        rules: config.guard.rules.map(rule => ({ text: ruleText(rule), inForce: verdict.active[rule.id] !== undefined })),
        why: config.guard.rules.length ? await whyNow($) : [], on: config.guard.on, simulated: simulation !== undefined,
        ...(k ? { keepWarm: `keep-warm: after ${Math.round(k.after / 60)}m idle, up to ${k.max} times, ${tokens(k.minContext)}+ context${k.compact ? ', deferring Claude Code\'s idle compaction meanwhile; then Claude Code\'s, then g-line\'s if it doesn\'t' : ''}${warmOff ? ' (off for this session)' : ''}` } : {}),
        errors: config.guard.errors,
      },
    })
    noteStarted('dashboard page')
    await $.fs.write(path, html)
  } catch {
    tell($, 'g-line: the dashboard could not be written.', 6000)
    return
  }
  const ssh = !!((await $.env.get('SSH_CONNECTION')) || (await $.env.get('SSH_TTY')))
  const display = !!((await $.env.get('DISPLAY')) || (await $.env.get('WAYLAND_DISPLAY')))
  if (opensHere({ os, ssh, display })) {
    try {
      noteStarted('opened the dashboard in your browser')
      const ran = await $.process.run([os === 'Darwin' ? 'open' : 'xdg-open', path], { timeoutMs: 4000 })
      if (ran.exitCode === 0) {
        tell($, 'Dashboard opened in your browser: a snapshot, /g-line dashboard again to refresh.', 5000)
        return
      }
    } catch {
      // say where the file is instead
    }
  }
  const why = ssh ? 'this session runs over SSH' : 'no browser opens on this machine'
  tell($, `Dashboard written to ${path} (${why}).`, 10_000)
}

// ---------------------------------------------------------------- command

const HELP = 'Open the g-line pane; `dashboard` writes a local page with usage, sessions, history and guard; `guard` says what your rules are doing (`guard why`, `guard once`, `guard pause 2h`, `guard off here`); `audit` lists what g-line did in this session, `news` reads Pulse, `notices` lists the heads-ups your notices_command printed, `open` opens the headline shown, `settings` lists every setting, `set <name> on|off`, `reset [name]`, `card`, `off`/`on`'

/** `/g-line [settings|set|reset|card|off|on]`, and the 0.4 name for one release. Nothing goes back into the conversation. */
async function runCommand($: EngineInterface, e: { command: string; args: string }): Promise<Record<string, never>> {
  if (e.command === OLD_COMMAND) tell($, 'glanceline is now g-line: use /g-line. /glanceline works until the next release.', 8000)
  if (e.args.trim().toLowerCase() === 'dashboard') {
    await openDashboard($)
    return {}
  }
  const asked = parseCommand(e.args)
  switch (asked.kind) {
    case 'show':
    case 'hide':
      await update($, hidden, () => asked.kind === 'hide')
      tell($, asked.kind === 'hide' ? 'g-line hidden, and quiet until /g-line on.' : 'g-line shown.', 5000)
      return {}
    case 'set': {
      const value = asked.value === 'toggle' ? nextValue(asked.setting, config) : asked.value
      await setSetting($, asked.setting, value)
      tell($, changedText(asked.setting), 8000)
      return {}
    }
    case 'all': {
      let patch: Record<string, unknown> = {}
      for (const setting of SETTINGS) if (setting.kind === 'toggle') patch = withPatch(patch, patchOf(setting, asked.value))
      await choose($, patch)
      tell($, `Every g-line toggle is ${asked.value ? 'on' : 'off'}. /g-line reset goes back to your files and the defaults.`, 8000)
      return {}
    }
    case 'reset': {
      const held = layers.find(layer => layer.name === CHOSEN)?.raw
      let saved = (held && typeof held === 'object' ? held : {}) as Record<string, unknown>
      try {
        saved = ((await storeRead($, SETTINGS_KEY)) ?? {}) as Record<string, unknown>
      } catch {
        // what this session holds
      }
      await keep($, asked.setting ? withoutSetting(saved, asked.setting) : {})
      tell($, asked.setting
        ? `${asked.setting.label}: ${said(asked.setting, config)}, from ${originOf(asked.setting, layers)}.`
        : 'Choices made with /g-line cleared: your config files, /config and the defaults decide again.', 8000)
      return {}
    }
    case 'error':
      tell($, asked.text, 10_000)
      return {}
    case 'settings':
      return openPane($, 'settings')
    case 'news':
      return openNews($)
    case 'audit':
      await flushAudit($)
      return openPane($, 'audit')
    case 'notices':
      if (!config.noticesCommand) {
        tell($, 'No notices_command is set, so there are no notices. docs/notices.md says how to add one.', 8000)
        return {}
      }
      noticesAt = 0
      await refreshNotices($)
      return openPane($, 'notices')
    case 'open': {
      const item = await shownItem($)
      if (item) await openLink($, item.url)
      else tell($, config.pulse ? 'No headline yet: the feed is still on its way.' : 'Pulse is off. /g-line set pulse on turns it on.', 6000)
      return {}
    }
    case 'guard':
      if (asked.action === 'simulate') await simulate($, asked.window, asked.used)
      else if (asked.action === 'cancel') await cancelResume($)
      else if (asked.action === 'after-reset') await limitStopped($, true)
      else if (asked.action === 'recover') await recoverHeld($)
      else await guardCommandRun($, asked.action, asked.action === 'pause' ? asked.seconds : undefined)
      return {}
    case 'card':
      return openPane($, 'card')
    default:
      return openPane($, 'details')
  }
}

// -------------------------------------------------------------- register

export const register: Register = (on, options) => {
  // The engine supplies the exact load id on our own calls, for both marketplace and inline installs.
  on('store.get', ($, e, next) => {
    const origin = next.origin
    if (e.key === SETTINGS_KEY && origin?.plugin === $.plugin.name && origin.pluginId) {
      storePluginId = origin.pluginId
    }
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    startOptions = options as Record<string, unknown>
    interactive = e.isInteractive !== false
    folder = folderName(e.cwd)
    // What starting up runs is counted for `/g-line audit`, at the time it ran.
    countedAt = await nowMs($)
    ;({ config, layers } = await loadConfig($, startOptions))
    configRead = true
    const home = await $.env.get('HOME')
    const configDir = (await $.env.get('CLAUDE_CONFIG_DIR')) || (home ? `${home}/.claude` : undefined)
    storePath = configDir && storePluginId ? await storeFile(configDir, storePluginId).catch(() => undefined) : undefined
    if (config.guard.rules.length) await pausedFor($)
    stamp = await configStamp($)
    ttl = await explicitTtl($, config)
    idle = await idleCompactionOf($)
    await readStatusLine($)
    if (config.claudeReads) await registerStatus($)
    for (const [name, description] of [
      [COMMAND, HELP],
      [OLD_COMMAND, 'Renamed to /g-line; this name works until the next release'],
    ] as const) {
      try {
        await $.command.register({ name, description, argumentHint: '[dashboard|guard|news|notices|open|settings|set <name> on|off|reset|card|off|on]' })
      } catch {
        // the line and toasts work without the command
      }
    }
    void refreshPulse($)
    await readTerminal($)
    await readGuardEnv($)
    if (config.guard.errors.length) tell($, `g-line guard left out what it couldn't read: ${config.guard.errors.join('; ')}.`, 15_000)
    if (config.guard.on && config.guard.rules.some(namesAccounts) && !config.accountCommand) {
      tell($, 'g-line guard: rules naming accounts never apply, because no account_command is set.', 12_000)
    }
    await loadShown($)
    await resync($)
    // A reload of the mod starts here again with nothing remembered, while a hold file an earlier load
    // wrote is good for two more minutes: it goes, and the next beat writes one again if keep-warm holds.
    if (config.guard.keepWarm) await dropHold($)
    await readResumed($)
    await restoreOutbox($)
    $.clock.every(TICK_MS, () => void heartbeat($))
    // Maintenance has its own clock, away from the foreground heartbeat.
    $.clock.every(15 * 60_000, () => void pruneLedger($))
    $.clock.every(PULSE_REFRESH_MS, () => void refreshPulse($))
    $.clock.every(TICK_MS, () => void refreshNotices($).catch(() => undefined))
    $.clock.every(PULSE_EVERY_MS, () => void turnPulse($))
    return next(e)
  })

  // A /clear starts a new conversation in the same process, with no
  // `session.start`: read the fresh session's figures straight away.
  on('session.end', async ($, e, next) => {
    await leaveRoster($)
    // A plan to go on after a limit belongs to the conversation that stopped:
    // not the one a /clear starts, and not a session that has ended.
    await dropResume($)
    queued = undefined
    await saveOutbox($)
    // A `/clear` and a `/resume` both put another conversation in this process, under another id.
    if (e.reason === 'clear' || e.reason === 'resume') {
      await resetConversation($)
      // A resumed conversation's figures come from hooks.json's SessionStart command, as at a start.
      if (e.reason === 'resume') resumeLooks = 8
      $.clock.after(300, () => void resync($))
    }
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const began = await read($, snap)
    const observed = lastResponseAt
    const seconds = await nowSeconds($)
    await update($, snap, s => {
      if (s.accountGeneration !== began.accountGeneration) return s
      const limits = withShared(s.account, ownLimits(e.rateLimits, s.rateLimits, observed), seconds)
      return {
      ...s,
      context: { tokens: e.context.tokens, window: e.context.window, percent: e.context.percent },
      rateLimits: limits,
      costUsd: e.cost?.usd ?? s.costUsd,
      peaks: peaksOf(s, limits),
      cache: shrunk(s.cache, e.context.tokens),
      }
    })
    void nudge($)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    activityGeneration += 1
    // A subagent's run is a turn too, and every hook hears its start: the
    // record is the main loop's, so it's left alone (a subagent's would wipe
    // the guard's note and leave the session reading busy while idle).
    if (e.agentId !== undefined) return next(e)
    idleCadence = false
    let costAt: number | undefined
    let contextAt: number | undefined
    let planAt: TurnLive['planAt']
    const began = await read($, snap)
    try {
      const usage = await $.session.usage()
      costAt = usage.cost?.usd ?? 0
      contextAt = usage.context.tokens
      planAt = planPointsOf(ownLimits(usage.rateLimits, began.rateLimits, lastResponseAt))
    } catch {
      // the receipt leaves cost, context and the plan's movement out
    }
    void bookBetween($, costAt)
    coldThisTurn = false
    // The account, read as the turn starts when its last reading is over a minute old: an account
    // manager switches accounts between turns, and read now the switch is known before this turn's
    // first response, so that response's windows are never taken for the old account's.
    if (config.accountCommand && (await nowMs($)) - accountAt > 60_000) void refreshAccount($)
    // A turn: Claude Code compacts as it needs to; keep-warm's hold is over.
    if (holding || holdUntil) await dropHold($)
    if (config.guard.on && config.guard.rules.some(rule => rule.endTurn)) {
      endSpared = (await guardNow($).catch(() => undefined))?.end ? e.turnId : undefined
    }
    const startAt = await nowMs($)
    const warmBefore = (await read($, snap)).cache?.cached === true
    const overlap = (await read($, agents)).some(row => row.background && isActive(row.status))
    await update($, turnNow, () => ({ id: e.turnId, startAt, costAt, contextAt, tools: 0, agents: 0, failures: 0,
      cacheWrite: 0, warmBefore, overlap, planAt, planAccount: accountKey(began.account), planShared: peersBusy(began.account, startAt) }))
    await rosterChanged($)
    return next(e)
  })

  // Observes the permission decision for each call on the main loop (never
  // changes it): an ask puts the person on the spot, which the roster shows.
  on('tool.check', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && e.tool_use_id && result.decision === 'ask') {
      askSince = await nowMs($)
      await rosterChanged($)
    }
    return result
  }).catch(($, e, next) => next(e))

  // Each main-loop request: its model and effort, and whether the prompt
  // cache served it. Subagents keep caches of their own and are not counted.
  on('turn.step', async function* ($, e, next) {
    // A stop rule with end_turn that started mid-turn: no further request.
    if (e.agentId === undefined && e.index > 0 && (await guardEnds($, e.turnId).catch(() => false))) {
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: null, usage: null }
    }
    // A compaction since the last request (mid-turn, or a `/compact` just before): noted with the size it replaced.
    if (e.agentId === undefined) await watchCompaction($).catch(() => undefined)
    const started = await nowSeconds($)
    // The guard's effort rule, on the main conversation only; a turn keeps one effort throughout.
    const capped = e.agentId === undefined && config.guard.rules.length ? await guardEffortOf($, e).catch(() => undefined) : undefined
    const step = capped ? { ...e, effort: capped } : e
    const requestEpoch = accountEpoch
    const requestGeneration = (await read($, snap)).accountGeneration
    const result = yield* next(step)
    const answeredAt = result.usage ? await nowSeconds($) : undefined
    const currentGeneration = (await read($, snap)).accountGeneration
    const sameAccount = requestEpoch === accountEpoch && currentGeneration === requestGeneration
    if (answeredAt !== undefined && sameAccount) lastResponseAt = answeredAt
    if (e.agentId === undefined && result.usage && sameAccount) realReq = { at: started, answered: (answeredAt ?? started) - started }
    if (e.agentId === undefined && result.usage && sameAccount) {
      const u = result.usage
      const cached = u.cache_read_input_tokens + u.cache_creation_input_tokens > 0
      const prefix = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens + u.output_tokens
      const before = await read($, snap)
      const was = before.cache
      if (was?.accountChanged) await update($, turnNow, live => (live ? { ...live, accountChanged: true } : live))
      const rebuilt = !!was?.cached && was.compactedTo === undefined && u.cache_creation_input_tokens > was.prefix * 0.5
      // A rewrite a model or account change explains says nothing about the cache's life, or keep-warm's.
      const sameModel = !before.model || plainModel(before.model) === plainModel(e.model)
      // So does a conversation the person replaced (`/rewind`, `/resume`) since that request.
      const explained = !!was?.accountChanged || !sameModel || (!!was && replacedAt >= was.lastAt)
      if (rebuilt && was && !was.restored && idle?.seen && was.prefix >= idle.minTokens && started - was.lastAt >= 3600) await idleCompactionMissed($)
      // A model other than the one asked for answered: Claude Code fell back. Said on the receipt.
      // Another model than the last request's: its cache starts from nothing. Said on the receipt when the turn wrote it.
      if (!sameModel && rebuilt) await update($, turnNow, live => (live ? { ...live, modelChanged: true } : live))
      if (u.model && plainModel(u.model) !== plainModel(e.model)) {
        const served = u.model
        await update($, turnNow, live => (live ? { ...live, servedBy: served } : live))
      }
      const coldBefore = coldThisTurn
      // The model `/model` shows as this request went: the cache it wrote is that choice's.
      const chosen = await $.session.model().then(id => (typeof id === 'string' && id ? id : undefined), () => undefined)
      // The lifetime the response reports for its own cache write: the figure the countdown and keep-warm stand on.
      const wrote = reportedTtl(u)
      await update($, snap, s => {
        if (requestEpoch !== accountEpoch || s.accountGeneration !== requestGeneration) return s
        let learned = s.cache?.learned
        // After a compaction the old prefix is gone: this write is the summary,
        // neither a lifetime to learn from nor a cold rebuild.
        const fresh = s.cache?.compactedTo !== undefined
        const gap = s.cache && !fresh ? started - s.cache.lastAt : 0
        // A resumed conversation's first request can miss for reasons other than time, so it teaches no lifetime;
        // nor does one after a model or account change, whose cache is another one.
        if (s.cache?.cached && !s.cache.restored && !explained && gap > 330 && gap < 3500) {
          // After 5+ idle minutes a read means the hour TTL; a full rewrite of
          // a large prefix means five minutes.
          if (u.cache_read_input_tokens > s.cache.prefix * 0.5) learned = '1h'
          else if (u.cache_creation_input_tokens > s.cache.prefix * 0.5) learned = '5m'
        }
        const life = cacheTtl({ reported: s.cache?.reported, learned, written: s.cache?.written }, ttl, s.rateLimits, started) === '1h' ? 3600 : 300
        if (s.cache?.cached && gap > life && u.cache_creation_input_tokens > s.cache.prefix * 0.5) coldThisTurn = true
        if (s.cache?.accountChanged && u.cache_creation_input_tokens > s.cache.prefix * 0.5) coldThisTurn = true
        // The level a turn's first request names stands for the whole turn: Claude Code holds it
        // through the tool steps, and a step's `effort` past the first is the setting as it
        // stands now (another session's `/effort`, a settings reload), not what is sent.
        const first = e.index === 0 || s.effort === undefined
        return { ...s, model: e.model,
          effort: first ? (typeof step.effort === 'string' ? step.effort : undefined) : s.effort,
          effortSet: first ? (capped && typeof e.effort === 'string' && e.effort !== capped ? e.effort : undefined) : s.effortSet,
          cache: { lastAt: started, cached, prefix, learned,
            // Just after an account switch the new account's windows aren't read yet: with none, the plan
            // rule would call this cache a five-minute one. It keeps the lifetime the last one had until they are.
            written: writtenTtl(s.rateLimits, started) ?? (ownSince && !s.rateLimits?.length ? s.cache?.written : undefined),
            ...(chosen ? { selected: chosen } : {}),
            // What this response says its write will live; one that wrote nothing read an entry that keeps the lifetime it had.
            ...(wrote ?? (fresh ? undefined : s.cache?.reported) ? { reported: wrote ?? s.cache?.reported } : {}) } }
      })
      const cold = coldThisTurn
      // The guard's own check on itself: this turn ran at a lower effort than the one before, on a cache
      // that hadn't lapsed, and the response wrote most of the conversation again. On this model and
      // provider a change of effort costs the cache, whatever the rule of thumb says: from here the
      // guard lowers effort only once the cache is cold, and says why.
      if (capped && e.index === 0 && rebuilt && !explained && !cold && providerKeepsCache
        && typeof before.effort === 'string' && before.effort !== capped) {
        providerKeepsCache = false
        if (!(await read($, hidden))) {
          tell($, `◆ guard · lowering the effort rewrote the cache here (${tokens(u.cache_creation_input_tokens)}) · from now it lowers effort only once the cache is cold`, 12_000)
        }
      }
      // Why keep-warm didn't keep it, from what it saw while idle: on the receipt and in the day's tally.
      const missed = cold && !coldBefore && !was?.accountChanged ? warmMiss(started) : undefined
      await afterRealRequest($, rebuilt, explained)
      await update($, turnNow, live => (live ? { ...live, cold: live.cold || cold,
        ...(missed && !live.coldWhy ? { coldWhy: missed } : {}),
        cacheWrite: Math.max(live.cacheWrite ?? 0, u.cache_creation_input_tokens),
        contextGrowth: live.contextAt !== undefined ? prefix - live.contextAt : live.contextGrowth } : live))
      await update($, totals, t => ({ ...t, cacheRead: (t.cacheRead ?? 0) + u.cache_read_input_tokens,
        inputTokens: (t.inputTokens ?? 0) + u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens }))
    }
    return result
  })

  // Claude's own read of the budget: the `glance` tool's answer.
  on('tool.call', { tool: /^mcp__g-line__status$/ }, async ($, e) => {
    // Before this load of the mod has read its config (the moment after a reload), nothing is known:
    // "unavailable", not "the person turned this off".
    if (!configRead) return { result: UNREADABLE, text: UNREADABLE }
    if (!config.claudeReads) return { result: STATUS_OFF, text: STATUS_OFF }
    const seconds = await nowSeconds($)
    const s = await read($, snap)
    const c = await read($, contextAtom)
    const text = statusJson({
      p: payload(s, seconds, ttl, idle), now: seconds, lastRequestAt: s.cache?.lastAt,
      compactAt: c?.threshold, compactOn: c ? c.threshold !== undefined : undefined,
      section: typeof (e as unknown as Record<string, unknown>).section === 'string' ? String((e as unknown as Record<string, unknown>).section) : undefined,
      disabled: await read($, hidden),
    })
    return { result: text, text }
  }).catch(() => ({ result: UNREADABLE, text: UNREADABLE }))

  // Observes every tool call (never gates or rewrites one): counts, failures,
  // and a toast when the same call fails several times in a row.
  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined && askSince !== undefined) {
      askSince = undefined
      await rosterChanged($)
    }
    if (e.agentId === undefined && e.tool !== 'Agent') await update($, turnNow, live => (live ? { ...live, tools: live.tools + 1 } : live))
    const result = await next(e)
    if (result.deny !== undefined || e.tool === 'Agent') return result
    const failed = result.isError === true
    const tool = String(e.tool)
    await update($, totals, t => {
      const was = t.byTool[tool] ?? { calls: 0, failures: 0 }
      return { ...t, tools: t.tools + 1, failures: t.failures + (failed ? 1 : 0),
        byTool: { ...t.byTool, [tool]: { calls: was.calls + 1, failures: was.failures + (failed ? 1 : 0) } } }
    })
    if (failed && e.agentId === undefined) {
      const what = target(tool, e as unknown as Record<string, unknown>)
      await update($, turnNow, live => (live ? { ...live, failures: (live.failures ?? 0) + 1,
        failedTool: live.failedTool === undefined || live.failedTool === tool ? tool : null,
        failedTarget: live.failedTarget === undefined || live.failedTarget === what ? what : null } : live))
    }
    if (config.toolStreak > 0) {
      const what = target(tool, e as unknown as Record<string, unknown>)
      const key = `${e.agentId ?? 'main'}|${tool}|${what}`
      const streak = failed ? (streaks.get(key) ?? 0) + 1 : 0
      if (failed) streaks.set(key, streak)
      else streaks.delete(key)
      if (streak === config.toolStreak) await toast($, loopWarning(tool, what, streak), 12_000)
    }
    return result
  }).catch(($, e, next) => next(e))

  // Observes each subagent's start. Under a guard rule that names `agents`, a
  // new one starts on that model instead, never on a dearer one than it would.
  on('agent.spawn', async ($, e, next) => {
    const cheaper = config.guard.rules.length ? await guardAgentModel($, e) : undefined
    const result = await next(cheaper ? { ...e, model: cheaper } : e)
    if (result.agentId === undefined) return result
    idleCadence = false
    if (cheaper) await update($, turnNow, live => (live ? { ...live, guardAgents: (live.guardAgents ?? 0) + 1 } : live))
    // What an agent type runs on when nothing names a model: the guard never moves it up.
    else if (!e.model && !e.fork && result.model && typeModels.get(e.subagentType) !== 'inherit') typeModels.set(e.subagentType, result.model)
    const at = await nowMs($)
    const row: AgentRow = { id: result.agentId, description: e.description, type: e.subagentType, model: result.model,
      status: 'running', background: e.background, teammate: e.isTeammate === true, startedAt: at }
    await update($, agents, list => [...list.filter(one => one.id !== row.id), row].slice(-50))
    await update($, totals, t => ({ ...t, agents: t.agents + 1 }))
    if (e.parentAgentId === undefined) {
      await update($, turnNow, live => (live ? { ...live, agents: live.agents + 1, overlap: live.overlap || e.background === true } : live))
    }
    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      await refreshAgents($)
      return next(e)
    }
    // The closing line is appended while this hook runs: the append waits
    // for this promise, so the line is drawn with its receipt.
    const ready = receiptOf($, e)
    pending = ready
    const r = await ready.catch(error => {
      fault('turn receipt', error)
      return undefined
    })
    if (r) mended('turn receipt')
    // Claude Code finished the turn even if we couldn't build its receipt.
    await update($, turnNow, () => null)
    askSince = undefined
    void rosterChanged($)
    // An error while a window reads full: the usage limit stopped the turn.
    if (e.reason === 'error') $.clock.after(1, () => void limitStopped($))
    // The rest takes a moment (a local context count, the day's ledger), so it
    // runs after the turn's closing line is drawn, not before.
    if (r) $.clock.after(1, () => void afterTurn($, r, e.isAborted))
    void refreshGit($)
    void refreshAgents($)
    // An account manager may switch accounts between turns: read it again
    // now if the reading is old, else within two minutes, so the account the
    // turn's cache was written under is confirmed after it was written.
    if (config.accountCommand) {
      const age = (await nowMs($)) - accountAt
      if (age > 120_000) void refreshAccount($)
      else if (!accountSoon) {
        accountSoon = true
        $.clock.after(120_000 - age + 1000, () => {
          accountSoon = false
          void refreshAccount($)
        })
      }
    }
    return next(e)
  })

  // The turn's closing line is appended right after `turn.complete`: its id
  // is the one the line's `TurnDuration` drawing carries.
  on('session.append', { door: 'notice' }, async ($, e, next) => {
    if (e.agentId === undefined && e.message.name === 'turn_duration' && pending) {
      const ready = pending
      pending = undefined
      const r = await Promise.race([ready.catch(() => undefined), $.clock.sleep(1500).then(() => undefined)])
      if (r) await update($, receipts, all => {
        const kept = Object.entries(all).sort((x, y) => x[1].endAt - y[1].endAt).slice(-199)
        return { ...Object.fromEntries(kept), [e.uuid]: r }
      })
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // The guard's stop rules: a prompt that would start a turn is refused, with
  // why and the way past, while one is in force. Only with rules the person wrote.
  on('prompt.submit', async ($, e, next) => {
    if (e.origin?.kind === 'composer' || e.origin?.kind === 'bridge') {
      if (idleCadence) {
        idleCadence = false
        await step($, 'config reload', async () => {
          const store = await readStoreSnapshot($)
          if ((await configStamp($, store)) !== stamp) await reloadConfig($, store)
        })
      }
      await touch($)
      // You're back before the reset: the planned "continue" is yours to type now.
      if (resumePlan && !e.command && (await dropResume($))) {
        tell($, 'g-line won\'t send its prompt after the reset: you typed one.', 6000)
        void update($, tick, n => n + 1)
      }
    }
    // A background agent's report, counted off whether or not a stop is in force.
    // The report of work already paid for always arrives: a background agent's, a shell's. Counted off
    // against the agents started, as it was until 0.29.1, a shell that finished first took the one
    // exception and the agent's own report was then refused, and a refused notification is lost.
    const report = e.origin?.kind === 'task-notification'
    if (!config.guard.on || !config.guard.rules.length) return next(e)
    // A headless run (`claude -p`) has no readings before its first request: say the guard can't see, once.
    if (!interactive && !blindSaid && !(await read($, snap)).rateLimits?.length) {
      blindSaid = true
      $.ui.log('g-line guard: no usage readings in this session yet, so its rules cannot act on this prompt.')
    }
    if (!config.guard.rules.some(rule => rule.stop)) return next(e)
    const refused = await guardPrompt($, e, report)
    if (refused) return { drop: refused }
    // A prompt you typed that goes through replaces the held one, once Claude Code takes it: cleared before
    // until 0.30.1, a hook below that refused yours left you with neither.
    const held = queued
    const out = await next(e)
    if (held && queued === held && (e.origin?.kind === 'composer' || e.origin?.kind === 'bridge') && !e.command && !('drop' in out && out.drop)) {
      queued = undefined
      await saveOutbox($, 'held', held.id)
    }
    return out
  }).catch(($, e, next) => next(e))

  // Observed, never changed: a command that replaces the conversation, so its shrink isn't read as idle compaction;
  // and `/model`, so line 2 names the new model as soon as the command has run, not after the next turn.
  on('command.run', async ($, e, next) => {
    if (REPLACING.has(e.command)) replacedAt = await nowSeconds($)
    if (e.command !== 'model') return next(e)
    const out = await next(e)
    await readModel($)
    return out
  }).catch(($, e, next) => next(e))
  on('command.run', { command: COMMAND }, async ($, e) => runCommand($, e))
  on('command.run', { command: OLD_COMMAND }, async ($, e) => runCommand($, e))

  // The line under the prompt: Claude Code keeps its own hint line (its mode
  // label and pills stay live) and draws this text, dim, at its end.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    lastHint = e.props.hint
    if (!e.props.isWorking && e.props.hint in SHORT_HINTS) standingHint = e.props.hint
    if (await read($, hidden)) return next(e)
    await read($, tick)
    const seconds = await nowSeconds($)
    const s = await read($, snap)
    const extras = await extrasNow($)
    if (config.lines === 0) return next(e)
    if (config.lines === 2) {
      // Line 1 rides at the end of the hint line, drawn dim by the engine.
      // Line 2 is the mod's own row directly under it, in colour. The mode
      // label the engine draws before the hint is the engine's: a mod can
      // shorten the hint's words but not that label.
      const columns = e.viewport?.columns
      const extra = [extras.notices, extras.guard, extras.resume, warmSegment(), extras.agents, extras.others, extras.banked, extras.compact, config.budget ? extras.today : undefined, config.git ? gitSegmentOf(s.git) : undefined, accountSegment(s.account)]
        .filter((one): one is Segment => one !== undefined)
      // The hint stays whole here: a rewritten hint has the engine draw its
      // mode label in a column of its own, which would squeeze line 2 into
      // the hint's column.
      const d = deck(payload(s, seconds, ttl, idle), optionsAt(seconds),
        { now: steadyRoom(columns, e.props.hint, e.props.isWorking, standingHint), next: nextRoom(columns), rows: nextRows(columns) }, extra)
      const engine = await next({ ...e, props: withText(e.props, joined(d.now), false) })
      // On a narrow screen the figures take Pulse's row first: the news goes before a quota does.
      const pulse = d.more.length ? null : await pulseLine($, e, columns)
      const rows = [d.next, ...d.more].filter(row => row.length)
      if (!rows.length && !pulse) return engine
      const { Box, Text } = $.ui.resolve(e)
      return (
        <Box flexDirection="column">
          {engine}
          {rows.map((row, at) => (
            <Box key={`r${at}`} flexDirection="row">
              {row.map((part, index) => [
                index ? <Text key={`s${index}`} dimColor>{' · '}</Text> : null,
                <Text key={`p${index}`} wrap="truncate-end" dimColor={!part.tone || part.tone === 'dim'}
                  bold={part.tone === 'bad'} color={part.tone ? COLORS[part.tone] : undefined}>{part.text}</Text>,
              ])}
            </Box>
          ))}
          {pulse}
        </Box>
      )
    }
    const labels = footerLabels(extras)
    const shown = e.props.tail ? e.props.hint : shownHint(e.props.hint, config.shortHints)
    const base = tailRoom(e.viewport?.columns, e.props.hint, shown)
    const room = base === undefined ? undefined : base - modesWidth(labels)
    // With a budget set, today's spend joins the line once it nears the budget.
    const trailing = config.budget && extras.today && extras.today.tone !== 'dim' && !layoutHas('today') ? [extras.today] : []
    const text = joined(inline(payload(s, seconds, ttl, idle), optionsAt(seconds), s.account, room, extras, trailing))
    const engine = await next(text ? { ...e, props: withText(e.props, text, config.shortHints) } : e)
    const pulse = await pulseLine($, e, e.viewport?.columns)
    if (!pulse) return engine
    const { Box } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {engine}
        {pulse}
      </Box>
    )
  }).catch(($, e, next) => {
    // The drawing failed: Claude Code's own line stands, and the pane says g-line's didn't draw.
    fault('drawing', 'the lines under the prompt')
    return next(e)
  })

  // The footer's mode labels: agents at work and when the context compacts,
  // each only while it has something to say.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (config.lines === 0 || (await read($, hidden))) return next(e)
    const labels = footerLabels(await extrasNow($))
    if (!labels.length) return next(e)
    return next({ ...e, props: { ...e.props, modes: [...e.props.modes, ...labels] } })
  }).catch(($, e, next) => {
    // The drawing failed: Claude Code's own line stands, and the pane says g-line's didn't draw.
    fault('drawing', 'the footer labels')
    return next(e)
  })

  // The spinner: what the running turn has cost and done so far.
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    if (!config.spinner || (await read($, hidden))) return next(e)
    const live = await read($, turnNow)
    if (!live) return next(e)
    await read($, tick)
    const s = await read($, snap)
    const seconds = await nowSeconds($)
    const fiveHour = currentPercent(payload(s, seconds, ttl, idle).rate_limits?.five_hour, seconds)
    const parts = spinnerParts(live, fiveHour)
    const shown = e.props.message ?? e.props.word
    const lead = shown.endsWith('…') || shown.endsWith('...') ? '' : e.props.suffix
    let suffix = parts.length ? `${lead} · ${parts.join(' · ')}` : ''
    // With a footer, Pulse has its own row under the prompt; the spinner
    // carries a headline only in the receipts-only layout, so one shows at a time.
    if (config.pulse && config.lines === 0) {
      // The engine follows the suffix with its own `(38s · ↓ 1.2k tokens)`:
      // the headline takes what is left after keeping room for that.
      const columns = e.viewport?.columns ?? 0
      const room = columns - 4 - width(shown) - width(suffix || lead) - 3 - 34
      const now = await nowMs($)
      const ticker = tickerText(await shownItem($), now - live.startAt, room, now)
      if (ticker) suffix = `${suffix || lead} │ ${ticker}`
    }
    if (!suffix) return next(e)
    return next({ ...e, props: { ...e.props, suffix } })
  }).catch(($, e, next) => {
    // The drawing failed: Claude Code's own line stands, and the pane says g-line's didn't draw.
    fault('drawing', 'the spinner')
    return next(e)
  })

  // The line that closes each turn: Claude Code's own words, then the turn's
  // receipt. The engine's drawing is kept whole; the receipt is laid over
  // the blank end of its row, starting where the engine's words stop.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (config.receipt.length === 0 || e.surface !== 'terminal' || (await read($, hidden))) return next(e)
    const r = (await read($, receipts))[e.requestId]
    if (!r) return next(e)
    const columns = e.viewport?.columns
    let done: string | undefined
    try {
      done = new Date(r.endAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(config.tz ? { timeZone: config.tz } : {}) })
    } catch {
      done = undefined
    }
    const own = turnLineWidth(e.props.word, e.props.durationMs, done)
    // Claude Code may add `· 1 shell still running` or `Waiting for 2
    // background agents to finish` when background work is left, words whose
    // width the mod is not told: then the receipt sits at the row's right end
    // and keeps BACKGROUND_ROOM columns clear for them, or is left out.
    const room = columns === undefined ? undefined : r.background ? columns - BACKGROUND_ROOM : columns - own - 1
    const parts = fitParts(receiptSpec(r, config.receipt), room)
    if (!parts.length) return next(e)
    const engine = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    const place = r.background ? { right: 0 } : { left: own }
    return (
      <Box flexDirection="column">
        {engine}
        <Box position="absolute" bottom={0} {...place} flexDirection="row">
          {parts.map((part, index) => {
            const loud = part.tone === 'accent' || part.tone === 'warn' || part.tone === 'bad'
            return [
              // At the row's right end nothing stands before the first part, so no dot does either.
              ...(index || !r.background ? [<Text key={`s${index}`} dimColor>{SEP}</Text>] : []),
              <Text key={`p${index}`} wrap="truncate-end" dimColor={!loud} bold={loud}
                color={loud && part.tone ? COLORS[part.tone] : undefined}>{part.text}</Text>,
            ]
          })}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => {
    // The drawing failed: Claude Code's own line stands, and the pane says g-line's didn't draw.
    fault('drawing', 'a turn receipt')
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    await read($, tick)
    const seconds = await nowSeconds($)
    const { Box, Text, Button } = $.ui.resolve(e)
    const show = (mode: 'details' | 'card' | 'settings' | 'news' | 'notices' | 'audit') => () => void update($, view, () => mode)
    if ((await read($, view)) === 'card') {
      const lines = await cardText($, seconds)
      const copy = async () => {
        const copied = await $.ui.copy({ text: `${lines.join('\n')}\n${INSTALL}\n`, surface: e.surface })
        tell($, copied.isCopied ? 'Card copied as text.' : 'Could not copy here; select the card text instead.', 5000)
      }
      return (
        <Box flexDirection="column">
          <Box flexDirection="column" borderStyle="round" paddingX={1}>
            {lines.map((line, index) => (
              <Text key={`card-${index}`} bold={index === 0} color={index === 0 ? 'claude' : undefined} dimColor={index > 3}>{line}</Text>
            ))}
            <Text dimColor>{INSTALL}</Text>
          </Box>
          <Box flexDirection="row" gap={1}>
            <Button key="copy" label="Copy as text" hotkey="c" variant="primary" onPress={copy} />
            <Button key="details" label="Details" hotkey="d" onPress={show('details')} />
          </Box>
        </Box>
      )
    }
    if ((await read($, view)) === 'audit') {
      const rows = auditRows(await read($, audit), ms => clock(Math.floor(ms / 1000), seconds, zoneClock))
      return (
        <Box flexDirection="column">
          {rows.map((row, index) => (
            <Text key={`a${index}`} wrap="wrap" bold={row.tone === 'heading'} color={row.tone === 'heading' ? 'claude' : undefined}
              dimColor={row.tone === undefined && index > 0 && rows[index - 1]?.text.startsWith('What this list')}>
              {row.tone === 'heading' && index > 0 ? `\n${row.text}` : row.text}
            </Text>
          ))}
          <Box flexDirection="row" gap={2} marginTop={1}>
            <Button key="details" plain label="Back" hotkey="d" onPress={show('details')} />
            <Button key="close" plain label="Close" hotkey="q" onPress={() => void $.ui.close({ id: PANE })} />
          </Box>
        </Box>
      )
    }
    if ((await read($, view)) === 'notices') {
      const rows = noticeRows(await noticesNow($))
      const columns = Math.max(20, (e.props.bodyColumns ?? 80) - 2)
      const tone = { urgent: 'red', warn: 'yellow', info: undefined } as const
      return (
        <Box flexDirection="column">
          <Text dimColor wrap="wrap">{rows.length ? `${rows.length} ${rows.length === 1 ? 'notice' : 'notices'}, urgent first` : 'No notices right now'}</Text>
          {noticesFailure ? <Text color="yellow" wrap="wrap">{`The last run failed: ${noticesFailure}.${rows.length ? ' Showing the last good list.' : ''}`}</Text> : null}
          {rows.map((row, index) => (
            <Box key={`n${index}`} flexDirection="column" marginTop={1}>
              <Text wrap="wrap" bold={row.level === 'urgent'} color={tone[row.level]}>{`${row.level === 'info' ? '·' : '⚠'} ${row.text}`}</Text>
              {row.detail ? <Text dimColor>{clean(row.detail, columns * 4)}</Text> : null}
            </Box>
          ))}
          <Box flexDirection="row" gap={2} marginTop={1}>
            <Button key="refresh" plain label="Refresh" hotkey="r" onPress={() => { noticesAt = 0; void refreshNotices($).catch(() => undefined) }} />
            <Button key="details" plain label="Back" hotkey="d" onPress={show('details')} />
            <Button key="close" plain label="Close" hotkey="q" onPress={() => void $.ui.close({ id: PANE })} />
          </Box>
        </Box>
      )
    }
    if ((await read($, view)) === 'news') {
      const feed = await read($, pulseAtom)
      // The feed's own order: best first, as its editor ranked it.
      const items = feed?.items ?? []
      const now = await nowMs($)
      const { Link } = $.ui.resolve(e)
      const at = Math.min(await read($, newsAt), Math.max(0, items.length - 1))
      const columns = Math.max(20, (e.props.bodyColumns ?? 80) - 2)
      const rows = e.props.scroll?.bodyRows ?? 30
      const picked = items[at]
      // The picked item in full takes its wrapped text's rows and two more; each other takes three.
      const pickedRows = 2 + Math.ceil([...(picked?.text ?? picked?.title ?? '')].length / columns)
        + (picked?.story ? Math.ceil(([...picked.story].length + 2) / columns) : 0) + (picked?.discussion ? 1 : 0)
      const [start, end] = pageOf(items.length, at, Math.max(3, 1 + Math.floor((rows - 6 - pickedRows) / 3)))
      const fresh = items.filter(item => isNew(item)).length
      const move = (to: number) => () => void update($, newsAt, () => Math.max(0, Math.min(items.length - 1, to)))
      const selected = picked
      const updated = feed?.generatedAt ? Date.parse(feed.generatedAt) : Number.NaN
      const header = [
        items.length ? (end - start < items.length ? `${start + 1}–${end} of ${items.length}, best first` : `${items.length} items, best first`) : 'Nothing in the feed yet',
        Number.isFinite(updated) ? `updated ${ageOf({ title: '', url: '', source: '', at: feed?.generatedAt }, now)} ago` : '',
        fresh ? `${fresh} new since you last looked` : '',
      ].filter(Boolean).join(' · ')
      return (
        <Box flexDirection="column">
          <Text dimColor>{clean(header, columns)}</Text>
          <Box flexDirection="row" flexWrap="wrap" columnGap={2} marginBottom={1}>
            <Button key="open" label="Open" hotkey="o" plain onPress={() => void (selected && openLink($, selected.url, e.surface))} />
            <Button key="next" plain label="Next" hotkey="j" onPress={move(at + 1)} />
            <Button key="previous" plain label="Prev" hotkey="k" onPress={move(at - 1)} />
            <Button key="copy" plain label="Copy" hotkey="c" onPress={async () => {
              if (!selected) return
              const copied = await $.ui.copy({ text: selected.url, surface: e.surface })
              tell($, copied.isCopied ? 'Link copied.' : selected.url, 4000)
            }} />
            {selected?.discussion ? (
              <Button key="discussion" plain label="Comments" hotkey="d" onPress={() => void (selected.discussion && openLink($, selected.discussion, e.surface))} />
            ) : null}
            {selected ? (
              <Button key="mute" plain label={muted(selected, config.pulseMute) ? 'Unmute' : 'Mute source'} hotkey="m"
                onPress={() => void toggleMute($, selected)} />
            ) : null}
            <Button key="refresh" plain label="Refresh" hotkey="r" onPress={() => void refreshPulse($, true)} />
            <Button key="close" plain label="Close" hotkey="q" onPress={() => void $.ui.close({ id: PANE })} />
          </Box>
          {items.slice(start, end).map((item, offset) => {
            const index = start + offset
            const chosen = index === at
            const who = item.author && item.source.startsWith('𝕏 @') ? `𝕏 ${clean(item.author, 24)} ${item.source.replace(/^𝕏 /, '')}`
              : item.via ? `${item.source} via ${item.via}` : item.source
            const meta = [who, ageOf(item, now), item.likes !== undefined ? `♥ ${countOf(item.likes)}` : '',
              item.points !== undefined ? `▲ ${countOf(item.points)}` : ''].filter(Boolean).join(' · ')
            return (
              <Box key={`news-${index}`} flexDirection="column" marginTop={offset ? 1 : 0}>
                <Button key={`item-${index}`} plain onPress={() => void (chosen ? openLink($, item.url, e.surface) : move(index)())}>
                  <Text color={chosen ? 'claude' : undefined}>{chosen ? '▸ ' : '  '}</Text>
                  <Text bold={chosen} dimColor={muted(item, config.pulseMute)}>{clean(chosen ? meta : item.title, columns - (isNew(item) ? 6 : 2) - (muted(item, config.pulseMute) ? 6 : 0))}</Text>
                  {isNew(item) ? <Text color="claude">{' new'}</Text> : null}
                  {muted(item, config.pulseMute) ? <Text dimColor>{' muted'}</Text> : null}
                </Button>
                {chosen ? (
                  <Box flexDirection="column" paddingLeft={2}>
                    {item.text && !item.text.startsWith(item.title.replace(/…$/, '')) ? <Text bold>{item.title}</Text> : null}
                    {item.story ? <Text dimColor>{`↳ ${item.story}`}</Text> : null}
                    <Text>{item.text ?? item.title}</Text>
                    {/* Where Claude Code draws no links it prints a link's address after its text: print it once, whole, for the terminal to find. */}
                    {links ? <Link href={item.url} label={clean(item.url.replace(/^https:\/\/(www\.)?/, ''), columns - 2)} /> : <Text>{item.url}</Text>}
                    {item.discussion ? (links ? <Link href={item.discussion} label="Comments on Hacker News" />
                      : <Text>{`Comments: ${item.discussion}`}</Text>) : null}
                  </Box>
                ) : (
                  <Box paddingLeft={2}><Text dimColor>{clean(meta, columns - 2)}</Text></Box>
                )}
              </Box>
            )
          })}
        </Box>
      )
    }
    if ((await read($, view)) === 'settings') {
      // A narrow pane keeps each setting to one row: its value and where it comes from.
      const wide = (e.props.bodyColumns ?? 0) >= 110
      // Room to breathe between groups when the pane is tall enough for every row and the gaps.
      const airy = (e.props.scroll?.bodyRows ?? 0) >= SETTINGS.length + GROUPS.length * 2 + 5
      const pad = Math.max(...SETTINGS.map(setting => setting.label.length))
      const width = Math.max(...SETTINGS.map(setting => said(setting, config).length)) + 2
      const button = (setting: Setting) => {
        const value = said(setting, config)
        const tone = value === 'on' ? 'success' : undefined
        return (
          <Box key={`row-${setting.key}`} flexDirection="row">
            <Button key={`set-${setting.key}`} plain label={setting.label.padEnd(pad)} hotkey={setting.hotkey}
              onPress={() => void setSetting($, setting, nextValue(setting, config))} />
            <Text color={tone} dimColor={value === 'off'}>{`  ${value.padEnd(width)}`}</Text>
            <Text dimColor wrap="truncate-end">{`${changed(setting, config) ? '• ' : '  '}${originOf(setting, layers)}${wide ? ` · ${setting.help}` : ''}`}</Text>
          </Box>
        )
      }
      return (
        <Box flexDirection="column">
          <Text dimColor>{clean('A key flips it in every open session. • = changed', Math.max(20, (e.props.bodyColumns ?? 80) - 1))}</Text>
          {GROUPS.map(group => (
            <Box key={`group-${group}`} flexDirection="column" marginTop={airy ? 1 : 0}>
              <Text bold>{group}</Text>
              {SETTINGS.filter(setting => setting.group === group).map(button)}
            </Box>
          ))}
          <Box flexDirection="row" gap={2} marginTop={airy ? 1 : 0}>
            <Button key="details" plain label="Back" hotkey="d" onPress={show('details')} />
            <Button key="reset" plain label="Clear my choices" hotkey="z"
              onPress={async () => {
                await keep($, {})
                tell($, 'Choices made with /g-line cleared: your config files, /config and the defaults decide again.', 8000)
              }} />
            <Button key="close" plain label="Close" hotkey="q" onPress={() => void $.ui.close({ id: PANE })} />
          </Box>
          <Text dimColor>{config.guard.rules.length || config.guard.keepWarm
            ? `Guard: ${config.guard.rules.length} ${config.guard.rules.length === 1 ? 'rule' : 'rules'}${config.guard.keepWarm ? ' and keep-warm' : ''}, ${config.guard.on ? `${verdict.rules.length} in force` : 'off'}; /g-line guard says which, once|pause|off|on.`
            : 'Guard: no rules (off). Write them under "guard" in config.json; the README\'s Guard section shows how.'}</Text>
          <Text dimColor>Or type /g-line set pulse on. config.json is ~/.config/g-line/config.json, read again within 15 s of an edit.</Text>
        </Box>
      )
    }
    const rows = await detailRows($, seconds, e.props.bodyColumns)
    const account = (await read($, snap)).account
    const feed = config.pulse ? await shownFeed($) : null
    const now = await nowMs($)
    const { Link } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
          {QUICK.map(setting => (
            <Button key={`set-${setting.key}`} plain label={`${setting.label} ${said(setting, config)}`} hotkey={setting.hotkey}
              onPress={() => void setSetting($, setting, nextValue(setting, config))} />
          ))}
          <Button key="settings" plain label="All settings" hotkey="s" onPress={show('settings')} />
          <Button key="dashboard" plain label="dashboard" hotkey="b" onPress={() => void openDashboard($)} />
          <Button key="audit" plain label="What g-line did" hotkey="a" onPress={() => void flushAudit($).then(() => update($, view, () => 'audit'))} />
        </Box>
        {feed && feed.items.length ? (
          <Box key="h-pulse" flexDirection="row" gap={1}>
            <Text bold>Pulse</Text>
            <Button key="news" plain label={`Read all ${feed.items.length}`} hotkey="n" onPress={() => void openNews($)} />
          </Box>
        ) : null}
        {feed ? feed.items.slice(0, 5).map((item, index) => (
          <Box key={`pulse-${index}`} flexDirection="row" gap={1}>
            <Button key={`pulse-copy-${index}`} label="copy" hotkey={String(index + 1)} plain
              onPress={async () => {
                const copied = await $.ui.copy({ text: item.url, surface: e.surface })
                tell($, copied.isCopied ? 'Link copied.' : item.url, 4000)
              }} />
            {links ? <Link href={item.url} label={item.title} /> : <Text wrap="truncate-end">{item.title}</Text>}
            <Text dimColor>{xLead(item, now) || item.source}</Text>
          </Box>
        )) : null}
        {rows.map(row => (
          <Text key={row.key} bold={row.bold} color={row.tone ? COLORS[row.tone] : undefined} dimColor={row.tone === 'dim'}>
            {row.text}
          </Text>
        ))}
        {account ? <Text dimColor>{account}</Text> : null}
        <Box flexDirection="row">
          <Button key="card" label="Share card" hotkey="c" onPress={show('card')} />
        </Box>
      </Box>
    )
  })
}
