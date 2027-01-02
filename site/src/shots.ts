// The pictures of g-line in real sessions: the README's own, from ../docs.
import { esc } from './term'

/** File, name, what it shows, and the same thing in a terminal as narrow as a phone. */
const SHOTS: [string, string, string, string?][] = [
  ['demo.gif', 'An hour away, sped up', 'A real session, sped up. With the cache warm a question costs $0.08. Then the cache counts down for an hour and goes cold, and the next small job costs $0.64. The line had said 84k tokens would be written again. It came to 73k, because the rest was still cached.'],
  ['turn.png', 'A turn and its receipt', 'The receipt of a one-line edit after an hour away: the cache was cold, 73k tokens were written again, keep-warm was not set, and it came to $0.64 at API prices. In a narrow terminal the receipt keeps the cause and the price.', 'turn-narrow.png'],
  ['hero.png', 'An ordinary turn', 'Most turns look like this: the time, the price and how much came from the cache, all in grey. This one ran on Opus 5.5.'],
  ['details-pane.png', 'The pane: /g-line', 'The /g-line pane: the model, the context, both limits, the cache, the last turns with what each one cost and took from your limits, what fills the context, and today\'s total. It sits beside the session in a wide terminal and under it in a narrow one.', 'details-pane-narrow.png'],
  ['settings.png', 'Settings: /g-line settings', 'The settings, each with its key, its value and where the value comes from.', 'settings-narrow.png'],
  ['agents.png', 'Agents at work', 'Three background agents. Line 2 says "agents 3 running", and Claude Code lists the three below. The cold turn\'s receipt is still there above them.', 'agents-narrow.png'],
  ['card.png', 'The share card: /g-line card', 'The share card in the pane: the model, the turns, the tool calls, the cache share, the cost at API prices and the total for the day.', 'card-narrow.png'],
  ['spinner.png', 'While a turn runs', 'The spinner counts 7 tools and 71k tokens of context, with the 5-hour window at 37%.'],
  ['guard.png', 'A rule holds a prompt', 'The guard sends a prompt back and says how much of the window is left and when the hold lifts. The 4% is a try-out, which is why it says simulated: /g-line guard simulate tries your rules without spending anything.', 'guard-narrow.png'],
  ['pulse-row.png', 'Pulse, under the prompt', 'With Pulse on, one headline has the row under g-line\'s own.'],
  ['pulse.png', 'Pulse, on the spinner', 'In the receipts-only layout nothing is drawn under the prompt, so the headline is beside the spinner while a turn runs. This one ran on Opus 5.5.'],
  ['news.png', 'The reader: /g-line news', 'The news reader in the terminal, with its keys.'],
  ['dashboard.png', 'The dashboard', 'The dashboard in a browser: usage windows, sessions and two weeks of cost by day. This one is the real page, made from sample figures.'],
]

/** Width and height, from the file's own header. */
function size(data: Uint8Array, name: string): [number, number] {
  const view = new DataView(data.buffer, data.byteOffset)
  return name.endsWith('.gif') ? [view.getUint16(6, true), view.getUint16(8, true)] : [view.getUint32(16), view.getUint32(20)]
}

export async function figuresHtml(put: (name: string, data: Uint8Array) => Promise<string>): Promise<string> {
  const picture = async (name: string) => {
    const data = await Bun.file(new URL(`../../docs/${name}`, import.meta.url)).bytes()
    const [width, height] = size(data, name)
    return { src: await put(name, data), width, height }
  }
  const figures = await Promise.all(SHOTS.map(async ([name, title, alt, small]) => {
    const { src, width, height } = await picture(name)
    const thin = small ? await picture(small) : undefined
    return `<figure><a href="${src}"><picture>${thin ? `<source media="(max-width: 760px)" srcset="${thin.src}" width="${thin.width}" height="${thin.height}">` : ''}<img src="${src}" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${esc(alt)}"></picture></a><figcaption><b>${esc(title)}</b> <span>${esc(alt)}</span></figcaption></figure>`
  }))
  return figures.join('')
}
