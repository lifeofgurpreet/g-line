// The lines under the prompt in plain words: each figure as it stands, and what it means. No DOM here.
import type { Engine } from './engine'
import { dollars } from './engine'
import type { Line, Paint } from './screen'
import type { Tape } from './tape'

export type Crib = { keys: string[]; shown: string; c?: Paint; means: string; seen: boolean }

const ORDER = ['model', 'context', 'cache', 'five_hour', 'seven_day', 'compact', 'agents', 'others', 'guard', 'notices', 'today', 'git', 'account'] as const
const WITH: Record<string, string> = { five_hour: 'five_hour_next', seven_day: 'seven_day_next' }

/** `2h 46m` as it is said: `2 hours 46 minutes`. */
const said = (span: string) => span.replace(/(\d+)([dhm])/g, (_, n, unit) => `${n} ${{ d: 'day', h: 'hour', m: 'minute' }[unit as 'd']}${n === '1' ? '' : 's'}`)

function means(key: string, text: string, e: Engine): string {
  const size = /\(?(\d+k)\)?/.exec(text)?.[1]
  const percent = /(\d+)%/.exec(text)?.[1]
  switch (key) {
    case 'model': return text.includes('→') ? 'The model, and the effort your rule lowered it to.' : 'The model, and how hard it thinks.'
    case 'context': return `The conversation fills ${percent}% of what the model can hold.`
    case 'cache': {
      if (/compacted/.test(text)) return 'The conversation is a short summary now. The next turn sends that.'
      const again = usd(dollars({ read: 0, write: e.ctx, output: 0 }, e.model))
      if (/cold/.test(text)) return `${/model/.test(text) ? 'Each model keeps a cache of its own' : 'You were away too long'}. The next turn writes all ${size ?? 'the'} tokens again, for ${again}.`
      const left = /~((?:\d+[dhm] ?)+)/.exec(text)?.[1]
      return `Reply within ${left ? said(left.trim()) : 'a minute'} and Claude re-reads the conversation for ${usd(dollars({ read: e.ctx, write: 0, output: 0 }, e.model))}. Later, it costs ${again}.`
    }
    case 'five_hour': case 'seven_day': {
      const name = key === 'five_hour' ? 'your 5-hour limit' : 'the week'
      // A clock time where the line has one, and otherwise how long it is.
      const clock = /(?:\(|back )((?:[A-Z][a-z]{2} )?\d\d:\d\d)/.exec(text)?.[1], span = /(?:resets|back)(?: in)? ((?:\d+[dhm] ?)+)/.exec(text)?.[1] ?? /\(((?:\d+[dhm] ?)+)\)/.exec(text)?.[1]
      const back = clock ? (/^\d/.test(clock) ? `at ${clock}` : clock) : span ? `in ${said(span.trim())}` : 'at its reset'
      const fills = /full (?:in )?~((?:\d+[dhm] ?)+)/.exec(text)?.[1]
      if (/ reset(,|$)/.test(text.trim())) return `${key === 'five_hour' ? 'Your 5-hour window' : 'Your week'} has started again since the last response. Your next turn brings its new figure.`
      if (/ last | old/.test(text)) return `${percent}% of ${name} was used at the last response. The next one brings a new figure.${clock || span ? ` It starts again ${back}.` : ''}`
      if (fills) return `${percent}% of ${name} is used. At this rate the rest lasts ${said(fills.trim())}, and it comes back ${back}.`
      if (/full|reached/.test(text)) return `All of ${name} is used. It comes back ${back}.`
      return `${percent}% of ${name} is used. It starts again ${back}.`
    }
    case 'compact': return 'About how many more turns fit before Claude Code sums the conversation up.'
    case 'agents': return 'Agents at work for this session.'
    case 'others': return /waiting/.test(text) ? 'Your other sessions on this machine. One of them has asked you something.' : 'Your other sessions on this machine.'
    case 'guard': return /held/.test(text) ? 'Your rule holds prompts back to save what is left. Send the same one twice and it goes anyway.' : 'A rule of yours is in force.'
    case 'notices': return 'A warning from a tool of your own.'
    case 'today': return 'What today adds up to at API prices, on every session here.'
    case 'git': return 'The branch you are on. The * means there are changes you haven\'t committed.'
    default: return 'Whose account this is, from a command of your own.'
  }
}
const usd = (n: number) => `$${n.toFixed(2)}`

/** Every figure the lines have at any width, and whether this width shows it. */
export async function crib(tape: Tape, columns: number): Promise<Crib[]> {
  const spans = (rows: Line[]) => rows.flat().filter(part => part.k)
  const all = spans(await tape.footer(260)), here = new Set(spans(await tape.footer(columns)).map(part => part.k))
  const rows = ORDER.flatMap((key): Crib[] => {
    const own = all.find(part => part.k === key), next = all.find(part => part.k === WITH[key])
    if (!own && !next) return []
    const [one, two] = [own, next].map(part => part?.t.trim().replace(/^· /, '') ?? '') as [string, string]
    // `5h full` comes before when it is back, whichever of the two lines has it.
    const [lead, tail] = / full$/.test(two) ? [two, one] : [one, two]
    const shown = lead && tail ? `${lead}${/ last /.test(lead) ? ' · ' : / full$/.test(lead) ? ', ' : ' '}${tail.replace(/^(5h|wk) /, '')}` : lead || tail
    return [{ keys: [key, WITH[key]].filter((one): one is string => !!one), shown, c: next?.c && next.c !== 'dim' ? next.c : own?.c, means: means(key, shown, tape.engine),
      seen: here.has(key) || (!!next && here.has(WITH[key])) }]
  })
  return rows.length ? rows : [{ keys: [], shown: 'Nothing under the prompt', means: 'This layout keeps the receipt on each turn\'s last line, and the figures beside the spinner while Claude works.', seen: true }]
}

export const cribHtml = (rows: readonly Crib[], escape: (text: string) => string) => rows.map(row =>
  `<div data-fig="${row.keys.join(' ')}"${row.seen ? '' : ' class="off"'}><dt${row.c && row.c !== 'dim' ? ` class="c-${row.c}"` : ''}>${escape(row.shown)}</dt><dd>${row.seen ? '' : '<b>Needs a wider terminal.</b> '}${escape(row.means)}</dd></div>`).join('')

/** What each part of a receipt means. The first that matches. */
const PARTS: readonly [RegExp, (part: string) => string][] = [
  [/^(API )?\$/, () => 'The turn at API prices. On a flat plan nobody bills you this: it shows which turns are the big ones.'],
  [/^cache read/, part => `${/\d+%/.exec(part)?.[0]} of what Claude read came from the prompt cache, at a fortieth of the price.`],
  [/^cache cold/, () => 'Your last turn was over an hour before, so the prompt cache had run out.'],
  [/^rebuilt/, part => `All ${/\d+k/.exec(part)?.[0]} tokens of the conversation were written again, which is most of the price.`],
  [/^keep-warm/, () => 'g-line can keep the cache warm while you are away, if you ask it to. Here nobody had.'],
  [/recent$/, part => `${/\d+/.exec(part)?.[0]} times what your last few turns cost.`],
  [/^acct Δ/, () => 'About how far your account\'s limits moved while this turn ran.'],
  [/context$|ctx$/, () => 'What this turn added to the conversation. Every later turn reads it again.'],
  [/^model changed/, () => 'Each model keeps a prompt cache of its own, so this one started from nothing.'],
  [/^cache write|^wrote/, () => 'Tokens this turn wrote to the cache. Writing costs forty times what reading does.'],
  [/failed/, () => 'Calls that failed in this turn, and which tool they were.'],
  [/^compacted/, () => 'Claude Code summed the conversation up in this turn: its size before and after.'],
  [/^answered by/, () => 'Claude Code fell back to another model than the one you asked for.'],
  [/^guard|effort/, () => 'What a rule of yours changed about this turn.'],
  [/agents?$/, () => 'The agents this turn started.'],
  [/tools?$/, () => 'The tool calls this turn made.'],
  [/^(out|↓)|tokens$/, () => 'What Claude wrote in this turn, in tokens.'],
]
export const receiptMeans = (part: string): string | undefined => PARTS.find(([is]) => is.test(part.trim()))?.[1](part)

/** A receipt in plain words, a row for each of its parts. */
export const receiptCrib = (receipt: string): Crib[] => receipt.split(' · ').flatMap(part => { const means = receiptMeans(part); return means ? [{ keys: ['receipt'], shown: part, means, seen: true }] : [] })
