// The sessions in the page's sections. The build draws each one's first frame into the HTML; the page
// brings them to life when they come into view.
import { Machine } from './engine'
import type { Host, Mod } from './engine'
import { Tape } from './tape'
import type { Options, Told } from './tape'
import type { Line } from './screen'

export type Stage = Pick<Options, 'now' | 'zone' | 'locale' | 'hold' | 'changed' | 'breathe'> & { mod: Mod }

/** On a smaller plan than the other sessions, so that what a turn takes from the limits is plain to see. */
export const main = (stage: Stage, host?: Host) => {
  const tape = answering(new Tape({ ...stage, history: true, shown: 'away', id: 'tide', host }))
  tape.engine.allowance = { five: 0.4, week: 5 }
  return tape
}

/** The person's own commands, which config.json may name. */
function answering(tape: Tape): Tape {
  tape.engine.commands['my-account-tool --label'] = () => 'you@example.com'
  return tape
}

export const warm = (stage: Stage, host?: Host) => new Tape({ ...stage, host, shown: true, id: 'warm' })
/** On an API key: no plan windows on line 2, so a headline has room under it at any width. */
export function news(stage: Stage, host?: Host): Tape {
  const tape = new Tape({ ...stage, host, id: 'news' })
  tape.engine.plan = false
  return tape
}

export function notice(stage: Stage, said: { text: string; level: string; n: number }): Tape {
  const tape = new Tape({ ...stage, id: 'notice', config: { notices_command: ['my-alerts-tool', '--json'], notices_interval_minutes: 1 } })
  tape.engine.commands['my-alerts-tool --json'] = () => JSON.stringify({ notices: said.n ? [{ id: `own-${said.n}`, level: said.level, text: said.text }] : [] })
  return tape
}

export function guarded(stage: Stage, guard: unknown): Tape {
  const tape = new Tape({ ...stage, id: 'guard', shown: true, config: { guard } })
  tape.engine.five = 59
  return tape
}

/** Three sessions on one machine: what one writes in the store, the others read. On a plan so large that a turn hardly moves its limits, they all show the same. */
export function trio(stage: Stage): Tape[] {
  const machine = new Machine()
  return ['tide', 'harbour', 'gauge'].map(id => {
    const tape = new Tape({ ...stage, machine, id, folder: id, config: { roster_names: true } })
    tape.engine.allowance = { five: 60, week: 720 }
    return tape
  })
}

export async function openTrio(tapes: Tape[]): Promise<void> {
  const [, harbour, gauge] = tapes as [Tape, Tape, Tape]
  harbour.engine.model = 'sonnet'
  harbour.engine.effort = 'medium'
  for (const tape of tapes) await tape.open()
  await gauge.work('Replay the whole of last winter and compare it.', 'Simmering', 'Bash(bun replay --winter)', 'Day 31 of 90')
  // A beat each, so that every one has read the others' heartbeats.
  for (let i = 0; i < 9; i++) for (const tape of tapes) await tape.wait(16)
}

// ------------------------------------------------------------ the receipts

export const CASES = ['plain', 'log', 'fails', 'model', 'served', 'compact', 'agents', 'guard'] as const
export type Case = (typeof CASES)[number]

/** Plays one turn of its kind in a session of its own and returns its receipt. */
export async function receipt(stage: Stage, what: Case): Promise<{ line: Line; told: Told }> {
  const tape = new Tape({ ...stage, hold: undefined, changed: undefined, id: what,
    ...(what === 'guard' ? { config: { guard: { rules: [{ left: 20, effort: 'medium' }] } } } : {}) })
  const e = tape.engine
  if (what === 'guard') e.five = 83
  await tape.open()
  if (what === 'compact') while (e.ctx < 388_000) await tape.play('reads')
  if (what === 'model') { e.model = 'sonnet'; await e.command('model', 'sonnet') }
  if (what === 'served') tape.served = 'sonnet'
  await tape.play(what === 'log' ? 'reads' : what === 'fails' ? 'fails' : what === 'agents' ? 'agents' : 'turn')
  const line = (await tape.last(400))!
  return { line, told: tape.told }
}
