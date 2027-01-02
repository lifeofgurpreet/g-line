// The switches under the terminal: g-line's own settings table, and the four that live in config.json only.
import { DEFAULTS, SETTINGS, merge, withPatch } from '../../hooks/settings'
import type { Config, Setting } from '../../hooks/settings'
import type { Engine } from './engine'
import { GUARD } from './draws'
import { esc } from './term'

export const CONFIG = '~/.config/g-line/config.json'
type Json = Record<string, unknown>
export type Part = { key: string; label: string; help: string; file?: Json }

/** Written in config.json by hand, so the page writes them there too. */
const FILE: Part[] = [
  { key: 'account', label: 'Account', help: 'The account, under the prompt, from a command of your own.', file: { account_command: ['my-account-tool', '--label'] } },
  { key: 'budget', label: 'Budget', help: 'Today\'s spend under the prompt, against a budget of $50.', file: { today_budget: 50 } },
  { key: 'guard', label: 'Guard rules', help: 'Three rules: lower the effort at 20% left, cheaper agents at 10%, hold prompts at 5%.', file: { guard: GUARD } },
  { key: 'keep', label: 'Keep-warm', help: 'Re-reads an idle conversation before its cache goes cold. Switch it on and go to lunch.', file: { guard: { keep_warm: true } } },
]
const LABELS: Record<string, string> = { spinner: 'Spinner', footer_labels: 'Footer labels', short_hints: 'Short hints', git: 'Git branch', roster: 'Other sessions', 'notify.cache': 'Cold cache',
  'notify.reset': 'Window reset', 'notify.long_turn': 'Long turn', 'notify.agents': 'Agents done', claude_reads: 'Claude reads', export_state: 'Export' }
const HELP: Record<string, string> = {
  spinner: 'The running turn\'s tools, context and 5-hour window, beside the spinner.', footer_labels: 'For the one-line layout: agents and compaction beside the mode.',
  short_hints: 'For the one-line layout: Claude Code\'s own "(shift+tab to cycle)" drawn as ⇧⇥.', git: 'Your branch, under the prompt.',
  roster: 'How many other sessions run on this machine, and which wait for you.', toasts: 'Heads-ups in a box at the top right of the terminal.',
  'notify.cache': 'A notification five minutes before the cache goes cold.', 'notify.reset': 'A notification when a usage window comes back.',
  'notify.long_turn': 'A notification when a long turn ends.', 'notify.agents': 'A notification when a background agent ends.',
  pulse: 'A row of headlines from AI labs and Hacker News under the prompt, from one file on GitHub.', roster_names: 'Says which session waits, by its folder: "harbour waiting".', coach: 'Names /effort or /model when a window runs hot. It changes nothing itself.',
  claude_reads: 'Gives Claude a read-only tool with these figures.', export_state: 'Writes the figures as JSON, for tmux and other bars.' }
export const toggles: readonly Setting[] = SETTINGS.filter(one => one.kind === 'toggle')
export const PARTS: readonly Part[] = [...toggles.map(one => ({ key: one.key, label: LABELS[one.key] ?? one.label, help: HELP[one.key] ?? one.help })), ...FILE]

const saved = (e: Engine) => (e.machine.store.get('settings')?.value ?? {}) as Json
const filed = (e: Engine) => JSON.parse(e.machine.read(CONFIG) ?? '{}') as Json
const has = (raw: Json, part: Part) => part.key === 'keep' ? !!(raw.guard as Json | undefined)?.keep_warm : part.key === 'guard' ? !!(raw.guard as Json | undefined)?.rules : Object.keys(part.file!)[0]! in raw

/** What each setting stands at in a session. */
export function standing(e: Engine): { on: (key: string) => boolean; choice: (key: string) => string; config: Json } {
  const raw = filed(e)
  const config = withPatch(raw, saved(e))
  const now: Config = [raw, saved(e)].reduce<Config>((c, layer) => merge(c, layer), DEFAULTS)
  return {
    on: key => { const part = FILE.find(one => one.key === key); return part ? has(raw, part) : SETTINGS.find(one => one.key === key)?.get(now) === true },
    choice: key => String(SETTINGS.find(one => one.key === key)?.get(now) ?? ''), config,
  }
}

/** Flips one part the way a person would: with the command, or in the file, which g-line reads again within 15 seconds. */
export async function flip(e: Engine, key: string, on: boolean): Promise<void> {
  const part = FILE.find(one => one.key === key)
  if (!part) {
    await e.command('g-line', `set ${key} ${on ? 'on' : 'off'}`)
    // The branch is looked up every 15 seconds.
    return e.pass(key === 'git' && on ? 20 : 1)
  }
  const raw = filed(e)
  if (part.file!.guard) {
    const { guard, ...rest } = raw as { guard?: Json }
    const field = Object.keys(part.file!.guard as Json)[0]!
    const { [field]: _, ...others } = guard ?? {}
    const next = on ? { ...others, ...(part.file!.guard as Json) } : others
    await put(e, Object.keys(next).length ? { ...rest, guard: next } : rest)
  } else {
    const field = Object.keys(part.file!)[0]!
    const { [field]: _, ...rest } = raw
    await put(e, on ? { ...rest, ...part.file } : rest)
  }
}

/** Saves config.json and waits for g-line to read it. */
export async function put(e: Engine, config: Json): Promise<void> {
  e.now += 1
  e.machine.write(CONFIG, JSON.stringify(config), e.now)
  // The file is read again within 15 seconds, and a command it names on the beat after.
  await e.pass(31)
}

export const switchesHtml = () => PARTS.map(part => `<button type="button" role="switch" data-part="${part.key}" aria-checked="${['spinner', 'footer_labels', 'short_hints', 'roster', 'toasts', 'notify.cache', 'notify.reset'].includes(part.key)}" ><i></i><span>${part.label}<small>${esc(part.help)}</small></span></button>`).join('')

/** config.json as a person would write it. */
export function written(config: Json): string {
  const rule = (one: unknown) => JSON.stringify(one).replace(/([:,])(?=["\d{[tf])/g, '$1 ').replace(/^\{/, '{ ').replace(/\}$/, ' }')
  const lines = Object.entries(config).map(([key, value]) => {
    if (key === 'guard' && value && typeof value === 'object') {
      const { rules, ...rest } = value as { rules?: unknown[] }
      const inner = [...(rules ? [`    "rules": [\n${rules.map(one => `      ${rule(one)}`).join(',\n')}\n    ]`] : []), ...Object.entries(rest).map(([k, v]) => `    "${k}": ${rule(v).trim()}`)]
      return `  "guard": {\n${inner.join(',\n')}\n  }`
    }
    return `  "${key}": ${typeof value === 'object' ? rule(value) : JSON.stringify(value)}`
  })
  return lines.length ? `{\n${lines.join(',\n')}\n}` : '{}'
}
