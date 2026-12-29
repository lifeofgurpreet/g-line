// Builds the page into dist/. Everything drawn in it comes from ../hooks, at this commit.
import { mkdir, readdir, rm } from 'node:fs/promises'
import subset from 'subset-font'
import { CHECKED, compareHtml, picksHtml } from './src/compare'
import { DRAWS, GUARD, bill, billRows, guardReads, week, weekSvg } from './src/draws'
import type { At } from './src/draws'
import { sampleDashboard } from './src/sample'
import { Session } from './src/session'
import { esc, rowsHtml } from './src/term'

const here = (path: string) => new URL(path, import.meta.url).pathname
const read = (path: string) => Bun.file(here(path)).text()
const ORIGIN = 'https://gline.lifeofgurpreet.com'
const COMMAND = '/plugin install g-line --marketplace lifeofgurpreet/g-line'
const { version } = await Bun.file(here('../.claude-plugin/plugin.json')).json()
const commit = process.env.COMMIT ?? (await Bun.$`git rev-parse HEAD`.cwd(here('.')).text()).trim()

await mkdir(here('dist/a'), { recursive: true })
// Emptied, not removed: `wrangler dev` watches the directory itself.
for (const name of await readdir(here('dist'))) if (name !== 'a') await rm(here(`dist/${name}`), { recursive: true })
for (const name of await readdir(here('dist/a'))) await rm(here(`dist/a/${name}`))
const put = async (name: string, type: string, data: string | Uint8Array) => {
  const path = `/a/${name}.${Bun.hash(data).toString(36).slice(0, 8)}.${type}`
  await Bun.write(here(`dist${path}`), data)
  return path
}

// ---- fonts, cut down to the characters the page and the terminal can draw
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')
const SIGNS = '✻✶✽❯●⎿⏵⚠→◆│─╭╮╰╯▰▱'
const font = async (name: string, from: string, text: string) =>
  put(name, 'woff2', await subset(Buffer.from(await Bun.file(here(`node_modules/@fontsource/${from}`)).arrayBuffer()), text, { targetFormat: 'woff2' }))
const TEXT = `${ASCII}·×…’‘“”–\u00a0`
const fonts: Record<string, string> = {
  'font.iosevka': await font('iosevka', 'iosevka/files/iosevka-latin-400-normal.woff2', TEXT),
  'font.bold': await font('iosevka-bold', 'iosevka/files/iosevka-latin-700-normal.woff2', TEXT),
  'font.signs': await font('iosevka-signs', 'iosevka/files/iosevka-extra-400-normal.woff2', SIGNS),
  'font.departure': await font('departure', 'departure-mono/files/departure-mono-latin-400-normal.woff2', TEXT),
  signs: [...SIGNS].map(c => `U+${c.codePointAt(0)!.toString(16)}`).join(', '),
}
const fill = (text: string, values: Record<string, string>) => text.replace(/\{\{([\w.-]+)\}\}/g, (all, key) => {
  if (values[key] === undefined) throw new Error(`nothing for ${all}`)
  return values[key]!
})

// ---- the first frame, for before the script runs and for readers without it
const at: At = { now: Date.parse('2026-12-29T14:20:00Z') / 1000, zone: () => 0,
  time: ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) }
const s = new Session(at.now, at.zone)
for (const beat of s.turn()) { s.pass(beat.secs ?? 0); beat.run?.() }
const PHONE = 63
const wk = week(68, at)
const bills = bill(12, 148_000, at)

const js = await Bun.build({ entrypoints: [here('src/page.ts')], target: 'browser', minify: true })
if (!js.success) throw new AggregateError(js.logs)
const styles = fill((await read('src/style.css')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ' ').trim(), fonts)

const sample = sampleDashboard({ ...at, now: Math.floor(Date.now() / 1000) }, version)
const cut = (what: RegExp) => {
  const found = sample.match(what)?.[1]
  if (!found) throw new Error(`the sample dashboard has no ${what}`)
  return found
}

const values: Record<string, string> = {
  ...fonts, 'days.svg': cut(/(<svg class="chart"[^]*?<\/svg>)/), 'days.total': cut(/>(This week [^<]+)</), origin: ORIGIN, version, checked: CHECKED, commit: commit.slice(0, 7), command: COMMAND,
  'command.html': COMMAND.split(' ').map(word => `<span class="nb">${word}</span>`).join(' '),
  js: await put('page', 'js', await js.outputs[0]!.text()),
  // Inside the HTML, so that a page can't arrive without its looks while a deploy spreads.
  css: styles, 'css.hash': new Bun.CryptoHasher('sha256').update(styles).digest('base64'),
  'screen.wide': rowsHtml(s.screen(120, 15, at.time).lines), 'screen.thin': rowsHtml(s.screen(80, 13, at.time).lines),
  said: esc(s.told.say), printed: esc(s.told.line!), bill: billRows(bills), 'line.bill': rowsHtml(bills.line),
  week: weekSvg(wk, 330, at), 'line.week': rowsHtml(wk.line(PHONE)),
  'guard.json': esc(`"guard": {\n  "rules": [\n${GUARD.rules.map(r => `    ${JSON.stringify(r).replace(/([:,])/g, '$1 ').replace('{', '{ ').replace('}', ' }').replace(', "unless', ',\n      "unless')}`).join(',\n')}\n  ]\n}`),
  'guard.reads': guardReads().map(line => `<li>${esc(line)}</li>`).join(''),
  compare: compareHtml(), picks: picksHtml(),
}
for (const [name, draw] of Object.entries(DRAWS)) values[`line.${name}`] = rowsHtml(draw(PHONE, at))
// The name never breaks at its hyphen. Only text between tags is touched, and commands are left as they are.
const whole = (html: string) => {
  const [head, body] = html.split('<body>') as [string, string]
  let inside = 0
  return head + '<body>' + body.split(/(<[^>]+>)/).map(part => {
    if (/^<(code|pre)\b/.test(part)) inside++
    if (/^<\/(code|pre)>/.test(part)) inside--
    return part.startsWith('<') || inside ? part : part.replace(/\bg-line\b/g, '<span class="nb">g-line</span>')
  }).join('')
}
await Bun.write(here('dist/index.html'), whole(fill(await read('src/index.html'), values)))
await Bun.write(here('dist/404.html'), fill(await read('src/404.html'), values))

const note = '<p style="margin:0;padding:12px 16px;background:#17523f;color:#fff;font:16px/1.4 system-ui,sans-serif">A sample with made-up figures, drawn by g-line\'s own dashboard code. <a style="color:#fff" href="/#history">Back to g-line</a></p>'
await Bun.write(here('dist/dashboard.html'), sample.replace(/<body[^>]*>/, body => body + note))

// ---- what the host needs
const facts = JSON.stringify({ commit, version, built: new Date().toISOString() })
await Bun.write(here('dist/version.json'), facts)
await Bun.write(here('dist/health'), JSON.stringify({ ok: true, commit }))
await Bun.write(here('dist/robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`)
await Bun.write(here('dist/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/dashboard</loc></url></urlset>\n`)
await Bun.write(here('dist/_headers'), fill(await read('src/_headers'), values))
await Bun.write(here('dist/icon.svg'), await read('src/icon.svg'))
if (await Bun.file(here('src/og.png')).exists()) await Bun.write(here('dist/og.png'), Bun.file(here('src/og.png')))

// ---- with KEEP set, the files of the page that is live now as well. For a minute or two after a deploy some
// places still serve the old HTML, which asks for them.
if (process.env.KEEP) {
  const named = (text: string) => [...text.matchAll(/\/a\/[\w.-]+/g)].map(m => m[0])
  const old = new Set(named(await (await fetch(ORIGIN)).text()))
  for (const path of old) {
    const got = await fetch(ORIGIN + path)
    if (!got.ok) { console.log(`not kept: ${path} answers ${got.status}`); continue }
    const data = await got.bytes()
    // The set grows while it is read: a stylesheet names the fonts.
    if (path.endsWith('.css')) for (const font of named(new TextDecoder().decode(data))) old.add(font)
    if (!(await Bun.file(here(`dist${path}`)).exists())) await Bun.write(here(`dist${path}`), data)
  }
}

const sizes = await Promise.all([...new Bun.Glob('**/*').scanSync(here('dist'))].map(async f => [f, Bun.file(here(`dist/${f}`)).size] as const))
for (const [name, size] of sizes.sort((a, b) => b[1] - a[1])) console.log(String(size).padStart(8), name)
