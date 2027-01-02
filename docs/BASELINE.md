# What the project had, and where it is now

The line is commit `2c976d8` (22 December 2026, version 0.33.7), the last one before the page was added. Nothing in
this table may get smaller. Checked on 2 January 2027 by comparing every sentence, picture, test, setting and command
with today's.

| What it had | Commit | On 2 January | What was done |
| --- | --- | --- | --- |
| README with the whole guide on one page (293 lines) | `2c976d8` | worse: cut to 83 lines, most of it moved to two other pages | back in full, under the new opening |
| `docs/hero.png`, a session with its receipt and both lines | `2c976d8` | gone | back |
| `docs/pulse.png`, a headline on the spinner | `2c976d8` | gone | back, in [Pulse](pulse.md) and among the page's pictures |
| The comparison with four other tools, nine rows | `2c976d8` | worse: four rows, and only on the page | back in the README and on the page, every cell checked again on 2 January 2027 |
| "What you get", optional features, configuration example, contributing commands | `2c976d8` | gone from the README | back |
| `/g-line` pane shows the branch | `2c976d8` | gone since 0.33.8 unless `git` is on | back in 0.33.9 |
| Picture of the share card (`/g-line card`) | `e496c41` (0.4.0) | gone since 0.5.0; the card itself works | a new one, in the README and on the page |
| Picture of agents at work | `abe8c11` (0.3.0) | gone since 0.4.0; the figure itself works | a new one, in the README and on the page |
| Pictures of line 2 at 100 and 80 columns, the spinner, pane, settings, guard, news, Pulse's row, dashboard | `2c976d8` | there, taken again with Opus 5.6 | stay |
| `docs/demo.gif`, a real session | `2c976d8` | there, a new recording with a cold turn | stays |
| Receipts: nine kinds, adaptive and fixed layouts | `2c976d8` | there; a cold turn now keeps its price in narrow terminals | stays |
| Two lines, one line, receipts only, presets and custom segments | `2c976d8` | there | stay |
| Spinner, toasts, notifications, resumed conversation's cache | `2c976d8` | there; the cold-cache toast is shorter so it fits | stay |
| 17 settings with a key each, every `config.json` key, `/config` rows | `2c976d8` | there, and one more: `roster_names` | stay |
| `/g-line` with settings, news, notices, audit, card, dashboard, open, set, reset, on, off | `2c976d8` | there | stay |
| Guard: effort, agents, stop, `end_turn`, pace, accounts, hours, queue, resume, simulate | `2c976d8` | there | stays |
| Keep-warm with its leases, limits and fallback compaction | `2c976d8` | there | stays |
| Pulse, its reader and its feed on the `pulse` branch | `2c976d8` | there; links lose access tokens | stays |
| Notices, banked resets, roster, account and usage commands, coach, `status` tool, exported state | `2c976d8` | there | stay |
| Dashboard | `2c976d8` | there; an empty day reads `$0` | stays |
| 388 tests, 188 of them in `features.test.tsx` | `2c976d8` | there: split into eight files with the same names and checks, 405 in all with 0.34.5 | stay |
| `legacy/glanceline`, the stub for the old name | `2c976d8` | there | stays |

Last looked through on 2 January 2027, with 0.34.5 released: everything above is there and works. What came on top is in
the [changelog](../CHANGELOG.md) from 0.33.8 on, and on [the page](https://gline.lifeofgurpreet.com), which runs the
plugin itself.
