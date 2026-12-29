// Drawn lines as HTML. Every character sits in a column, so symbols whose glyph is wider than a
// column in the page's font get a cell of their own.
import type { Line } from './session'

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const esc = (text: string) => text.replace(/[&<>"]/g, c => ESC[c]!)
const cells = (text: string) => esc(text).replace(/[^\x20-\x7e\u2500-\u257f·×~]/g, c => (c === '…' || c === '→' ? `<i class="n">${c}</i>` : `<i>${c}</i>`))

export function lineHtml(line: Line): string {
  return line.map(({ t, c, b, k }) => {
    const names = [c && `c-${c}`, b && 'b', k === 'caret' && 'caret', k === 'fresh' && 'fresh'].filter(Boolean).join(' ')
    const part = k && k !== 'caret' && k !== 'fresh' && k !== 'you' ? ` data-k="${k}"` : ''
    return names || part ? `<span${names ? ` class="${names}"` : ''}${part}>${cells(t)}</span>` : cells(t)
  }).join('')
}

export const rowsHtml = (lines: Line[]) => lines.map(line => `<div${line.some(s => s.k === 'you') ? ' class="you"' : ''}>${lineHtml(line) || ' '}</div>`).join('')
