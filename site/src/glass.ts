// One terminal on the page: draws a Tape, sends it what is typed and pressed.
import type { Tape } from './tape'
import { clip, wide } from './screen'
import type { Line } from './screen'
import { rowHtml } from './term'

export type View = { columns: number; rows: number; size: number; height: number }

/** Claude Code's toast: a box at the top right, named for the plugin that raised it. Three rows at most. */
export function toastBox(text: string, columns: number): Line[] {
  const inner = Math.min(40, columns - 6)
  const words = text.split(' ')
  const all: string[] = []
  for (const word of words) {
    const last = all.at(-1)
    if (last !== undefined && last.length + word.length < inner) all[all.length - 1] = `${last} ${word}`
    else all.push(word)
  }
  const rows = all.length > 3 ? [all[0]!, all[1]!, `${all[2]!.slice(0, inner - 1)}…`] : all
  const side = { t: '│', c: 'rule' as const }
  const row = (line: Line): Line => [{ t: '│ ', c: 'rule' }, ...clip(line, inner), { t: ' '.repeat(Math.max(1, inner - wide(clip(line, inner)) + 1)) }, side]
  return [[{ t: `╭${'─'.repeat(inner + 2)}╮`, c: 'rule' }], row([{ t: 'g-line', c: 'dim' }]), ...rows.map(one => row([{ t: one }])), [{ t: `╰${'─'.repeat(inner + 2)}╯`, c: 'rule' }]]
}

const el = (name: string, root: HTMLElement) => {
  const made = document.createElement('div')
  made.className = name
  root.append(made)
  return made
}

export class Glass {
  readonly screen: HTMLElement
  private input?: HTMLInputElement
  private paneBox?: HTMLElement
  private toastBox?: HTMLElement
  private drawn: string[] = []
  private paneDrawn = ''
  private toasted = ''
  private presses: (() => unknown)[] = []
  private busy = false
  private again = false
  private promptRow = 0
  private toastTimer = 0
  /** The open pane has the keyboard, as in Claude Code, until the prompt is pressed. */
  private paneKeys = true
  view: View = { columns: 0, rows: 0, size: 16, height: 22 }

  constructor(readonly root: HTMLElement, readonly tape: Tape, readonly o: {
    /** Takes typing. */
    prompt?: boolean
    /** A figure was pressed. */
    figure?: (name: string, text: string) => void
    touched?: () => void
    /** What was entered has been answered. */
    answered?: () => void
    /** So many rows over the prompt, and a screen only as tall as that needs. */
    above?: number
    /** Rows to grow to while a pane is open over the session. */
    grow?: number
    /** The page says the same itself: no toasts. */
    quiet?: boolean
    /** Called with each screen drawn. */
    drawn?: (lines: Line[]) => void
  } = {}) {
    this.screen = root.querySelector<HTMLElement>('.screen') ?? el('screen', root)
    this.screen.setAttribute('aria-hidden', 'true')
    root.addEventListener('click', e => {
      const hit = (e.target as Element).closest<HTMLElement>('[data-p], [data-k]')
      this.paneKeys = Boolean((e.target as Element).closest('.pane'))
      if (hit?.dataset.p) { o.touched?.(); void this.press(this.presses[Number(hit.dataset.p)]) ; return }
      if (hit?.dataset.k) { o.touched?.(); o.figure?.(hit.dataset.k, hit.textContent ?? ''); return }
      if (o.prompt && !getSelection()?.toString() && !(e.target as Element).closest('.pane')) this.input?.focus({ preventScroll: true })
    })
    if (o.prompt) this.type()
  }

  private async press(what?: () => unknown): Promise<void> {
    if (!what) return
    await this.tape.press(what)
    this.paint()
  }

  private type(): void {
    const input = document.createElement('input')
    Object.assign(input, { className: 'typing', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'send', maxLength: 300 })
    input.setAttribute('aria-label', 'The prompt of the made-up Claude Code. Type / for its commands')
    input.setAttribute('autocorrect', 'off')
    this.root.append(input)
    this.input = input
    input.addEventListener('input', () => { this.o.touched?.(); this.tape.engine.typed = input.value; this.paint() })
    input.addEventListener('keydown', e => {
      const { tape } = this
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.send(input.value || tape.engine.typed) }
      else if (e.key === 'Tab' && (tape.menu()[0] || tape.engine.offered) && input.value !== '') { const first = tape.menu()[0]?.[0]; if (first) { e.preventDefault(); this.fill(first) } }
      else if (e.key === 'Escape') { if (tape.engine.pane) { tape.engine.pane = undefined; this.paint() } else if (input.value) this.fill(''); else input.blur() }
      else if (this.paneKeys && !input.value && tape.engine.pane && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // A pane that has the keyboard answers its own keys, as it does in Claude Code.
        const key = [...(this.paneBox?.querySelectorAll<HTMLElement>('button') ?? [])].find(one => one.textContent === e.key)
        if (key) { e.preventDefault(); key.click() }
      }
    })
    input.addEventListener('focus', () => { this.root.classList.add('typed'); this.paint() })
    input.addEventListener('blur', () => { this.root.classList.remove('typed') })
  }

  /** The prompt, for someone who starts to write. */
  focus(): void { this.input?.focus({ preventScroll: true }) }

  fill(text: string): void { if (this.input) this.input.value = text; this.tape.engine.typed = text; this.input?.focus({ preventScroll: true }); this.paint() }

  send(text: string): Promise<void> {
    if (this.input) this.input.value = ''
    // What is asked is answered in the session, which a pane may be lying over.
    if (!text.startsWith('/') && text.trim() && !this.beside) this.tape.engine.pane = undefined
    this.o.touched?.()
    const answered = this.tape.enter(text).then(() => { if (this.input) this.input.value = this.tape.engine.typed; this.paint(); this.o.answered?.() })
    this.paint()
    return answered
  }

  size(view: View): void {
    this.view = view
    this.root.style.setProperty('--fs', `${view.size}px`)
    this.root.style.setProperty('--lh', `${view.height}px`)
    this.root.style.setProperty('--cols', String(view.columns))
    this.root.style.setProperty('--cell', `${view.size / 2}px`)
    this.drawn = []
    this.paneDrawn = ''
    this.screen.replaceChildren()
    this.paint()
  }

  /** Room for the pane beside the session, or over it in a narrow terminal. */
  get beside(): boolean { return this.view.columns >= 104 }

  paint(): void {
    if (this.busy) { this.again = true; return }
    this.busy = true
    void this.draw().catch(error => console.error(error)).finally(() => { this.busy = false; if (this.again) { this.again = false; this.paint() } })
  }

  async draw(): Promise<void> {
    const { tape, view } = this
    if (!view.columns) return
    const open = tape.engine.pane
    const side = open && this.beside ? Math.min(68, Math.floor(view.columns * 0.52)) : 0
    const columns = view.columns - (side ? side + 2 : 0)
    tape.columns = columns
    const presses: (() => unknown)[] = []
    const keep = (press: () => unknown) => presses.push(press) - 1
    const tall = open && !side && this.o.grow ? Math.max(view.rows, this.o.grow) : view.rows
    const { lines } = await tape.screen(columns, tall, { ...(this.o.above !== undefined && !(open && this.o.grow) ? { above: this.o.above } : {}), pick: text => (/^\/(g-line( |$)|compact|clear|model|effort)/.test(text) ? this.send(text) : this.fill(text)) })
    const pane = open ? await tape.pane(side || view.columns - 2) : undefined
    const { screen } = this
    while (screen.children.length < lines.length) screen.append(document.createElement('div'))
    while (screen.children.length > lines.length) screen.lastElementChild!.remove()
    lines.forEach((line, i) => {
      if (line.some(part => part.k === 'caret')) this.promptRow = i
      const html = rowHtml(line, keep)
      if (this.drawn[i] === html) return
      this.drawn[i] = html
      screen.children[i]!.outerHTML = html
    })
    this.drawn.length = lines.length
    screen.style.width = side ? `${(columns * view.size) / 2 + 20}px` : ''
    if (this.input) {
      this.input.style.top = `${screen.offsetTop + this.promptRow * view.height + 8}px`
      this.input.disabled = Boolean(tape.asking)
      if (!tape.running && document.activeElement !== this.input && this.input.value !== tape.engine.typed) this.input.value = tape.engine.typed
    }
    this.root.classList.toggle('split', Boolean(side))
    if (pane) {
      if (!this.paneBox) { this.paneBox = el('pane', this.root); this.paneKeys = true }
      const html = `<div class="bar"><b>${pane.title}</b><button type="button" class="x" data-p="${keep(() => { tape.engine.pane = undefined })}" aria-label="Close the pane">×</button></div><div class="body" tabindex="-1">${pane.lines.map(line => rowHtml(line, keep, true)).join('')}</div>`
      if (html !== this.paneDrawn) {
        const from = this.paneBox.querySelector('.body')?.scrollTop ?? 0
        const same = this.paneBox.dataset.title === pane.title
        this.paneBox.innerHTML = html
        this.paneBox.dataset.title = pane.title
        this.paneDrawn = html
        if (same) this.paneBox.querySelector('.body')!.scrollTop = from
        this.paneBox.querySelector('.body')!.addEventListener('scroll', this.more, { passive: true })
      }
      const from = lines.length - lines.findIndex((line, i) => i > 0 && /^─+$/.test(line[0]?.t ?? ''))
      this.paneBox.style.setProperty('--under', side ? '0px' : `${from * view.height + 8}px`)
    } else if (this.paneBox) { this.paneBox.remove(); this.paneBox = undefined; this.paneDrawn = '' }
    this.presses = presses
    this.pop(this.o.quiet ? undefined : tape.toast)
    this.more()
    this.o.drawn?.(lines)
  }

  /** Says so while a pane has more under its last row. */
  private more = (): void => {
    const body = this.paneBox?.querySelector<HTMLElement>('.body')
    this.paneBox?.classList.toggle('more', !!body && body.scrollHeight - body.clientHeight - body.scrollTop > 12)
  }

  /** Scrolls the open pane to the row that says this. */
  async reveal(text: string): Promise<void> {
    await this.draw()
    const body = this.paneBox?.querySelector<HTMLElement>('.body')
    const row = [...(body?.children ?? [])].find(one => one.textContent?.includes(text)) as HTMLElement | undefined
    if (body && row) body.scrollTop = row.offsetTop - body.offsetTop - 4
  }

  private pop(text?: string): void {
    const next = text ?? ''
    if (next === this.toasted) return
    this.toasted = next
    this.toastBox?.remove()
    this.toastBox = undefined
    clearTimeout(this.toastTimer)
    if (!next) return
    this.toastBox = el('toast', this.root)
    this.toastBox.innerHTML = toastBox(next, this.view.columns).map(line => rowHtml(line)).join('')
    this.toastTimer = window.setTimeout(() => { if (this.tape.toast === text) { this.tape.toast = undefined; this.pop() } }, 3500 + next.length * 45)
  }
}
