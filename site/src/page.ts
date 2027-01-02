import { width } from '../../hooks/core'
import { parseGuard, ruleText } from '../../hooks/guard'
import { auditRows } from '../../hooks/audit'
import type { AuditLog } from '../../types'
import { crib, cribHtml, receiptCrib, receiptMeans } from './crib'
import { MODELS, dollars } from './engine'
import type { Effort, Host, Model } from './engine'
import { DRAWS, bill, billRows, week, weekSvg } from './draws'
import type { At } from './draws'
import { mod } from './gen/mod.js'
import { Glass } from './glass'
import { PARTS, flip, put, standing, written } from './parts'
import { guarded, main, news, notice, openTrio, receipt, trio, warm } from './scenes'
import type { Case, Stage } from './scenes'
import { Fragment, h, wrap } from './screen'
import type { Line } from './screen'
import { offsetOf } from './tape'
import type { Act, Tape } from './tape'
import { esc, rowsHtml } from './term'

const $ = <T extends Element = HTMLElement>(q: string, root: ParentNode = document) => root.querySelector<T>(q)!
const $$ = <T extends Element = HTMLElement>(q: string, root: ParentNode = document) => [...root.querySelectorAll<T>(q)]
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
const phone = matchMedia('(max-width: 760px)')
const root = document.documentElement
root.classList.add('js')
/** What is pressed before its section has started is kept, and done once it has. */
const wired = new WeakSet<Element>()
const early = new Set<Element>()
document.addEventListener('click', event => {
  const one = (event.target as Element).closest?.('[data-do]')
  if (!one || wired.has(one)) return
  early.add(one)
  one.setAttribute('aria-busy', 'true')
}, true)
document.addEventListener('submit', event => {
  event.preventDefault()
  const form = event.target as HTMLFormElement
  if (form.matches('[data-notice]') && !wired.has(form)) { early.add(form); form.setAttribute('aria-busy', 'true') }
})

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })
/** As g-line writes a time under the prompt. */
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const k = (n: number) => `${Math.round(n / 1000)}k`
const usd = (n: number) => `$${n.toFixed(2)}`
const rest = (ms: number) => new Promise<void>(done => setTimeout(done, ms))

// ------------------------------------------------- what the made-up machine can do

const DASHBOARD = /\/g-line\/dashboard\.html$/
let fetched = 0
const host: Host = {
  fetch: async url => {
    const got = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
    fetched += 1
    return { ok: got.ok, text: await got.text() }
  },
  open: url => { if (DASHBOARD.test(url)) sheet(url); else if (/^https:/.test(url)) window.open(url, '_blank', 'noopener') },
  copy: text => { void navigator.clipboard?.writeText(text).catch(() => undefined) },
  notify: (text, title) => banner(text, title),
}
const stage: Omit<Stage, 'changed'> = { mod: mod(h, Fragment), now: Date.now(), zone, locale: 'en-GB', hold: still ? undefined : rest, breathe: () => rest(0) }

/** The same machine, for a session whose clock the page runs: a warning about its cache goes when it is no longer so. */
const hostOf = (of: () => Tape | undefined): Host => ({ ...host, notify: (text, title) => banner(text, title, /goes cold/.test(text) ? () => of()?.cooling !== false : undefined) })

/** A notification, as the desktop would show it. */
function banner(text: string, title = 'Claude Code', stands?: () => boolean): void {
  const box = document.createElement('div')
  box.className = 'note'
  box.innerHTML = `<b>${esc(title)}</b><p>${esc(text)}</p>`
  const notes = $('.notes')
  notes.replaceChildren(box)
  const watch = stands ? setInterval(() => { if (!stands()) gone() }, 250) : 0
  const gone = () => { clearInterval(watch); box.remove() }
  setTimeout(gone, 7_000)
  box.addEventListener('click', gone)
}

// ------------------------------------------------------------- the session

const box = $('#main')
const edge = $('.edge')
const ruler = $('.ruler')
const said = $('#said')
let touched = false
let columns = 0
let most = 132
let chosen = 0
let narrow = 56

/** Set once the session stands as the visitor finds it: until then its clock and figures are of an hour ago. */
let up = false
const tape: Tape = main({ ...stage, changed: () => { if (up) { glass?.paint(); follow() } } }, hostOf(() => tape))
const e = tape.engine
const glass: Glass | undefined = new Glass(box, tape, { prompt: true, figure: explain, touched: () => { touched = true }, answered, grow: 24, drawn: lines => { label(lines); read() } })
/** A strip of line 2 needs 63 columns for its first row to end on a whole figure. */
const STRIP = 63
const fits = (room: number, wide: number, most = 16) => Math.min(most, Math.floor((room / wide) * 200) / 100)

function measure(): void {
  const room = $('.machine').clientWidth - (phone.matches ? 8 : 52)
  const size = phone.matches ? fits(room, narrow) : 16
  const cell = size / 2
  most = Math.min(150, Math.floor(room / cell))
  columns = phone.matches ? narrow : Math.min(chosen || 120, most)
  const height = phone.matches ? Math.round(size * 1.42) : 22
  // Few enough that a phone's first screen holds buttons, and that a laptop holds the switches as well.
  const above = $('.plate').getBoundingClientRect().bottom + scrollY
  const rows = phone.matches ? Math.max(12, Math.min(16, Math.floor((innerHeight - above - 54) / height))) : Math.max(15, Math.min(20, Math.floor((innerHeight - 552) / 22)))
  root.style.setProperty('--cell', `${cell}px`)
  box.style.width = phone.matches ? '' : `${columns * cell + 20}px`
  glass!.size({ columns, rows, size, height })
  edge.setAttribute('aria-valuemax', String(most))
  edge.setAttribute('aria-valuenow', String(columns))
  for (const one of $$<HTMLInputElement>('[name=width]')) { one.checked = Number(one.value) === columns; if (!phone.matches) one.disabled = Number(one.value) > most }
  const marks = [44, 60, 80, 100, 120, 140].filter(n => n <= most && Math.abs(n - columns) > 5)
  ruler.replaceChildren(...[...marks, columns].map((n, i) => {
    const mark = document.createElement('b')
    mark.textContent = i === marks.length ? `< ${n} >` : String(n)
    mark.style.left = `${n * cell + 10}px`
    if (i === marks.length) mark.className = n * cell + 50 > room ? 'at end' : 'at'
    return mark
  }))
}

/** How much of the terminal stays in view while the controls scroll: on a phone its last rows, from the receipt down. */
function pinned(): number {
  if (getComputedStyle(box).position !== 'sticky') return 0
  return phone.matches ? Math.min(box.offsetHeight, glass!.view.height * 10 + 6) : box.offsetHeight
}
// The tabs stop under it.
new ResizeObserver(() => {
  root.style.setProperty('--gh', `${Math.max(0, pinned() - 1)}px`)
  root.style.setProperty('--over', `${Math.min(0, pinned() - box.offsetHeight)}px`)
}).observe(box)

/** Beside the terminal, where the machine has room there: which line is which. */
function label(lines: readonly Line[]): void {
  const view = glass!.view
  const wide = !phone.matches && !e.pane && (most - columns) * (view.size / 2) >= 150
  const at = (i: number) => `${i * view.height + 8}px`
  const foot = lines.findLastIndex(line => /^─+$/.test(line[0]?.t ?? '')) + 1
  const receipt = lines.findLastIndex(line => line.some(part => part.k === 'receipt'))
  const show = (name: string, row: number, on = true) => { const one = $(`[data-label=${name}]`); one.hidden = !wide || !on; one.style.top = at(row) }
  show('press', 0, receipt > 3)
  show('receipt', receipt, receipt >= 0)
  const figures = !tape.asking && foot > 0 && !e.typed.startsWith('/')
  show('now', foot, figures && lines.length > foot)
  show('next', foot + 1, figures && lines.length > foot + 1 && standing(e).choice('lines') === '2')
}

// The figures in plain words, as they stand. Pointing at one lights it up on the screen.
const key = $('[data-crib]')
let cribbed = ''
let receipted = ''
let cribbing = false
function read(): void {
  if (cribbing || !columns) return
  cribbing = true
  void crib(tape, tape.columns).then(rows => {
    const html = cribHtml(rows, esc)
    if (html !== cribbed) { cribbed = html; key.innerHTML = html }
    if (tape.receipt !== receipted) { receipted = tape.receipt; $('[data-receipt]').innerHTML = cribHtml(receiptCrib(receipted), esc) }
  }).finally(() => { cribbing = false })
}
const light = (from?: Element | null) => { box.dataset.lit = from?.closest<HTMLElement>('[data-fig]')?.dataset.fig ?? '' }
for (const list of [key, $('[data-receipt]')]) {
  list.addEventListener('pointerover', event => light(event.target as Element))
  list.addEventListener('pointerleave', () => light())
  list.addEventListener('click', event => light(event.target as Element))
}

/** What is in backticks stands out, as it does in the terminal. */
const words = (text: string) => esc(text).replace(/`([^`]+)`/g, '<b>$1</b>')

/** The paper under the screen: a receipt, whole, and what it means. */
function print(text: string, line = '', cut = false): void {
  const paper = said.parentElement!
  $('.cut', paper).hidden = !cut
  $('.line', paper).textContent = line
  said.innerHTML = words(text)
  // A day prints a receipt every second: the paper would still be feeding when the next one came.
  if (tape.running === 'day') return
  paper.classList.remove('feed')
  void paper.offsetWidth
  paper.classList.add('feed')
}

// The same words over the terminal, while the paper that has them is out of sight.
const tip = $('.tip')
let tipping = 0
let tipped = 0
let toRead = false
/** While lunch plays from up here, what happens is said here too. */
let aloud = false
function hint(text = '', line = '', lunch = false, under = false): void {
  clearTimeout(tipping)
  tipped = Date.now()
  tip.hidden = !text
  if (!text) return
  // Where the terminal is partly scrolled away, over the part of it that shows.
  // A figure that was pressed stays in view: what it means goes under the terminal.
  tip.classList.toggle('under', under)
  tip.style.top = under ? '100%' : `${Math.max(0, -box.getBoundingClientRect().top)}px`
  toRead = under
  $('b', tip).textContent = line
  $('span', tip).textContent = text
  $('[data-lunch]', tip).hidden = !lunch
  tipping = window.setTimeout(hint, (lunch ? 9_000 : 4_000) + text.length * 50)
  const over = tip.getBoundingClientRect().bottom + 8 - innerHeight
  if (toRead && over > 0) scrollBy({ top: over, behavior: still ? 'auto' : 'smooth' })
}
tip.addEventListener('click', event => {
  event.stopPropagation()
  hint()
  // The switch says what to do next, and its key is further up than the switches are.
  if (!(event.target as Element).closest('[data-lunch]')) return
  aloud = true
  press(keys.find(key => key.dataset.act === 'lunch')!)
})
/** Says what a press did: on the paper, and by the figures themselves where the paper can't be seen. */
function answer(text: string, line = '', figure = false): void {
  print(text, line)
  const paper = $('.slip').getBoundingClientRect()
  // Begun on screen and cut off by its edge: scrolled into view, not said twice.
  if (paper.bottom > innerHeight + 8 && paper.top < innerHeight - 30 && paper.top >= box.getBoundingClientRect().bottom - 8) { hint(); frame() }
  else if (paper.bottom > innerHeight + 8 || paper.top < box.getBoundingClientRect().bottom - 8) {
    hint(text, line, false, figure)
    // No half of it left showing between the terminal and the tabs.
    const left = paper.bottom - box.getBoundingClientRect().bottom
    if (paper.top < box.getBoundingClientRect().bottom - 8 && left > 0) scrollBy({ top: left + 2, behavior: still ? 'auto' : 'smooth' })
  }
  else hint()
}

/** A question's answer may be longer than the rows that show: where the paper can't be seen either, it goes under them. */
function answered(): void {
  const { line, say } = tape.told
  if (!line?.startsWith('❯')) return
  const paper = $('.slip').getBoundingClientRect()
  if (paper.bottom > innerHeight + 8 || paper.top < box.getBoundingClientRect().bottom - 8) answer(say, line, true)
}

let told = tape.told
let stood = ''
/** After anything happens in the session: its clock, the paper, and every control that shows how it stands. */
function follow(): void {
  $('#clock').textContent = clock(e.now)
  if (tape.told !== told) { told = tape.told; if (Date.now() - tipped > 1_500) hint(); if (told.say) { print(told.say, told.line, told.cut); if (aloud) answer(told.say, told.line) } }
  suggest()
  const now = JSON.stringify([e.model, e.effort, e.machine.store.get('settings')?.value, e.machine.read('~/.config/g-line/config.json')])
  if (now === stood) return
  stood = now
  const s = standing(e)
  const pick = (name: string, value: string) => { const one = $<HTMLInputElement>(`[name="${name}"][value="${value}"]`); if (one) one.checked = true }
  pick('model', e.model)
  pick('effort', e.effort)
  pick('lines', s.choice('lines'))
  pick('receipt', s.choice('receipt'))
  for (const one of $$('[data-part]')) one.setAttribute('aria-checked', String(s.on(one.dataset.part!)))
  $('[data-config]').textContent = written(s.config)
  $('[data-empty]').hidden = Object.keys(s.config).length > 0
}

// ------------------------------------------------------------- the buttons

const keys = $$<HTMLButtonElement>('[data-act]')
const ORDER: Act[] = ['lunch', 'turn', 'fails', 'reads', 'agents', 'day']
let upNext: Act = 'turn'

function suggest(): void {
  const reply = tape.told.sum === 'reply' && tape.running === 'lunch'
  for (const key of keys) {
    const mine = key.dataset.act as Act
    key.classList.toggle('next', tape.running ? reply && mine === 'turn' : mine === upNext)
    key.classList.toggle('busy', tape.running === mine)
    if (mine !== 'turn') continue
    // Only when it changes: Safari drops a click whose label was replaced while the button was down.
    const label = $('span', key)
    const words = reply ? 'Reply in time' : 'Run a turn'
    if (label.textContent !== words) label.textContent = words
  }
}

function play(act: Act): void {
  // Lunch is followed by the turn that pays for it; the rest in the order they stand.
  void tape.play(act).then(() => { aloud = false; upNext = act === 'lunch' ? 'turn' : act === 'turn' && !tape.told.line?.includes('cache cold') ? 'lunch' : ORDER[(ORDER.indexOf(act) + 1) % ORDER.length]!; suggest() })
  suggest()
}

/** Brings the screen, its buttons and the paper that explains them into view together. */
function frame(): void {
  const below = $('.slip').getBoundingClientRect().bottom - innerHeight
  const above = $('.machine').getBoundingClientRect().top
  if (below > 0 && above > 0) scrollBy({ top: Math.min(below, above), behavior: still ? 'auto' : 'smooth' })
}

/** After a command: a pane that opened over the session is read from its top. */
async function unfold(): Promise<void> {
  await rest(still ? 0 : 260)
  if (!e.pane || glass!.beside) return frame()
  const at = $('.machine').getBoundingClientRect().top
  if (at < 0 || at > innerHeight * 0.3) scrollBy({ top: at, behavior: still ? 'auto' : 'smooth' })
}

/** A pane that lies over the whole session would hide what comes next. */
const clear = () => { if (e.pane && !glass!.beside) e.pane = undefined }
const press = (key: HTMLButtonElement) => { touched = true; clear(); play(key.dataset.act as Act); frame() }
for (const key of keys) key.addEventListener('click', () => press(key))
document.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).closest('input, select, textarea, [role=slider], dialog')) return
  const key = keys[Number(event.key) - 1]
  if (key) press(key)
  // Someone who starts to write means the prompt, whichever button they pressed last.
  else if (/^[a-z/]$/i.test(event.key) && !e.pane && onScreen(box)) glass!.focus()
})
for (const one of $$('[data-say]')) one.addEventListener('click', async () => {
  const said = one.dataset.say!
  touched = true
  if (!said.startsWith('/g-line')) clear()
  if (said === '/g-line news' && !standing(e).on('pulse')) {
    print('Pulse was off, so this switches it on and then opens the reader. One request goes to GitHub for the headlines.')
    await tape.change(engine => flip(engine, 'pulse', true))
  }
  glass!.send(said)
  void unfold()
})

// ------------------------------------------------- model, look and switches

const SAYS: Record<string, (value: string) => string> = {
  model: value => `${MODELS[value as Model].name} from your next turn. Each model keeps a cache of its own, so that turn writes all ${k(e.ctx)} tokens again: about ${usd(dollars({ read: 0, write: e.ctx, output: 1500 }, value as Model))} at this model's prices.`,
  effort: value => `Effort ${value} from your next turn. The row under the prompt shows it beside the model, and the same work writes ${{ low: 'about half the tokens', medium: 'fewer tokens', high: 'the usual tokens', xhigh: 'half as many tokens again', max: 'about twice the tokens' }[value as Effort]}.`,
  lines: value => ({ 2: `Two lines: the end of Claude Code's own hint line, and one row of g-line's under it.${columns < 90 ? ' In a terminal as narrow as this one that row takes another or two, so that no figure is cut.' : ''}`, 1: `One line: everything is at the end of Claude Code's own hint line, and nothing is added under it.${columns < 90 ? ` ${columns} columns have room for only the most urgent figure.` : ''}`, receipts: 'Receipts only: nothing under the prompt. The closing lines and the spinner stay.' })[value]!,
  receipt: value => ({ adaptive: 'Adaptive: a quiet turn gets a short receipt, and one that went wrong says what.', short: 'Short: what it cost, and the cache.', full: 'Full: every figure on every turn.', off: 'No receipts. The lines under the prompt stay.' })[value]!,
  theme: value => `Claude Code's ${value} theme. g-line has no colours of its own: it asks for "warning" or "success" and your theme decides.`,
  colours: value => `${value === '' ? 'Claude Code\'s usual colours' : value === '-daltonized' ? 'The colourblind-friendly theme' : 'Your terminal\'s own 16 colours'}. g-line has no colours of its own: it asks for "warning" or "success" and your theme decides.`,
  speed: value => (value === '0' ? 'The clock stands still until you do something.' : value === '1' ? 'Real time.' : `${value === '60' ? 'A minute' : 'Ten minutes'} every second. Watch the cache count down.`),
  width: value => `${value} columns. ${phone.matches && Number(value) >= 80 ? 'Turn the phone sideways to read it. ' : ''}${wider()}`,
}
/** What a narrower or wider terminal changes, in the layout that is on. */
const wider = () => ({ 2: 'What doesn\'t fit beside Claude Code\'s own hint moves to the row below, which becomes two or three when it must. A receipt that doesn\'t fit gets shorter. This paper always has the whole of it.',
  1: 'One line has only the room Claude Code\'s own hint leaves, so the figures you need least go first. A receipt that doesn\'t fit gets shorter.',
  receipts: 'Receipts only: one that doesn\'t fit gets shorter, and its price goes last.' })[standing(e).choice('lines')] ?? ''
const picked = (name: string) => $<HTMLInputElement>(`[name=${name}]:checked`).value
let speed = 1
for (const dial of $$('[data-dial]')) dial.addEventListener('change', event => {
  const { name, value } = event.target as HTMLInputElement
  touched = true
  if (name === 'model' || name === 'effort') void tape.run(`/${name} ${value}`)
  else if (name === 'lines' || name === 'receipt') void tape.run(`/g-line set ${name} ${value}`)
  else if (name === 'theme' || name === 'colours') root.dataset.theme = picked('theme') + picked('colours')
  else if (name === 'speed') speed = Number(value)
  else if (name === 'width') { if (phone.matches) { narrow = Number(value); measure() } else setColumns(Number(value)) }
  answer(SAYS[name]!(value))
})

/** The figures under the prompt at a width, by name. */
const figures = async (c: number) => new Map((await tape.footer(c)).flat().flatMap(part => (part.k ? [[part.k, part.t.trim()] as const] : [])))
/** Switches that show nothing in this session as it stands: what has to be so first. */
const UNSEEN: Record<string, () => string> = {
  footer_labels: () => (standing(e).choice('lines') === '1' ? '' : 'Two lines are on now. Pick "one line" under Look and it shows.'),
  short_hints: () => (standing(e).choice('lines') === '1' ? '' : 'Two lines are on now. Pick "one line" under Look and it shows.'),
  roster: () => 'This session is alone here. Three of them run together under "Which agent is waiting for me?"',
  roster_names: () => 'This session is alone here. Three of them run together under "Which agent is waiting for me?"',
}
for (const one of $$('[data-part]')) one.addEventListener('click', async () => {
  const part = PARTS.find(p => p.key === one.dataset.part)!
  const on = one.getAttribute('aria-checked') !== 'true'
  touched = true
  one.setAttribute('aria-checked', String(on))
  tape.rush = true
  const [before, stood] = [await figures(320), await figures(tape.columns)]
  await tape.change(engine => flip(engine, part.key, on))
  // A part that only shows where there is room for it: said, so that a switch never seems to do nothing.
  const [here, wide] = [await figures(tape.columns), await figures(320)]
  const added = on ? [...wide].flatMap(([name, text]) => (before.has(name) || here.has(name) ? [] : [text])).join(' · ') : ''
  const lead = on ? 'On' : 'Off'
  const room = added ? ` There's no room for it at ${tape.columns} columns, where the figures you need most come first. ${standing(e).choice('lines') === '1' ? 'Pick "two lines" under Look and it appears.' : phone.matches ? 'Pick more columns under Look and it appears.' : 'Drag the yellow handle wider and it appears.'}` : ''
  if (room) answer(`${part.label}, on.${room}`, added)
  else {
    const unseen = (on && UNSEEN[part.key]?.()) || ''
    const text = `${part.label}, ${lead.toLowerCase()}. ${on ? part.help.replace('Switch it on and go to lunch.', 'Now go away for an hour and watch it.') : part.help} ${unseen}`.trim()
    // A figure that came or went speaks for itself. Anything else is said where it can be seen.
    if (on && part.key === 'keep') { print(text); hint(text, '', true) }
    else if (unseen || [...stood].join() === [...here].join()) answer(text)
    else { hint(); print(text) }
  }
})

for (const tab of $$<HTMLButtonElement>('[data-tab]')) tab.addEventListener('click', () => {
  $('.panel').dataset.open = tab.dataset.tab
  for (const one of $$('[data-tab]')) one.setAttribute('aria-selected', String(one === tab))
  hint()
  // What the tab opens starts under the tabs, and is on screen as far as it fits.
  const opened = $$('.panel [data-group]').filter(one => one.dataset.group === tab.dataset.tab).map(one => one.getBoundingClientRect())
  const stop = pinned(), under = stop + tab.offsetHeight
  const top = Math.min(...opened.map(one => one.top)), bottom = Math.max(...opened.map(one => one.bottom))
  const most = tab.getBoundingClientRect().top - stop + 2
  let by = top < under ? top - under - 8 : Math.max(0, Math.min(bottom + 12 - innerHeight, most))
  // Not halfway: what is left of the paper between the terminal and the tabs would read as a blank strip.
  const paper = $('.slip').getBoundingClientRect()
  if (paper.top - by < stop - 8 && paper.bottom - by > stop) by = most
  // Nor half a button: scrolled just past them, with the paper whole.
  const row = $('.keys').getBoundingClientRect()
  if (row.top - by < stop - 8 && row.bottom - by > stop) by = Math.min(most, row.bottom - stop + 2)
  if (by) scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' })
})

// On a phone a long section opens with its question and its answer, and the rest is a press away.
function unroll(section: Element | null | undefined): void { section?.classList.add('open') }
for (const section of $$('.paper > [data-more]')) {
  const more = document.createElement('button')
  Object.assign(more, { type: 'button', className: 'unfold', textContent: section.dataset.more })
  $('h2 + p', section).after(more)
  more.addEventListener('click', () => unroll(section))
}
const named = (hash: string) => (/^#[\w-]+$/.test(hash) ? document.querySelector(hash)?.closest('.paper > section') : undefined)
document.addEventListener('click', event => {
  const section = named((event.target as Element).closest?.('a')?.getAttribute('href') ?? '')
  unroll(section)
  if (section) void arrive(section)
}, true)
/** The demo may still be printing, and a picture loading, above a section on its way into view: looked at again once the scroll is over. */
async function arrive(section: Element): Promise<void> {
  for (let i = 0, last = NaN; i < 40; i++) {
    await rest(120)
    const at = section.getBoundingClientRect().top
    if (Math.abs(at - last) < 1) { if (Math.abs(at) > 60 && innerHeight + scrollY < document.body.scrollHeight - 2) section.scrollIntoView(); return }
    last = at
  }
}
addEventListener('hashchange', () => unroll(named(location.hash)))
unroll(named(location.hash))

// The clock on the plate runs while nothing else does.
let ticking = false
setInterval(() => {
  const at = box.getBoundingClientRect()
  if (!speed || ticking || tape.running || document.hidden || at.bottom < 0 || at.top > innerHeight) return
  ticking = true
  void tape.idle(speed).finally(() => { ticking = false })
}, 1000)

// ------------------------------------------------------------ the width

const setColumns = (n: number) => { chosen = Math.max(44, Math.min(most, Math.round(n))); measure() }
edge.addEventListener('pointerdown', event => {
  edge.setPointerCapture(event.pointerId)
  edge.classList.add('held')
  const from = event.clientX
  const start = columns
  const move = (m: PointerEvent) => setColumns(start + (m.clientX - from) / 8)
  edge.addEventListener('pointermove', move)
  edge.addEventListener('lostpointercapture', () => { edge.removeEventListener('pointermove', move); edge.classList.remove('held') }, { once: true })
  touched = true
  print(wider())
})
edge.addEventListener('keydown', event => {
  const by = { ArrowLeft: -2, ArrowRight: 2, Home: -999, End: 999 }[event.key]
  if (by) { event.preventDefault(); setColumns(columns + by) }
})

// ---------------------------------------------------- what a figure means

const OLD = 'Claude Code hears how full your windows are with each response. This reading is from the last one, so g-line says how old it is.'
const AGAIN = / reset(,|$)/
const MEANS: Record<string, string | ((shown: string) => string)> = {
  context: 'How full the context window is, from the last response.',
  five_hour: shown => (AGAIN.test(shown.trim()) ? 'Your 5-hour window has started again since the last response. Your next turn brings its new figure.' : / old/.test(shown) ? OLD : 'How much of the 5-hour window you have used.'),
  seven_day: shown => (AGAIN.test(shown.trim()) ? 'Your week has started again since the last response. Your next turn brings its new figure.' : / old/.test(shown) ? OLD : `How much of the week you have used.${shown.includes('!') ? ' The ! means it runs out before it resets, at this rate.' : ''}`),
  age: OLD,
  model: shown => (shown.includes('→') ? 'Your effort, and what a guard rule lowered it to.' : 'The model and the effort of the last request.'),
  cache: 'Claude keeps your conversation in a prompt cache, so each turn re-reads it cheaply. This counts down to when it\'s gone, with the tokens your next turn would then pay to write again.',
  five_hour_next: shown => (AGAIN.test(shown.trim()) ? 'Your 5-hour window has started again since the last response. Your next turn brings its new figure.' : /full/.test(shown) ? 'When the 5-hour window fills at the rate so far, and when it comes back, on your clock.' : 'When the 5-hour window resets, on your clock.'),
  seven_day_next: shown => (/full/.test(shown) ? 'When the week fills at the rate so far, and when it comes back.' : 'When your week starts again, on your clock.'),
  compact: 'How many more turns like the last few before Claude Code compacts the conversation.',
  receipt: 'The receipt: what this turn cost, and anything unusual that made it cost that. "7x recent" compares it with your last few turns.',
  spinner: 'While a turn runs, the spinner counts its tools, the agents it started, its context and your 5-hour limit.',
  agents: 'Agents at work for this session, right now.',
  others: 'The other Claude Code sessions on this machine, and how many of them wait for you.',
  guard: 'A rule of yours is in force. This says which, and until when.',
  account: 'Which account this is, from a command of your own. Without one, g-line never shows an account.',
  git: 'The branch you are on. The * means there are changes you haven\'t committed.',
  today: 'What today\'s turns add up to at API prices, over every session on this machine.',
  notices: 'A warning from a tool of your own.',
}
function explain(name: string, text: string): void {
  const means = (name === 'receipt' && receiptMeans(text)) || MEANS[name]
  light([...key.children].find(one => (one as HTMLElement).dataset.fig!.split(' ').includes(name)))
  if (means) answer(typeof means === 'string' ? means : means(text), text.trim(), true)
}

// ------------------------------------------------------------ a picture

$('[data-snap]').addEventListener('click', async () => {
  touched = true
  const open = e.pane && await tape.pane(Math.min(72, columns))
  const c = open ? Math.min(72, columns) : columns
  const lines = open ? [[{ t: open.title, b: true }], [], ...open.lines] as Line[] : (await tape.screen(c, glass!.view.rows)).lines
  const [pad, size, row, foot] = [20, 16, 22, 44]
  const canvas = Object.assign(document.createElement('canvas'), { width: (c * 8 + pad * 2) * 2, height: (lines.length * row + pad * 2 + foot) * 2 })
  const pen = canvas.getContext('2d')!
  const style = getComputedStyle(box)
  const ink = (name: string) => style.getPropertyValue(`--t-${name}`).trim()
  pen.scale(2, 2)
  pen.fillStyle = ink('back')
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.textBaseline = 'middle'
  lines.forEach((line, y) => {
    let x = pad
    const mid = pad + y * row + row / 2
    if (line.some(part => part.k === 'you')) { pen.fillStyle = ink('you'); pen.fillRect(0, mid - row / 2, canvas.width, row) }
    for (const part of line) {
      pen.font = `${part.b ? 700 : 400} ${size}px Iosevka`
      pen.fillStyle = ink(part.c ?? 'text')
      // One character to a column, as a terminal sets them.
      for (const char of part.t) { if (char !== ' ') { const sign = pen.measureText(char).width > 10; pen.textAlign = sign ? 'center' : 'left'; pen.fillText(char, sign ? x + 4 : x, mid) } x += 8 * Math.max(1, width(char)) }
      pen.textAlign = 'left'
    }
  })
  pen.fillStyle = '#17523f'
  pen.fillRect(0, canvas.height / 2 - foot, canvas.width, foot)
  pen.fillStyle = '#fff'
  pen.font = '16px Departure'
  pen.fillText('g-line', pad, canvas.height / 2 - foot / 2)
  pen.font = '400 15px Iosevka'
  pen.textAlign = 'right'
  pen.fillText(`${c > 60 ? 'made-up session · ' : ''}gline.lifeofgurpreet.com`, canvas.width / 2 - pad, canvas.height / 2 - foot / 2)
  canvas.toBlob(async blob => {
    if (!blob) return
    const name = 'g-line.png'
    const file = new File([blob], name, { type: 'image/png' })
    if (phone.matches && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => undefined); return }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 4_000)
    answer('Saved as g-line.png, with the figures as they stand.')
  }, 'image/png')
})

// ------------------------------------------------------ the sliders' sums

const at: At = { now: Math.floor(Date.now() / 1000), zone: seconds => offsetOf(zone, seconds * 1000) / 60_000, time }
const till = $<HTMLFormElement>('[data-till]')
const weekly = $<HTMLFormElement>('[data-week]')
const val = (form: HTMLFormElement, name: string) => Number(form.querySelector<HTMLInputElement>(`[name=${name}]`)!.value)
const out = (name: string, text: string) => { $(`[data-out=${name}]`).textContent = text }

/** Sets lines as large as the longest of them allows. */
function lay(strip: HTMLElement, lines: Line[]): void {
  const inner = strip.clientWidth - (phone.matches ? 16 : 28)
  const longest = Math.max(...lines.map(line => line.reduce((n, span) => n + width(span.t), 0)))
  strip.style.setProperty('--ds', `${fits(inner, longest)}px`)
  strip.innerHTML = rowsHtml(lines)
}
function strip(name: string, make: (columns: number) => Line[]): void {
  const one = $(`[data-line="${name}"]`)
  const inner = one.clientWidth - (phone.matches ? 16 : 28)
  lay(one, make(Math.floor(inner / (fits(inner, STRIP) / 2))))
}
function sums(): void {
  const b = bill(val(till, 'minutes'), val(till, 'context') * 1000, at)
  out('minutes', String(val(till, 'minutes')))
  out('context', `${val(till, 'context')}k`)
  $('.bill').innerHTML = billRows(b)
  $('[data-line=bill]').innerHTML = rowsHtml(b.line)
}
function weeks(): void {
  const w = week(val(weekly, 'used'), at)
  out('used', `${w.used}%`)
  // The reader's own week, which doesn't always end on a Friday.
  $('#friday h2 span').textContent = `Will I run out before ${new Date(w.resets * 1000).toLocaleDateString('en-US', { weekday: 'long' })}?`
  const chart = $('[data-chart]')
  // A page that isn't laid out yet has no width; the next measure draws it.
  if (chart.clientWidth) chart.innerHTML = weekSvg(w, chart.clientWidth, at)
  strip('week', w.line)
}
till.addEventListener('input', sums)
weekly.addEventListener('input', weeks)

// The other receipts come off the roll one under the other, newest first.
const roll = $('.roll')
const cased = ({ line, told }: Awaited<ReturnType<typeof receipt>>) => `${rowsHtml([line])}<p>${words(told.say)}</p>`
for (const one of $$<HTMLButtonElement>('[data-case]')) one.addEventListener('click', async () => {
  one.disabled = true
  const slip = document.createElement('div')
  slip.className = 'strip'
  slip.innerHTML = cased(await receipt({ ...stage, hold: undefined, now: Date.now() }, one.dataset.case as Case))
  roll.prepend(slip)
  slip.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
  while (roll.children.length > 4) roll.lastElementChild!.remove()
  one.disabled = false
})

// ------------------------------------------- the small terminals further down

const minis: { glass: Glass; root: HTMLElement }[] = []
function fitMini({ glass, root }: { glass: Glass; root: HTMLElement }): void {
  const inner = root.clientWidth - (phone.matches ? 8 : 20)
  const size = phone.matches ? fits(inner, 54) : 16
  glass.size({ columns: Math.floor(inner / (size / 2)), rows: 12, size, height: phone.matches ? Math.round(size * 1.42) : 22 })
}
function small(root: HTMLElement, tape: Tape, o: ConstructorParameters<typeof Glass>[2]): Glass {
  const one = { root, glass: new Glass(root, tape, { ...o, grow: 24 }) }
  minis.push(one)
  return one.glass
}
/** Starts what is in a section shortly before it scrolls into view. */
const near = (what: Element, start: () => unknown) => {
  const watch = new IntersectionObserver(seen => { if (seen.some(one => one.isIntersecting)) { watch.disconnect(); void start() } }, { rootMargin: '900px 0px' })
  watch.observe(what)
}
const onScreen = (what: Element) => { const r = what.getBoundingClientRect(); return !document.hidden && r.bottom > 0 && r.top < innerHeight }
const press1 = (within: ParentNode, name: string, run: (one: HTMLElement) => unknown) => {
  const one = $(`[data-do="${name}"]`, within)
  one.addEventListener(one instanceof HTMLInputElement ? 'change' : 'click', () => run(one))
  wired.add(one)
  one.removeAttribute('aria-busy')
  if (early.delete(one)) void run(one)
}
/** The price on a session's last warm receipt. */
const usuals = new WeakMap<Tape, number>()
const dollarsOf = (one: Tape): number => {
  const spent = /cache cold/.test(one.told.line ?? '') ? undefined : /\$([\d.]+)/.exec(one.told.line ?? '')?.[1]
  if (spent) usuals.set(one, Number(spent))
  return usuals.get(one) ?? 0
}
const word = (within: Element, text: string) => { const at = $('.word', within); if (at.textContent !== text) at.textContent = text }

// The one the page came with was printed when it was built: again, on the reader's own clock.
near(roll, async () => {
  const first = $('.strip', roll)
  const made = await receipt({ ...stage, hold: undefined, now: Date.now() }, 'log')
  if (first.isConnected) first.innerHTML = cased(made)
})

near($('[data-mini=warm]'), async () => {
  const mini = $('[data-mini=warm]')
  let view: Glass | undefined
  const one: Tape = warm({ ...stage, changed: () => view?.paint() }, hostOf(() => one))
  await one.open()
  view = small($('.glass', mini), one, { above: 3 })
  fitMini(minis.at(-1)!)
  const c = one.engine
  const tell = (warms: number) => {
    // What an ordinary turn costs in this very session, and the same with the conversation written instead of read.
    const last = dollarsOf(one) || 0.18
    const again = usd(last + dollars({ read: 0, write: c.ctx, output: 0 }, c.model) - dollars({ read: c.ctx, write: 0, output: 0 }, c.model)), usual = usd(last)
    word(mini, c.warms > warms ? `Keep-warm re-read the ${k(c.ctx)} tokens for ${usd(dollars({ read: c.ctx, write: 0, output: 4 }))} and the hour starts again.`
      : c.compacted ? 'Keep-warm had used its re-reads, so it compacted the conversation while the cache was still warm. The next turn sends the summary.'
      : c.cold ? `Cold. The next turn writes the whole conversation again: ${again} instead of ${usual}.`
      : c.warmFor <= 300 ? 'Less than five minutes left, and a notification has gone out. A reply now still saves it.'
      : `Still warm. A reply now costs about ${usual}.`)
  }
  press1(mini, 'wait', async () => { const { warms } = c; for (let i = 0; i < 20; i++) { await one.wait(60); tell(warms); if (!still) await rest(28) } })
  press1(mini, 'reply', async () => { const cold = c.cold; await one.play('turn'); word(mini, cold ? 'That turn rebuilt the cache. Its receipt says what it cost.' : 'The cache was warm, so that was an ordinary turn. The hour starts again.') })
  press1(mini, 'keep', async box => { const on = (box as HTMLInputElement).checked; await one.change(engine => flip(engine, 'keep', on)); word(mini, on ? 'On. Now wait: before the hour is up, g-line has Claude Code read the conversation once more.' : 'Off. The cache runs out after an hour, as it does without g-line.') })
})

near($('[data-trio]'), async () => {
  const section = $('#waiting')
  const views: Glass[] = []
  const tapes = trio({ ...stage, changed: () => views.forEach(view => view.paint()) })
  await openTrio(tapes)
  $$('.glass', section).forEach((glass, i) => { views.push(small(glass, tapes[i]!, { above: 2 })); fitMini(minis.at(-1)!) })
  const names = ['tide', 'harbour', 'gauge']
  let turn = 0
  let busy = false
  const all = async (seconds: number) => { for (const one of tapes) await one.wait(seconds) }
  const asking = () => tapes.findIndex(one => one.asking)
  /** Lets time pass until the others have heard: a session at work looks every 15 seconds, an idle one about every minute. */
  const heard = async (i: number, waiting: boolean) => {
    for (let n = 0; n < 12; n++) {
      await all(8)
      const says = await Promise.all(tapes.map(async (one, at) => at === i || one.asking || (await one.footer(200)).some(row => row.some(part => part.t.includes('waiting'))) === waiting))
      if (says.every(Boolean)) return
    }
  }
  const ask = async () => {
    if (busy || asking() >= 0) return
    busy = true
    const i = [1, 0, 2][turn++ % 3]!
    void tapes[i]!.ask('bun run deploy').then(async () => { await heard(i, false); word(section, `${names[i]} went on, and the rows are quiet again.`) })
    word(section, `${names[i]} stopped to ask. The others find out on their next beat…`)
    await rest(still ? 0 : 900)
    await heard(i, true)
    word(section, `${names[i]} waits for you, and the row under the other two prompts says so by name. Allow it here, or in its own box.`)
    busy = false
  }
  press1(section, 'ask', ask)
  press1(section, 'allow', async () => { const i = asking(); if (i < 0) word(section, 'Nobody is asking. Make one ask first.'); else tapes[i]!.asking!.answer(true) })
  press1(section, 'who', async () => {
    // In a session that isn't the one asking, and where it can be seen.
    const i = asking() === 0 ? 1 : 0
    const { engine } = tapes[i]!
    await tapes[i]!.press(() => engine.pane ? (engine.pane = undefined) : engine.command('g-line'))
    if (!engine.pane) return word(section, 'Closed again.')
    await views[i]!.reveal('Sessions on this machine')
    const at = views[i]!.root.closest('.mini')!.getBoundingClientRect().top
    if (at < 0 || at > innerHeight * 0.5) scrollBy({ top: at - 12, behavior: still ? 'auto' : 'smooth' })
    const who = asking()
    word(section, `${who < 0 ? 'Nobody is waiting just now.' : `It is ${names[who]}.`} The pane in ${names[i]} lists all three: what each is doing and for how long, its context, its cache and its model.`)
  })
  setInterval(() => { if (!busy && onScreen($('[data-trio]'))) void all(1) }, 1000)
})

const rules = $<HTMLFormElement>('[data-guard]')
const ruled = () => {
  const get = (name: string) => rules.querySelector<HTMLInputElement | HTMLSelectElement>(`[name=${name}]`)!.value
  const left = (name: string) => Math.max(1, Math.min(99, Math.round(Number(get(name))) || 1))
  return { rules: [{ left: left('effortAt'), effort: get('effort') }, { left: left('agentsAt'), agents: get('agents') }, { left: left('stopAt'), stop: true, unless_reset_within: get('unless') }] }
}
function spell(): void {
  const guard = ruled()
  $('[data-guard-json]').textContent = written({ guard })
  $('[data-guard-reads]').innerHTML = parseGuard(guard).rules.map(one => `<li>${esc(ruleText(one))}</li>`).join('')
  out('five', `${val(rules, 'five')}%`)
}
rules.addEventListener('input', spell)
near(rules, async () => {
  const mini = $('[data-mini=guard]')
  let view: Glass | undefined
  const set = () => JSON.stringify([val(rules, 'five'), ruled()])
  const began = set()
  const one = guarded({ ...stage, changed: () => view?.paint() }, ruled())
  await one.open()
  view = small($('.glass', mini), one, { above: 7, prompt: true })
  fitMini(minis.at(-1)!)
  let wait = 0
  const follow = () => {
    clearTimeout(wait)
    const left = 100 - val(rules, 'five'), on = ruled().rules.filter(rule => left <= Number(rule.left)).length
    word(mini, on ? `At ${left}% left, ${['one rule is', 'two rules are', 'all three rules are'][on - 1]} in force. Send a prompt or an agent and see.` : `At ${left}% left, no rule is in force. Use up more of the window.`)
    wait = window.setTimeout(() => void one.change(async engine => {
      engine.five = val(rules, 'five')
      engine.hear()
      await engine.measure()
      await put(engine, { guard: ruled() })
    }), 160)
  }
  rules.addEventListener('input', follow)
  // Moved while this session was still starting.
  if (set() !== began) follow()
  press1(mini, 'send', async () => {
    await view!.send(one.engine.typed || 'Ship the harbour table.')
    const resets = one.engine.fiveResets / 1000, within = ({ '30m': 30, '1h': 60, '2h': 120 } as Record<string, number>)[String(ruled().rules[2]!.unless_reset_within)]!
    const held = (await one.footer(200)).some(row => row.some(part => /held/.test(part.t)))
    word(mini, held ? `Held. The window comes back at ${time(resets * 1000)}, and your rule lets prompts through in its last ${within < 60 ? `${within} minutes` : within === 60 ? 'hour' : `${within / 60} hours`}: from ${time((resets - within * 60) * 1000)}. Enter sends it anyway.` : 'It went through: no rule holds prompts at this much left. Use up more of the window and send another.')
  })
  press1(mini, 'agent', () => one.play('agents'))
  press1(mini, 'why', () => view!.send('/g-line guard why'))
})

near($('[data-mini=news]'), async () => {
  const mini = $('[data-mini=news]')
  let view: Glass | undefined
  const one = news({ ...stage, changed: () => view?.paint() }, host)
  await one.open()
  view = small($('.glass', mini), one, { above: 1, quiet: true })
  fitMini(minis.at(-1)!)
  const toggle = $<HTMLButtonElement>('[data-do=pulse]', mini)
  const on = () => standing(one.engine).on('pulse')
  const turn = async (to: boolean) => {
    const before = fetched
    if (to) word(mini, 'Asking GitHub for the file…')
    await one.change(engine => flip(engine, 'pulse', to))
    toggle.textContent = to ? 'Turn Pulse off' : 'Turn Pulse on'
    const feed = one.engine.kept<{ items?: unknown[] }>('pulse')
    word(mini, !to ? 'Off again. Nothing more is fetched.' : fetched > before ? `One request went out, for pulse.json on GitHub${feed?.items?.length ? `, and ${feed.items.length} headline${feed.items.length === 1 ? '' : 's'} came back` : ''}. The next one is 45 minutes away.` : 'GitHub didn\'t answer from here, so there is nothing to show. In a terminal g-line would try again later.')
  }
  press1(mini, 'pulse', () => turn(!on()))
  press1(mini, 'next', async () => { if (!on()) await turn(true); else await one.wait(60) })
  press1(mini, 'read', async () => { if (!on()) await turn(true); await one.run('/g-line news') })
})

const own = $<HTMLFormElement>('[data-notice]')
near(own, async () => {
  let view: Glass | undefined
  // A warning lands within a minute here, which is how often this one is told to look.
  const said = { text: '', level: 'warn', n: 0 }
  const one = notice({ ...stage, changed: () => view?.paint() }, said)
  await one.open()
  view = small($('[data-mini=notice] .glass'), one, { above: 3 })
  fitMini(minis.at(-1)!)
  own.addEventListener('submit', async () => {
    said.text = $<HTMLInputElement>('#own').value.trim() || 'Nightly backup is 2 days late'
    said.level = own.querySelector('select')!.value
    said.n += 1
    await one.wait(75)
  })
  wired.add(own)
  own.removeAttribute('aria-busy')
  if (early.delete(own)) own.requestSubmit()
})

// ------------------------------------------------------ the file, the audit

press1($('#yours'), 'defaults', async () => { await tape.run('/g-line reset'); await tape.change(engine => put(engine, {})) })
$('[data-copy-config]').addEventListener('click', event => copy(event.currentTarget as HTMLButtonElement, $('[data-config]'), 'Copy the file'))

function audited(): void {
  const log = e.kept<AuditLog>('audit')
  if (!log) return
  const strip = $('[data-audit]')
  const room = Math.floor((strip.clientWidth - (phone.matches ? 16 : 28)) / 8)
  strip.innerHTML = rowsHtml(auditRows(log, time).slice(1, -4).flatMap(row => wrap([{ t: row.text, ...(row.tone === 'heading' ? { b: true } : { c: 'dim' as const }) }], room)))
}
near($('[data-audit]'), () => { audited(); setInterval(() => { if (onScreen($('[data-audit]'))) audited() }, 3_000) })

// ----------------------------------------------------------- the dashboard

const dialog = $<HTMLDialogElement>('#sheet')
/** The page g-line wrote, in a room of its own. Its styles are set by script, because this page allows no others. */
function sheet(path: string): void {
  const html = e.machine.read(path) ?? ''
  const css = [...html.matchAll(/<style>([^]*?)<\/style>/g)].map(one => one[1]!).join('\n')
  const page = new DOMParser().parseFromString(html.replace(/<style>[^]*?<\/style>/g, '').replace(/ style="/g, ' data-css="'), 'text/html')
  const host = $('.host', dialog)
  const inside = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  const styles = new CSSStyleSheet()
  styles.replaceSync(css.replaceAll(':root', ':host').replace(/(^|[\s,}])body(?=[\s,{])/g, '$1.body'))
  const body = document.createElement('div')
  body.className = 'body'
  body.append(...page.body.childNodes)
  for (const one of body.querySelectorAll<HTMLElement>('[data-css]')) one.style.cssText = one.dataset.css!
  inside.adoptedStyleSheets = [styles]
  inside.replaceChildren(body)
  if (!dialog.open) dialog.showModal()
}
$('[data-close]').addEventListener('click', () => dialog.close())
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close() })
press1($('#history'), 'dashboard', () => tape.run('/g-line dashboard'))

// The pictures, one at a time and large enough to read, with the names of all of them beside it.
const gallery = $('.shots')
const figured = $$('figure', gallery)
const names = document.createElement('div')
names.className = 'names'
const pick = (n: number) => {
  figured.forEach((one, i) => one.classList.toggle('on', i === n))
  ;[...names.children].forEach((one, i) => one.setAttribute('aria-pressed', String(i === n)))
  const key = names.children[n] as HTMLElement
  if (phone.matches) names.scrollTo({ left: key.offsetLeft - 48, behavior: still ? 'auto' : 'smooth' })
}
names.append(...figured.map((one, i) => {
  const key = Object.assign(document.createElement('button'), { type: 'button', textContent: $('figcaption b', one).textContent })
  key.addEventListener('click', () => pick(i))
  return key
}))
gallery.prepend(names)
gallery.classList.add('picker')
// The recording is as wide as a desktop's terminal: a phone starts on the first picture it can read.
pick(phone.matches ? 1 : 0)
/** As tall as its tallest picture from the start, so that what stands below never moves. */
function steady(): void {
  if (phone.matches) return
  const room = figured.find(one => one.classList.contains('on'))!.clientWidth
  const most = Math.max(...$$<HTMLImageElement>('img', gallery).map(img => {
    const [w, h] = [Number(img.getAttribute('width')), Number(img.getAttribute('height'))]
    return Math.min(h, (h / w) * Math.min(room, w), 660, innerHeight - 190)
  }))
  gallery.style.setProperty('--tall', `${Math.ceil(most) + 84}px`)
}
steady()
addEventListener('resize', steady)

// A picture, large enough to read: on a phone it scrolls sideways.
const photo = $<HTMLDialogElement>('#shot')
const photos = $$<HTMLAnchorElement>('.shots a')
let shot = 0
const dragging = () => { $('.drag', photo).textContent = photo.classList.contains('fit') ? 'Tap it to see it larger.' : 'Drag to see the rest, tap to see it whole.' }
function showShot(n: number): void {
  shot = (n + photos.length) % photos.length
  const from = $<HTMLImageElement>('img', photos[shot]!)
  const img = $<HTMLImageElement>('img', photo)
  img.src = from.currentSrc || photos[shot]!.href
  // A phone's own capture already fits: it opens whole, and a tap brings it closer.
  const thin = img.src !== photos[shot]!.href
  photo.classList.toggle('thin', thin)
  photo.classList.toggle('fit', thin)
  dragging()
  img.alt = from.alt
  $('[data-shot-name]').textContent = `${shot + 1}/${photos.length} ${photos[shot]!.parentElement!.querySelector('figcaption b')!.textContent}`
  if (!photo.open) photo.showModal()
  pick(shot)
  img.parentElement!.scrollTo(0, 0)
}
photos.forEach((one, i) => one.addEventListener('click', event => { if (event.metaKey || event.ctrlKey || event.shiftKey) return; event.preventDefault(); showShot(i) }))
for (const one of $$('[data-shot]')) one.addEventListener('click', () => { const by = Number(one.dataset.shot); if (by) showShot(shot + by); else photo.close() })
photo.addEventListener('keydown', event => { const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key]; if (by) { event.preventDefault(); showShot(shot + by) } })
photo.addEventListener('click', event => { if (event.target === photo) photo.close(); else if (event.target instanceof HTMLImageElement) { photo.classList.toggle('fit'); dragging() } })

// ------------------------------------------------------------------- copy

async function copy(button: HTMLButtonElement, code: HTMLElement, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code.textContent!)
    button.textContent = 'Copied'
  } catch {
    getSelection()!.selectAllChildren(code)
    button.textContent = 'Selected'
  }
  setTimeout(() => { button.textContent = label }, 2200)
}
const send = $<HTMLButtonElement>('[data-send]')
send.hidden = !phone.matches || !navigator.share
send.addEventListener('click', () => { void navigator.share({ title: 'g-line for Claude Code', text: $('.cmd.ink code').textContent!, url: location.origin + '/' }).catch(() => undefined) })
for (const button of $$<HTMLButtonElement>('[data-copy]')) button.addEventListener('click', () => copy(button, $('code', button.parentElement!), 'Copy'))

// ------------------------------------------------------------------ set up

function all(): void {
  measure()
  sums()
  weeks()
  for (const name of Object.keys(DRAWS)) if ($(`[data-line="${name}"]`)) strip(name, c => DRAWS[name]!(c, at))
  for (const mini of minis) fitMini(mini)
}
// On a phone the table is a long list, so it starts folded.
if (phone.matches) $('.rows').removeAttribute('open')
sums()
weeks()
for (const name of Object.keys(DRAWS)) if ($(`[data-line="${name}"]`)) strip(name, c => DRAWS[name]!(c, at))
void tape.open().then(() => {
  told = tape.told
  up = true
  root.classList.add('ready')
  measure()
  follow()
  let was = innerWidth
  addEventListener('resize', () => { if (innerWidth !== was || !phone.matches) { was = innerWidth; all() } })
  // The turn that pays for an hour away runs by itself as the terminal comes into view, and stays there.
  const arrive = () => { if (!touched) void tape.comeback().then(suggest) }
  if (still) arrive()
  else new IntersectionObserver((seen, watch) => {
    if (!seen.some(one => one.isIntersecting)) return
    watch.disconnect()
    setTimeout(arrive, 900)
  }, { threshold: 0.4 }).observe(box)
})

// ------------------------------------------------ the page's own receipts

const clockless = (ms: number) => { const t = Math.round(ms / 1000); return t < 60 ? `${t}s` : `${Math.floor(t / 60)}m ${t % 60}s` }
const spent = new Map<Element, number>()
let reading: Element | undefined
let since = performance.now()
const stop = () => { if (reading) spent.set(reading, (spent.get(reading) ?? 0) + performance.now() - since); since = performance.now() }
const sections = $$('.paper > section')
for (const section of sections) section.insertAdjacentHTML('beforeend', '<p class="left"></p>')
const reader = new IntersectionObserver(seen => {
  for (const { target, isIntersecting } of seen) {
    if (isIntersecting) { stop(); reading = target; continue }
    if (target !== reading) continue
    stop()
    reading = undefined
    const ms = spent.get(target) ?? 0
    if (ms < 2500 || target.getBoundingClientRect().top > 0) continue
    $('.left', target).textContent = `✻ Read for ${clockless(ms)} · done ${time(Date.now())}`
  }
}, { rootMargin: '-45% 0px -45% 0px' })
for (const section of sections) reader.observe(section)

// What this visit weighed, as the browser counted it.
new IntersectionObserver((seen, watch) => {
  if (!seen.some(one => one.isIntersecting)) return
  watch.disconnect()
  const total = $('#total')
  const tally = () => {
    const files = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[]
    const kb = Math.round(files.reduce((n, f) => n + (f.encodedBodySize || 0), 0) / 1024)
    const others = files.filter(f => new URL(f.name).origin !== location.origin).length
    total.textContent = `✻ Read for ${clockless(performance.now())} · ${kb} kB in ${files.length} files, ${others ? `${others} from GitHub, for Pulse` : 'all from this site'} · ${document.cookie ? 'cookies' : 'no cookies'}`
  }
  total.hidden = false
  tally()
  setInterval(tally, 1000)
}).observe($('footer'))
