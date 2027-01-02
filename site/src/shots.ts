// The pictures of g-line in real sessions: the README's own, from ../docs.
import { esc } from './term'

const SHOTS: [string, string, string][] = [
  ['demo.gif', 'An hour away, sped up', 'A real Claude Code session: a one-line edit after an hour away closes with "cache cold, rebuilt 81k, API $0.71", then the cache counts down for an hour and goes cold again.'],
  ['hero.png', 'A turn and its receipt', 'A turn closes with its time, what it cost and its cache share. The coloured line under the prompt has the model, the cache and both windows.'],
  ['details-pane.png', 'The pane: /g-line', 'The /g-line pane beside a session: the model, the context, both windows, the cache, the agents and the last turns.'],
  ['settings.png', 'Settings: /g-line settings', 'The settings, each with its key, its value and where the value comes from.'],
  ['agents.png', 'Agents at work', 'Three background agents: line 1 ends in "agents 3 running", and Claude Code lists the three below.'],
  ['card.png', 'The share card: /g-line card', 'The share card in the pane: the model, the turns, the tool calls, the cache share, the cost at API prices and the total for the day.'],
  ['spinner.png', 'While a turn runs', 'The spinner counts 7 tools and 71k tokens of context, with the 5-hour window at 37%.'],
  ['guard.png', 'A rule holds a prompt', 'The guard sends a prompt back and says how much of the window is left and when the hold lifts.'],
  ['pulse.png', 'Pulse, under the prompt', 'A headline on the row under g-line\'s own.'],
  ['news.png', 'The reader: /g-line news', 'The news reader in the terminal, with its keys.'],
  ['dashboard.png', 'The dashboard', 'The dashboard in a browser: usage windows, sessions and two weeks of cost by day.'],
]

/** Width and height, from the file's own header. */
function size(data: Uint8Array, name: string): [number, number] {
  const view = new DataView(data.buffer, data.byteOffset)
  return name.endsWith('.gif') ? [view.getUint16(6, true), view.getUint16(8, true)] : [view.getUint32(16), view.getUint32(20)]
}

export async function figuresHtml(put: (name: string, data: Uint8Array) => Promise<string>): Promise<string> {
  const figures = await Promise.all(SHOTS.map(async ([name, title, alt]) => {
    const data = await Bun.file(new URL(`../../docs/${name}`, import.meta.url)).bytes()
    const [width, height] = size(data, name)
    const src = await put(name, data)
    return `<figure><a href="${src}"><img src="${src}" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${esc(alt)}"></a><figcaption><b>${esc(title)}</b> <span>${esc(alt)}</span></figcaption></figure>`
  }))
  return figures.join('')
}
