import { width } from '../../hooks/core'
import { Session } from './session'
import type { Beat, Zone } from './session'
import { DRAWS, bill, billRows, week, weekSvg } from './draws'
import type { At } from './draws'
import { rowsHtml } from './term'

const $ = <T extends Element = HTMLElement>(q: string, root: ParentNode = document) => root.querySelector<T>(q)!
const $$ = <T extends Element = HTMLElement>(q: string, root: ParentNode = document) => [...root.querySelectorAll<T>(q)]
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
const phone = matchMedia('(max-width: 760px)')

document.documentElement.classList.add('js')

// ------------------------------------------------------------- the session

const zone: Zone = at => -new Date(at * 1000).getTimezoneOffset()
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const s = new Session(Math.floor(Date.now() / 1000), zone)
for (const beat of s.turn()) { s.pass(beat.secs ?? 0); beat.run?.() }

const glass = $('.glass')
const screen = $('.screen.wide')
const edge = $('.edge')
const ruler = $('.ruler')
const said = $('#said')
const clock = $('#clock')
let columns = 0
let rows = 19
let most = 132
let chosen = 0

/** On a phone: a cold receipt needs about 75 columns to say what it rebuilt and what that cost. A strip needs 63 for line 1 to end on a whole figure. */
const FIT = 80
const STRIP = 63
const fits = (room: number, wide: number, most = 16) => Math.min(most, Math.floor((room / wide) * 200) / 100)

function measure(): void {
  const room = $('.machine').clientWidth - (phone.matches ? 8 : 52)
  const size = phone.matches ? fits(room, FIT) : 16
  const cell = size / 2
  most = Math.min(132, Math.floor(room / cell))
  columns = phone.matches ? most : Math.min(chosen || 120, most)
  const height = phone.matches ? Math.round(size * 1.42) : 22
  // Few enough that a phone's first screen holds buttons, and a laptop's the first words of the caption.
  rows = phone.matches ? 13 : Math.max(15, Math.min(20, Math.floor((innerHeight - 560) / 22)))
  glass.style.setProperty('--fs', `${size}px`)
  glass.style.setProperty('--lh', `${height}px`)
  $('.machine').style.setProperty('--cell', `${cell}px`)
  screen.style.width = phone.matches ? '' : `${columns * cell + 20}px`
  edge.setAttribute('aria-valuemax', String(most))
  edge.setAttribute('aria-valuenow', String(columns))
  const marks = [44, 60, 80, 100, 120].filter(n => n <= most && Math.abs(n - columns) > 5)
  ruler.replaceChildren(...[...marks, columns].map((n, i) => {
    const mark = document.createElement('b')
    mark.textContent = i === marks.length ? `< ${n} >` : String(n)
    mark.style.left = `${n * cell + 10}px`
    if (i === marks.length) mark.className = 'at'
    return mark
  }))
}

let drawn: string[] = []
let told = s.told
let toasted = ''
function paint(): void {
  const { lines, toast } = s.screen(columns, rows, time)
  while (screen.children.length < lines.length) screen.append(document.createElement('div'))
  while (screen.children.length > lines.length) screen.lastElementChild!.remove()
  lines.forEach((line, i) => {
    const you = line.some(span => span.k === 'you')
    const html = rowsHtml([line]).replace(/^<div[^>]*>|<\/div>$/g, '')
    if (drawn[i] === (you ? '>' : '') + html) return
    drawn[i] = (you ? '>' : '') + html
    const row = screen.children[i]!
    row.className = you ? 'you' : ''
    row.innerHTML = html
  })
  drawn.length = lines.length
  const next = toast ? rowsHtml(toast) : ''
  if (next !== toasted) {
    toasted = next
    $('.toast', glass)?.remove()
    if (next) glass.insertAdjacentHTML('beforeend', `<div class="toast">${next}</div>`)
  }
  clock.textContent = time(s.now * 1000)
  if (s.told.say && s.told !== told) { told = s.told; print(told.say, told.line) }
}

/** The paper under the screen: a receipt, whole, and what it means. */
function print(text: string, line = ''): void {
  const paper = said.parentElement!
  $('.line', paper).textContent = line
  said.textContent = text
  paper.classList.remove('feed')
  void paper.offsetWidth
  paper.classList.add('feed')
}

// ------------------------------------------------------------- the buttons

type Act = 'turn' | 'lunch' | 'fails' | 'reads'
const keys = $$<HTMLButtonElement>('[data-act]')
let script: Generator<Beat> | undefined
let act: Act | undefined
let timer = 0
let upNext: Act = 'lunch'

function suggest(): void {
  for (const key of keys) {
    const mine = key.dataset.act as Act
    const reply = mine === 'turn' && s.told.sum === 'reply'
    key.classList.toggle('next', script ? reply : mine === upNext)
    key.classList.toggle('busy', Boolean(script) && mine === act)
    if (mine !== 'turn') continue
    // Only when it changes: Safari drops a click whose label was replaced while the button was down.
    const label = $('span', key)
    const words = reply ? 'Reply in time' : 'Run a turn'
    if (label.textContent !== words) label.textContent = words
  }
}

function one(): boolean {
  const { value, done } = script!.next()
  if (done) return false
  s.pass(value.secs ?? 0)
  value.run?.()
  return true
}

function done(): void {
  const cold = act === 'turn' && s.told.line?.startsWith('cache cold')
  upNext = act === 'lunch' ? 'turn' : act === 'turn' ? (cold ? 'fails' : 'lunch') : act === 'fails' ? 'reads' : s.ctx > 385_000 ? 'turn' : 'reads'
  script = undefined
  act = undefined
  paint()
  suggest()
}

function step(): void {
  const { value, done: over } = script!.next()
  if (over) return done()
  timer = setTimeout(() => {
    s.pass(value.secs ?? 0)
    value.run?.()
    paint()
    suggest()
    step()
  }, value.wait) as unknown as number
}

function play(name: Act): void {
  clearTimeout(timer)
  // A reply interrupts lunch. Anything else running is finished first, so no press is ever ignored.
  if (script && !(act === 'lunch' && name === 'turn')) while (one());
  script = s[name]()
  act = name
  if (still) { while (one()); return done() }
  suggest()
  step()
}

/** Brings the screen, its buttons and the caption that explains them into view together. */
function frame(): void {
  const below = $('.slip').getBoundingClientRect().bottom - innerHeight
  const above = $('.machine').getBoundingClientRect().top
  if (below > 0 && above > 0) scrollBy({ top: Math.min(below, above), behavior: still ? 'auto' : 'smooth' })
}

let touched = false
const press = (key: HTMLButtonElement) => { touched = true; play(key.dataset.act as Act); frame() }
for (const key of keys) key.addEventListener('click', () => press(key))
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest('input, [role=slider]')) return
  const key = keys[Number(e.key) - 1]
  if (key) press(key)
})

// ------------------------------------------------------------ the width

const setColumns = (n: number) => { chosen = Math.max(44, Math.min(most, Math.round(n))); s.seen(); measure(); paint() }
edge.addEventListener('pointerdown', e => {
  edge.setPointerCapture(e.pointerId)
  edge.classList.add('held')
  const from = e.clientX
  const start = columns
  const move = (m: PointerEvent) => setColumns(start + (m.clientX - from) / 8)
  edge.addEventListener('pointermove', move)
  edge.addEventListener('lostpointercapture', () => { edge.removeEventListener('pointermove', move); edge.classList.remove('held') }, { once: true })
  touched = true
  print('What line 1 can\'t hold moves to line 2, which takes more rows when it must. A receipt that doesn\'t fit loses its last figures. Here it\'s always printed whole.')
})
edge.addEventListener('keydown', e => {
  const by = { ArrowLeft: -2, ArrowRight: 2, Home: -999, End: 999 }[e.key]
  if (by) { e.preventDefault(); setColumns(columns + by) }
})

// ---------------------------------------------------- what a figure means

const OLD = 'Claude Code hears how full your windows are with each response. This reading is from the last one, so g-line says how old it is.'
const MEANS: Record<string, string | ((shown: string) => string)> = {
  context: 'How full the context window is, from the last response.',
  five_hour: shown => (/ old/.test(shown) ? OLD : 'How much of the 5-hour window you have used.'),
  seven_day: shown => (/ old/.test(shown) ? OLD : `How much of the week you have used.${shown.includes('!') ? ' The ! means it runs out before it resets, at this rate.' : ''}`),
  model: 'The model and the effort of the last request.',
  cache: 'How long the prompt cache stays warm, and the tokens a cold one would cost you to write again.',
  five_hour_next: 'When the 5-hour window resets, on your clock.',
  seven_day_next: shown => (/full/.test(shown) ? 'When the week fills at the rate so far, and when it comes back.' : 'When your week starts again, on your clock.'),
  compact: 'How many more turns like the last few before Claude Code compacts the conversation.',
  receipt: 'The receipt: what this turn cost, and anything unusual that made it cost that. "7x recent" compares it with your last few turns.',
  spinner: 'While a turn runs, the spinner counts its tools, its context and your 5h window.',
}
screen.addEventListener('click', e => {
  const figure = (e.target as Element).closest<HTMLElement>('[data-k]')
  const means = MEANS[figure?.dataset.k ?? '']
  if (!means) return
  touched = true
  print(typeof means === 'string' ? means : means(figure!.textContent ?? ''))
})

// ----------------------------------------------------------- the sections

const at: At = { now: Math.floor(Date.now() / 1000), zone, time }
const till = $<HTMLFormElement>('[data-till]')
const weekly = $<HTMLFormElement>('[data-week]')
const val = (form: HTMLFormElement, name: string) => Number(form.querySelector<HTMLInputElement>(`[name=${name}]`)!.value)
const out = (name: string, text: string) => { $(`[data-out=${name}]`).textContent = text }

function strip(name: string, make: (columns: number) => Parameters<typeof rowsHtml>[0]): void {
  const box = $(`[data-line="${name}"]`)
  const inner = box.clientWidth - (phone.matches ? 16 : 28)
  let lines = make(Math.floor(inner / (fits(inner, STRIP) / 2)))
  // Set as large as the longest line allows.
  const longest = Math.max(...lines.map(line => line.reduce((n, span) => n + width(span.t), 0)))
  box.style.setProperty('--ds', `${fits(inner, longest)}px`)
  box.innerHTML = rowsHtml(lines)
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
  const chart = $('[data-chart]')
  chart.innerHTML = weekSvg(w, chart.clientWidth, at)
  strip('week', w.line)
}
till.addEventListener('input', sums)
weekly.addEventListener('input', weeks)
for (const form of [till, weekly]) form.addEventListener('submit', e => e.preventDefault())

function all(): void {
  measure()
  paint()
  sums()
  weeks()
  for (const name of Object.keys(DRAWS)) strip(name, c => DRAWS[name]!(c, at))
}
all()
suggest()
let wide = innerWidth
addEventListener('resize', () => { if (innerWidth !== wide || !phone.matches) { wide = innerWidth; all() } })

// On a phone the table is a long list, so it starts folded.
if (phone.matches) $('.rows').removeAttribute('open')

// ------------------------------------------------------------------- copy

for (const button of $$<HTMLButtonElement>('[data-copy]')) button.addEventListener('click', async () => {
  const code = $('code', button.parentElement!)
  try {
    await navigator.clipboard.writeText(code.textContent!)
    button.textContent = 'Copied'
  } catch {
    getSelection()!.selectAllChildren(code)
    button.textContent = 'Selected'
  }
  setTimeout(() => { button.textContent = 'Copy' }, 2200)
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
  if (!seen.some(e => e.isIntersecting)) return
  watch.disconnect()
  const total = $('#total')
  const tally = () => {
    const files = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')] as PerformanceResourceTiming[]
    const kb = Math.round(files.reduce((n, f) => n + (f.encodedBodySize || 0), 0) / 1024)
    const others = files.filter(f => new URL(f.name).origin !== location.origin).length
    total.textContent = `✻ Read for ${clockless(performance.now())} · ${kb} kB in ${files.length} files, ${others ? `${others} from other sites` : 'all from this site'} · ${document.cookie ? 'cookies' : 'no cookies'}`
  }
  total.hidden = false
  tally()
  setInterval(tally, 1000)
}).observe($('footer'))

// ------------------------------------------------------------ first turn

// The terminal plays one turn by itself, once it can be seen, unless the reader got there first.
if (!still) new IntersectionObserver((seen, watch) => {
  if (!seen.some(e => e.isIntersecting)) return
  watch.disconnect()
  setTimeout(() => { if (!touched && !script) play('turn') }, 900)
}, { threshold: 0.4 }).observe(glass)
