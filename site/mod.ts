// Bundles the mod itself, hooks/register.tsx, so that the page can run it: one script that makes a fresh
// copy each time it is called, because every session on the page is its own Claude Code.
const here = (path: string) => new URL(path, import.meta.url).pathname

const SHIM = `export const atom = (ref, initial) => ({ ref, initial })
export const read = ($, atom) => $.state.read(atom)
export const update = ($, atom, change) => $.state.update(atom, change)`

/** Writes src/gen/mod.js, which page.ts, build.ts and the tests import. */
export async function buildMod(): Promise<number> {
  const built = await Bun.build({
    entrypoints: [here('../hooks/register.tsx')], target: 'browser', minify: true,
    plugins: [{ name: 'claude-code', setup(build) {
      build.onResolve({ filter: /^claude-code$/ }, () => ({ path: 'claude-code', namespace: 'shim' }))
      build.onLoad({ filter: /.*/, namespace: 'shim' }, () => ({ contents: SHIM, loader: 'js' }))
      // Said in the file: the tsconfig.json that says it comes from Claude Code, and a fresh checkout has none.
      build.onLoad({ filter: /\.tsx$/ }, async ({ path }) => ({ contents: `/** @jsxRuntime classic @jsx h @jsxFrag Fragment */ ${await Bun.file(path).text()}`, loader: 'tsx' }))
    } }],
  })
  if (!built.success) throw new AggregateError(built.logs)
  // The machine the page plays keeps a 24-hour clock, so that Claude Code's times and g-line's read alike.
  const text = (await built.outputs[0]!.text()).replaceAll('.toLocaleTimeString([],', '.toLocaleTimeString("en-GB",')
  if (!text.includes('.toLocaleTimeString("en-GB",')) throw new Error('the mod no longer writes its times as mod.ts expects')
  const ends = /export\s*\{([^}]*)\};?\s*$/.exec(text)
  const name = ends?.[1]?.split(',').map(one => one.trim().split(/\s+as\s+/)).find(([from, to]) => (to ?? from) === 'register')?.[0]
  if (!ends || !name) throw new Error('the bundled mod does not export register')
  const out = `// Built by mod.ts from hooks/register.tsx. Not kept in git.
export const mod = (h, Fragment) => () => {${text.slice(0, ends.index)}
return { register: ${name} } }
`
  if (await Bun.file(here('src/gen/mod.js')).text().catch(() => '') !== out) await Bun.write(here('src/gen/mod.js'), out)
  return out.length
}

if (import.meta.main) console.log(`src/gen/mod.js, ${await buildMod()} bytes`)
