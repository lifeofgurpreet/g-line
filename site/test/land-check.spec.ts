// scripts/land-check decides whether a change needs the mod's full suite. A wrong "no" would let an untested
// mod out, so each way it can decide is run here, in a small repository with stand-ins for `claude` and `bun`.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Each case starts several git processes, and a landing often shares its machine with other work.
setDefaultTimeout(30_000)

const dir = mkdtempSync(join(tmpdir(), 'g-line-land-check-'))
const repo = join(dir, 'repo')
const bin = join(dir, 'bin')
// A hook's GIT_DIR would point these commands at the real repository.
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), PATH: `${bin}:${process.env.PATH}` }

function run(...cmd: string[]): string {
  const { stdout, stderr, exitCode } = Bun.spawnSync(cmd, { cwd: repo, env })
  if (exitCode) throw new Error(`${cmd.join(' ')}: ${stderr}`)
  return String(stdout).trim()
}
const put = (path: string, text: string) => { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text) }
const commit = () => {
  run('git', 'add', '-A')
  run('git', '-c', 'user.name=t', '-c', 'user.email=you@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'x')
  return run('git', 'rev-parse', 'HEAD')
}
const check = (...args: string[]) => run('scripts/land-check', ...args).split('\n').filter(line => line.startsWith('ran '))

const SHORT = ['ran claude plugin validate .', 'ran bun test ./test']
const FULL = ['ran claude plugin validate .', 'ran claude plugin test .']
let base = ''

beforeAll(() => {
  mkdirSync(join(repo, 'scripts'), { recursive: true })
  mkdirSync(bin)
  for (const name of ['claude', 'bun']) {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "ran ${name} $*"\n`)
    chmodSync(join(bin, name), 0o755)
  }
  cpSync(join(import.meta.dir, '../../scripts/land-check'), join(repo, 'scripts/land-check'))
  put('hooks/core.ts', 'one')
  put('site/src/page.ts', 'one')
  run('git', 'init', '-q')
  base = commit()
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Commits a change on top of the base, and says what the check ran for it. */
const after = (change: () => void) => {
  run('git', 'checkout', '-q', '--detach', base)
  change()
  return check('--base', base, '--head', commit())
}

test('the page, the documents and project.yml get the short check', () => {
  expect(after(() => { put('site/src/page.ts', 'two'); put('docs/guard.png', 'x'); put('README.md', 'x'); put('project.yml', 'x') })).toEqual(SHORT)
})

test('one file of the mod among them runs the full suite', () => {
  expect(after(() => { put('site/src/page.ts', 'two'); put('hooks/core.ts', 'two') })).toEqual(FULL)
})

test.each(['tests/core.test.ts', 'types/index.d.ts', '.claude-plugin/plugin.json', 'scripts/land-check.sh', 'commands/new.md', 'package.json'])('%s runs the full suite', path => {
  expect(after(() => put(path, 'two'))).toEqual(FULL)
})

test('a file moved out of the mod still counts as the mod', () => {
  expect(after(() => { mkdirSync(join(repo, 'docs')); renameSync(join(repo, 'hooks/core.ts'), join(repo, 'docs/core.ts')) })).toEqual(FULL)
})

test('a change it can\'t work out runs the full suite', () => {
  const head = (() => { run('git', 'checkout', '-q', '--detach', base); put('README.md', 'y'); return commit() })()
  expect(check()).toEqual(FULL)
  expect(check('--head', head)).toEqual(FULL)
  expect(check('--base')).toEqual(FULL)
  expect(check('--base', 'nowhere', '--head', head)).toEqual(FULL)
  expect(check('--base', head, '--head', head)).toEqual(FULL)
  expect(check('--base', base, '--head', head)).toEqual(SHORT)
})
