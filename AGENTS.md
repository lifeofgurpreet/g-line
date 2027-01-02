# Working on g-line

g-line is a Claude Code **mod**: a plugin whose TypeScript hooks run inside Claude Code
(2.1.293 or later) and draw onto Claude Code's own lines. It isn't a `statusLine` command,
and it has no fallback script. Read this file before changing anything. It's written for
coding agents and for people.

## The rules the product stands on

1. **Never above the prompt; two lines where they fit** (plus Pulse's one row, only while
   the person has Pulse on). Line 1 is the tail of Claude Code's own hint line. Line 2 is one
   row the mod draws directly under it (`lines: 2`, the default). Only where one row can't
   hold the figures the person needs (`keep`: model, context, cache, each window's percent and
   timing with its clock time, the account) does line 2 take more rows, up to three (four
   under 50 columns), and Pulse's row gives way to them first (`nextRows`, `fitRows`). What line 2 has no room for (agents, the branch, today) goes to the end of line 1 when it has
   room (`spill`). With
   `lines: 1` it's the hint line alone; with `lines: receipts`, no footer at all. Never draw
   in `AbovePrompt`, and never open a pane the person didn't ask for.
2. **Write on the line where the thing happened.** A turn's facts go on that turn's closing
   line (`TurnDuration`). The running turn's facts go on the spinner. Agents and compaction
   go on line 2 (or the footer labels in the one-line layout).
3. **Engine figures only.** Everything comes from what Claude Code hands mods:
   `$.session.usage()`, `session.measure`, `turn.step` (with each response's own cache-lifetime
   figures, `ephemeral_5m_input_tokens` and `ephemeral_1h_input_tokens`), `turn.complete`, `tool.call`,
   `agent.spawn`, `$.agent.list()`, the machine's own time zone (`readlink /etc/localtime`, read
   every five minutes), the SessionStart hook's figures for a
   resumed conversation (its last response's age and size, which `hooks.json`'s command leaves
   in `~/.cache/g-line/resume`), the PostCompact hook's note of a compaction (`hooks.json`'s
   command leaves it in `~/.cache/g-line/compacted`, read every beat and before each main-loop
   request) and, while idle, Claude Code's context figure and its own count of the context
   (`$.session.usage({ breakdown: "summary" })`). g-line never reads the conversation: no
   `$.session.messages`, no transcript file (until 0.31 the idle watch counted the messages, and the
   plugin catalogue said so). g-line hooks no `session.compact` and no `compaction`
   door: the managed `cc-plugin-sec-default` passes both over user plugins, and Claude Code
   tells the person of every hook it skips that way.
   g-line builds on Claude Code's own features and never switches one off in its settings.
   Sessions on one machine and one account share those readings through the
   plugin store (`mergeLimits`: in a window the newest observation, taken whole with its time and source; a timed reading over an untimed one; the later window across a reset).
   Never parse the transcript, never
   estimate what the engine reports, never make a network call of its own, never write into the system
   prompt. The one network request the mod makes is Pulse's GET of a static file, and only when the person
   turns Pulse on. The person's own `usage_command` (opt-in, like `account_command`, and only with
   one) is a command they chose, run through `$.process.run` about every two minutes; it may reach
   a network, but that is their command's doing, never the mod's. Its readings merge with
   `mergeLimits`, stamped with the command's `observed_at` (without one, its age is unknown: never the
   time it ran). Every reading keeps its source (`engine`, `shared`, `command`) and observation time
   wherever it travels, and every surface says when a figure is old (`standing` in `core.ts`). One
   exception: Claude Code's own figure before a session's first response has no time yet, and the lines
   show it without a word about its age; the pane says so. The person's own `notices_command` (opt-in) is run the same way, every few minutes, and only its cleaned text is shown; g-line never acts on a notice. Keep-warm's re-read (rule 5's guard) is Claude Code's own request through
   `$.model.fork`, made only when the person configured it.
4. **Private by default.** No account, email, branch, path or repository name shows unless
   configured (`account_command`, `git: true`, `roster_names: true` for the folder's name); the one exception is the branch, in the pane the person opens. The share card leaves all of them out.
   Notifications don't carry agent descriptions unless `notify.agents` is on.
5. **Observe; steer only by the person's own rules, and say so.** Tool calls are observed
   (`await next(e)`), never gated or rewritten. The coach speaks in its heads-up (it names a command, and puts nothing in the prompt box),
   and only the compaction nudge uses `prompt.suggest`. It's off by default. The `status` tool Claude can call (opt-in) is read-only and
   returns no advice. Commands answer with toasts and return `{}`, because Claude reads a
   command's text. The one exception is the **guard** (`hooks/guard.ts`). It acts only on
   rules the person wrote under `guard` in config.json, and with none it does nothing. It
   may lower the main conversation's effort for a whole turn (`turn.step`), start new
   subagents on a cheaper model (`agent.spawn`), refuse a prompt that would start a turn
   (`prompt.submit`; a `pace` rule steps through effort, cheaper agents and a stop by how far the week runs ahead of its allowance), with `end_turn`, end a running main-loop turn between steps, before its next
   request (`$.turn.abort`), re-read an idle cache (`$.model.fork`), defer Claude Code's automatic
   compaction of the idle main conversation while keep-warm holds its cache (`hooks.json`'s
   PreCompact command, while `~/.cache/g-line/hold/<session>` says so), compact it with Claude Code's own `/compact` as keep-warm's fallback, and, with `resume`, send one
   prompt after a usage limit's reset (`$.prompt.submit`, one session per account). It never touches a tool
   call, a turn mid-step (`end_turn` waits for the step boundary and only a rule the person
   marked so), the main model or the system prompt. It never raises effort or picks a dearer
   model. Keep-warm's re-reads, a held prompt's bridges and the fallback compaction do spend: each
   is a request the person authorized, counted, and said, and none goes out when its account, its
   capacity or its conversation is in doubt (another account now, a window used up, another
   conversation in the session, another session's lease on the account, or a lease that can't be
   read). Every such re-read takes the account's one lock file (`.cache/g-line/lease/` in the
   user's own home as the system names it, so every Claude Code profile on the machine shares it)
   and counts toward the same hourly limit beside it (`<lock>.hour`), whatever made it.
   Everything it does is said: a toast when a rule starts or stops, line 2 while one is in
   force, the turn's receipt, and `/g-line guard`. A new guard action needs all four, and a
   test that it does nothing without a rule.
6. **Say what's known.** A projection reads `~`. A cost overlapped by background agents is left
   out, not guessed. A receipt states observations (`cache write 84k`), not causes.

## Map

| File | What it holds |
| --- | --- |
| `.claude-plugin/plugin.json` | Manifest: name, version, `userConfig` (the `/config` rows), `types` |
| `.claude-plugin/marketplace.json` | Makes this repository its own marketplace: `/plugin install g-line --marketplace lifeofgurpreet/g-line` |
| `hooks/hooks.json` | `{ "modules": ["./register.tsx"] }`, plus three command hooks that run beneath every hooks module: SessionStart (a resumed conversation's figures), PreCompact (keep-warm's deferral) and PostCompact (a compaction's note) |
| `hooks/register.tsx` | The only file that touches `$`: config, events, drawing, the pane, commands, Pulse fetching, the `status` tool |
| `hooks/core.ts` | Pure: segments, widths, fitting (`fit`, and `fitRows` for line 2's rows), the one spelling of a span (`duration`) and of a clock time (`clock`), pace, alerts, model names |
| `hooks/deck.ts` | Pure: the two-line layout (`lineNow`, `lineNext`, `deck`) |
| `hooks/inline.ts` | Pure: the one-line layout, the hint's room, the shortened standing hints |
| `hooks/extras.ts` | Pure: receipts (adaptive and fixed), agents, compaction forecast, the day ledger, the card, the coach |
| `hooks/dashboard.ts` | Pure: the `/g-line dashboard` page (`dashboardHtml`): usage windows, sessions, 14 days of history, cache and guard, as one self-contained HTML file with no remote loads |
| `hooks/glance.ts` | Pure: the `status` tool's JSON snapshot |
| `hooks/audit.ts` | Pure: `/g-line audit`, what g-line did in the session (`withCounts`, `withAction`, `auditRows`). Anything new that starts a process, writes a file or makes a request calls `noteStarted` or `logAction` in `register.tsx` |
| `hooks/settings.ts` | Pure: the settings table (`SETTINGS`), defaults, `merge`, origins, and `/g-line`'s argument parser. Add a setting here and it gets a toggle, a command name and an origin |
| `hooks/guard.ts` | Pure: the guard's rules (`parseGuard`, `evaluate` with thresholds, paced weeks (`pace`, `paceRead`, `paceCalendar`), hysteresis, accounts, hours, `whyLines`, `epochOf`), what it may change (`cappedEffort`, `agentModel`), what it says, `simulated` readings, and keep-warm's limits (`warmDue`, `readBack`, the per-account lease) |
| `hooks/notices.ts` | Pure: `notices_command`'s output (`parseNotices`, cleaned like Pulse's feed), the toast cadence (`toastsDue`) and line 2's marker (`noticeSegment`, kept at every width) |
| `hooks/roster.ts` | Pure: the other sessions on this machine from their heartbeats in the store (`rosterOf`), line 2's `2 others · 1 waiting` (by folder name with `roster_names`), the pane's rows |
| `hooks/pulse.ts` | Pure: Pulse feed parsing, cleaning (escapes, controls, https only), the spinner ticker, the row under the prompt, the reader's paging, the cycle's rules (`pickNext`), and Claude Code's own rule for drawing links (`linksDrawn`) |
| `tools/pulse/build_pulse.py` | Maintainer tooling, not the mod: builds the Pulse feed and pushes it to the `pulse` branch |
| `README.md` | The whole guide on one page: every figure, the pane, the settings, what g-line reads and runs, the comparison. Add to it; don't move its parts behind links |
| `docs/*.md` | The long references: `guard.md`, `pulse.md`, `notices.md`, `configuration.md`, `dashboard.md`. `BASELINE.md` lists what the project had on 22 December 2026 and where each thing is now. `reading.md` and `privacy.md` only point to the README, for old links |
| `site/` | The public page, gline.lifeofgurpreet.com. It runs the real `hooks/register.tsx` in the browser against a small made-up Claude Code (`site/src/engine.ts`), so a change there changes the page: run `bun test ./test` in `site/` and deploy it again (`site/README.md`) |
| `project.yml` | What the project is, where it lives and what it depends on |
| `types/index.d.ts` | The `$.state` contract (`PluginState['g-line']`); self-contained, no imports |
| `tests/*.test.ts(x)` | `claude plugin test .` runs them; `tests/cases.ts` is the golden file for `core.ts` |
| `scripts/golden.ts` | Regenerates `tests/cases.ts` (`bun scripts/golden.ts`) |
| `scripts/ansi2png.py`, `scripts/ansi2svg.py`, `scripts/frames.py` | Real-capture screenshots and the demo video from `tmux capture-pane -e` |

## The loop

```sh
claude --plugin-dir .             # a session with your working copy; saving a file reloads the hooks
claude plugin validate .          # what the engine reads, the hooks and calls it sees, what it would refuse
claude plugin test .              # every *.test.ts(x); 5 s per test
bun scripts/golden.ts             # after changing hooks/core.ts on purpose, then read the diff of tests/cases.ts
scripts/land-check --base REV --head REV   # what a landing runs: the full suite, or a short check (below)
```

`scripts/land-check` runs the full suite unless every changed file is under `site/` or `docs/`, or is a `*.md` or
`project.yml`. Those can't affect the mod, so they get `claude plugin validate .` and the page's tests.
`site/test/land-check.spec.ts` holds that rule in place.

To type-check against this build's API, load a session with `--plugin-dir .` once: the engine
writes its declarations to `.claude-plugin/types/` (git-ignored). Then run
`bunx -p typescript tsc -p . --noEmit`.

The project skill `.claude/skills/g-line-dev` sums up the API surfaces g-line uses, with the
traps found while building it. Claude Code also ships a skill for writing mods: **`plugin-authoring`** (built in as
`cc-plugin-plugin-authoring`). Load it before extending g-line. It holds the API's
long-form reference, examples of every render site, and the rules `claude plugin validate`
enforces. The public docs are at code.claude.com/docs/en/plugins/mods/overview.

## Recipes

**Add a figure to line 2.** Write a function returning a `Segment` (`key`, `priority`,
`forms` widest first, an optional `tone`, and `keep` when the person needs it at every width:
the narrowest form that still says all of it) in `hooks/deck.ts`, add it to `lineNext`, and add
a case to `tests/deck.test.ts` and a row to the width matrix in `tests/widths.test.ts`. Spans
go through `duration` and times through `clock`, never hand-built. Tones colour it (`ok` green,
`warn` amber, `bad` red, `accent` Claude orange); no tone draws it dim. A warning
(`warn`/`bad`) gains priority and keeps its words longest.

**Add a receipt event.** Record the fact on the live turn (`turnNow` in `register.tsx`), carry
it into `Receipt` (`types/index.d.ts`, `receiptOf`), and add a rule to `receiptEvents` in
`hooks/extras.ts`. Say the observation, not a cause. Test it in `tests/extras.test.ts`.

**Change what Claude reads.** `hooks/glance.ts` builds the `status` JSON and
`tests/deck.test.ts` pins it. Keep it to facts the engine reported, `null` when unknown, no
advice. It's registered only with `claude_reads: true`, deferred where tool search is
available.

**Take screenshots or a demo.** Run a session in tmux at the size you want, then
`tmux capture-pane -p -e -t <session> | python3 scripts/ansi2png.py --title ... --out x.png`.
For video, `python3 scripts/frames.py record` then `render` (see its docstring). Use a neutral
demo repository and no `account_command`, and read every frame before publishing it.

## Release

1. Raise `version` in `.claude-plugin/plugin.json` and add a `CHANGELOG.md` entry.
2. Run `claude plugin validate .`, `claude plugin test .` and `bunx -p typescript tsc -p . --noEmit`.
3. Scan the diff and every image for emails, account names, tokens, hostnames, home paths and
   customer names.
4. Commit and push to `main`. Marketplace installs pick up the new version.
