// What a terminal shows, as rows of coloured runs: the page draws them, the build prints them, the tests
// read them. `rows` lays out the small tree Claude Code's `ui.render` hooks return. No DOM here.
import { width } from '../../hooks/core'

/** Claude Code's own colour names, and the few the page's transcript needs. */
export type Paint = 'dim' | 'rule' | 'success' | 'warning' | 'error' | 'claude' | 'permission' | 'red' | 'yellow' | 'white'
/** A run of text. `k` names the figure it is, so a press can explain it; `press` is what a press does. */
export type Span = { t: string; c?: Paint; b?: boolean; u?: boolean; k?: string; press?: () => unknown; fresh?: boolean }
export type Line = Span[]

export type Tree = string | number | boolean | null | undefined | Tree[] | { type: unknown; props: Record<string, any>; children: Tree[] }
export const Fragment = 'Fragment'
/** What the mod's JSX compiles to. */
export const h = (type: unknown, props: Record<string, any> | null, ...children: Tree[]): Tree => ({ type, props: props ?? {}, children })
/** Rows Claude Code draws itself, as a node the mod can put its own beside. */
export const raw = (make: (columns: number) => Line[]): Tree => ({ type: 'Raw', props: { make }, children: [] })

export const wide = (line: Line) => line.reduce((n, span) => n + width(span.t), 0)

/** Cuts a row to `room` columns, ending in … when something was lost. */
export function clip(line: Line, room: number): Line {
  if (wide(line) <= room) return line
  const out: Line = []
  let left = room - 1
  for (const span of line) {
    if (width(span.t) <= left) { out.push(span); left -= width(span.t); continue }
    let cut = ''
    for (const c of span.t) { if (width(cut + c) > left) break; cut += c }
    out.push({ ...span, t: cut + '…' })
    break
  }
  return out
}

/** Breaks a row at its spaces, each run keeping its colour. */
export function wrap(line: Line, room: number): Line[] {
  const out: Line[] = []
  let row: Line = []
  let used = 0
  const push = (span: Span, text: string) => {
    const last = row.at(-1)
    if (last && last.c === span.c && last.b === span.b && last.u === span.u && last.k === span.k && last.press === span.press) last.t += text
    else row.push({ ...span, t: text })
    used += width(text)
  }
  for (const span of line) for (const piece of span.t.split(/( +)/)) {
    if (!piece) continue
    if (used + width(piece) <= room) { push(span, piece); continue }
    if (/^ +$/.test(piece)) { if (used) { out.push(row); row = []; used = 0 } continue }
    if (used) { out.push(row); row = []; used = 0 }
    let rest = piece
    while (width(rest) > room) {
      let cut = ''
      for (const c of rest) { if (width(cut + c) > room) break; cut += c }
      push(span, cut); out.push(row); row = []; used = 0
      rest = rest.slice(cut.length)
    }
    if (rest) push(span, rest)
  }
  if (row.length || !out.length) out.push(row)
  return out.map(one => { const last = one.at(-1); return last && / $/.test(last.t) && out.length > 1 ? [...one.slice(0, -1), { ...last, t: last.t.replace(/ +$/, '') }] : one })
}

type Style = Omit<Span, 't'>
const node = (tree: Tree): tree is { type: unknown; props: Record<string, any>; children: Tree[] } => !!tree && typeof tree === 'object' && !Array.isArray(tree)

function styled(props: Record<string, any>, style: Style): Style {
  return { ...style,
    ...(props.color ? { c: props.color as Paint } : props.dimColor ? { c: 'dim' as Paint } : {}),
    ...(props.bold ? { b: true } : {}), ...(props.underline ? { u: true } : {}) }
}

/** The text in a tree, newlines and all, as one run of spans. */
function text(tree: Tree, style: Style = {}): Line {
  if (tree === null || tree === undefined || typeof tree === 'boolean') return []
  if (typeof tree === 'string' || typeof tree === 'number') return [{ ...style, t: String(tree) }]
  if (Array.isArray(tree)) return tree.flatMap(one => text(one, style))
  const { type, props, children } = tree
  if (type === 'Link') return [{ ...style, u: true, t: String(props.label ?? props.href), press: props.open }]
  if (type === 'Button') {
    const press = { ...style, press: props.onPress }
    if (props.label === undefined) return text(children, press)
    const key: Line = props.hotkey ? [{ ...press, t: String(props.hotkey), c: 'permission' }, { ...press, t: ': ' }] : []
    return [...key, { ...press, t: String(props.label), ...(props.variant === 'primary' ? { b: true } : {}) }]
  }
  return text(children, styled(props, style))
}

const broken = (line: Line): Line[] => {
  const out: Line[] = [[]]
  for (const span of line) span.t.split('\n').forEach((part, i) => { if (i) out.push([]); if (part) out.at(-1)!.push({ ...span, t: part }) })
  return out
}
const pad = (line: Line, to: number): Line => { const short = to - wide(line); return short > 0 ? [...line, { t: ' '.repeat(short) }] : line }
const shifted = (lines: Line[], by: number): Line[] => (by > 0 ? lines.map(line => (line.length ? [{ t: ' '.repeat(by) }, ...line] : line)) : lines)

/** Lays `over` on a row from column `at`, as an absolutely placed box lies on the one beneath it. */
function lay(under: Line, over: Line, at: number): Line {
  let room = at
  const out: Line = []
  for (const span of under) {
    if (!room) break
    let cut = ''
    for (const c of span.t) { if (width(cut + c) > room) break; cut += c }
    if (cut) out.push({ ...span, t: cut })
    room -= width(cut)
    if (cut !== span.t) break
  }
  return [...pad(out, at), ...over]
}

/** A tree as rows of at most `columns`. */
export function rows(tree: Tree, columns: number): Line[] {
  if (tree === null || tree === undefined || typeof tree === 'boolean' || tree === '') return []
  if (Array.isArray(tree)) return tree.flatMap(one => rows(one, columns))
  if (!node(tree)) return wrap([{ t: String(tree) }], columns)
  const { type, props, children } = tree
  if (typeof type === 'function') return rows((type as (props: unknown) => Tree)({ ...props, children }), columns)
  if (type === 'Raw') return props.make(columns)
  if (type === Fragment) return rows(children, columns)
  if (type !== 'Box') {
    const lines = broken(text(tree))
    return String(props.wrap ?? 'wrap').startsWith('truncate') ? lines.map(line => clip(line, columns)) : lines.flatMap(line => wrap(line, columns))
  }
  const edge = props.borderStyle ? 1 : 0
  const left = Number(props.paddingLeft ?? props.paddingX ?? 0) + edge
  const right = Number(props.paddingRight ?? props.paddingX ?? 0) + edge
  const room = Math.max(1, columns - left - right)
  const kids = children.flat(Infinity as 1).filter(kid => kid !== null && kid !== undefined && typeof kid !== 'boolean') as Tree[]
  const loose = kids.filter(kid => node(kid) && kid.props.position === 'absolute') as { props: Record<string, any> }[]
  const held = kids.filter(kid => !loose.includes(kid as never))
  let out = props.flexDirection === 'row' ? across(held, room, props) : held.flatMap(kid => rows(kid, room))
  for (const kid of loose) {
    const over = rows(kid as Tree, room)[0] ?? []
    const at = kid.props.right !== undefined ? Math.max(0, room - wide(over) - Number(kid.props.right)) : Number(kid.props.left ?? 0)
    if (!out.length) out = [[]]
    out = [...out.slice(0, -1), clip(lay(out.at(-1)!, over, at), room)]
  }
  if (edge) {
    const rule: Style = { c: 'rule' }
    out = [[{ ...rule, t: `╭${'─'.repeat(columns - 2)}╮` }],
      ...shifted(out, left - 1).map(line => [{ ...rule, t: '│' }, ...pad(line, columns - 2), { ...rule, t: '│' }]),
      [{ ...rule, t: `╰${'─'.repeat(columns - 2)}╯` }]]
  } else out = shifted(out, left)
  const blank = (n: unknown): Line[] => Array.from({ length: Number(n ?? 0) }, () => [])
  return [...blank(props.marginTop), ...out, ...blank(props.marginBottom)]
}

/** Children side by side; what doesn't fit goes to the next row (`flexWrap`), or the last child takes the room that is left. */
function across(kids: Tree[], room: number, props: Record<string, any>): Line[] {
  const gap = Number(props.columnGap ?? props.gap ?? 0)
  const natural = kids.map(kid => rows(kid, 10_000)).filter(lines => lines.length)
  const out: Line[] = []
  let row: Line = []
  let used = 0
  natural.forEach((lines, i) => {
    const size = Math.max(0, ...lines.map(wide))
    const space = used ? gap : 0
    if (used + space + size <= room || !used) {
      const shown = size > room ? rows(kids.filter(kid => rows(kid, 10_000).length)[i]!, room) : lines
      if (shown.length > 1 && !used) { out.push(...shown); return }
      if (space) row.push({ t: ' '.repeat(space) })
      row.push(...shown[0]!)
      used += space + Math.min(size, room)
      return
    }
    if (props.flexWrap === 'wrap') { out.push(row); row = [...lines[0]!]; used = size; return }
    const narrow = rows(kids.filter(kid => rows(kid, 10_000).length)[i]!, Math.max(1, room - used - space))
    const at = used + space
    narrow.forEach((line, n) => { if (n) out.push(row), row = [{ t: ' '.repeat(at) }]; else if (space) row.push({ t: ' '.repeat(space) }); row.push(...line) })
    used = room
  })
  if (row.length) out.push(row)
  return out
}
