// Drawn lines as HTML. Every character sits in a column, so symbols whose glyph is wider than a
// column in the page's font get a cell of their own.
import type { Line } from './screen'

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const esc = (text: string) => text.replace(/[&<>"]/g, c => ESC[c]!)
const cells = (text: string) => esc(text).replace(/[^\x20-\x7e\u2500-\u257f·×~]/g, c => (c === '…' || c === '→' ? `<i class="n">${c}</i>` : c === '⇧' || c === '⇥' ? `<i class="s">${c}</i>` : `<i>${c}</i>`))

/** A row's HTML. `keep` takes what a press does and names it; with `keys`, what can be pressed is a button. */
export function lineHtml(line: Line, keep?: (press: () => unknown) => number, keys = false): string {
  return line.map(({ t, c, b, u, k, fresh, press }) => {
    const names = [c && `c-${c}`, b && 'b', u && 'u', k === 'caret' && 'caret', fresh && 'fresh'].filter(Boolean).join(' ')
    const part = k && k !== 'caret' && k !== 'you' ? ` data-k="${k}"` : ''
    if (press && keep) return keys
      ? `<button type="button" data-p="${keep(press)}"${names ? ` class="${names}"` : ''}>${cells(t)}</button>`
      : `<span data-p="${keep(press)}"${names ? ` class="${names}"` : ''}>${cells(t)}</span>`
    return names || part ? `<span${names ? ` class="${names}"` : ''}${part}>${cells(t)}</span>` : cells(t)
  }).join('')
}

const isYou = (line: Line) => line.some(s => s.k === 'you')
export const rowHtml = (line: Line, keep?: (press: () => unknown) => number, keys = false) => `<div${isYou(line) ? ' class="you"' : ''}>${lineHtml(line, keep, keys) || ' '}</div>`
export const rowsHtml = (lines: Line[]) => lines.map(line => rowHtml(line)).join('')
