# Reading g-line

What each figure means, where it shows, and what goes first when the terminal narrows.

## The receipt

| Receipt | When |
| --- | --- |
| `API $0.22 · cache read 49%` | An ordinary turn: its cost at API prices and the share of its input the cache served |
| `+86k context` | The turn grew the context by at least 8k tokens, or by 2% of the window when that is more |
| `cache cold · rebuilt 42k` | The turn's first request came after the cache's lifetime and rewrote it |
| `cache write 84k` | A request wrote at least 20k tokens to the cache, well beyond what the context grew |
| `3 failed Bash calls` | Two or more tool calls failed in the turn (named when they were all one tool) |
| `compacted 182k → 31k` | The context was compacted during the turn |
| `API $1.42 · 4x recent` | At least three times the median of your recent turns, and at least 20 cents more |
| `answered by Sonnet 5.6` | A model other than the one asked for answered (Claude Code fell back) |
| `acct Δ wk ~+0.6%, 5h ~+2%` | How far your plan's weekly and 5-hour windows moved while the turn ran (subscriptions) |

A receipt records what happened. It says a cold cache was rebuilt and leaves the cause to you.
When a background agent ran alongside the turn, the session's cost growth isn't the
turn's alone, so the dollar figure is left out.

A narrow terminal drops the supporting facts first. A cold turn keeps its price longest: why the
cache went cold goes first, then what it rebuilt, so at 60 columns the line still says
`cache cold · API $1.39`.

`acct Δ` is the movement of the account's own counters, read by this session just before the
turn (at most three minutes earlier) and after its last response. It's the account's, not the
turn's: it can include a late update from an earlier turn or spend on another machine, hence the
`~`. It's left out whenever it can't stand for the turn: a background agent or another session
on the account was working meanwhile, a window reset during the turn, the account changed, the
reading before the turn was too old, or a figure didn't move or fell. Integer figures move by
whole points; g-line never turns tokens or dollars into a percentage of your plan.

## The two lines under the prompt

Line 1 is the end of Claude Code's hint line, drawn dim:

| Segment | Example | Meaning |
| --- | --- | --- |
| context | `ctx 13%` | How full the context window is, from the last response |
| 5h, week | `5h 1%`, `wk 79%!` | Your usage windows. `!` means on pace to run out before the reset |
| spend | `spend 83%` | Behind a Claude gateway that sets a spend limit |

Line 2 is g-line's own row, in colour:

| Segment | Example | Meaning |
| --- | --- | --- |
| model | `Opus 5.6 high` | The model and the effort of the last request (`fast` when fast mode is on) |
| cache | `cache ~59m`, `cache cold` | How long the prompt cache stays warm: green, then amber in its last minutes. `~` because it's an estimate from when the last request ran and the cache's lifetime. After a compaction it shows the summary the next turn will write instead |
| timing | `5h resets in 8h 45m (21:45)`, `wk full in ~1d 4h, back Fri 16:00` | When each window resets: how long, and the time on your clock. A window on pace to run out says how long until it fills (a projection, so rounded) and when it comes back. A span always keeps its hours: `8h 45m`, never `45m` |
| account | `you@example.com` | Only with an `account_command`: whose figures these are |
| agents, compaction | `agents 2 running`, `compacts in ~3 turns` | While subagents work; when a compaction is near |
| others | `2 others · 1 waiting` | Other g-line sessions on this machine, and how many are waiting on you for a permission answer. `roster: false` turns it off |
| guard | `guard: effort medium`, `kept warm 2× · $0.08` | Only with your [guard](guard.md) rules: what they're doing now |

When the terminal narrows, what line 1 can't fit moves down rather than disappearing, joined to
its window's timing (`wk 88%! full in ~18h, back Thu 21:00`). The figures you need at every
width are the model and effort, the context, the cache, each window's percent and when it
resets or fills (how long and when), and the account. What isn't (agents, other sessions, the
branch, today's spend) goes first, least important first; then the figures shorten by a word
(`Opus 5.6` to `Opus`, `resets in` to `resets`), never losing the hours of a span or the clock
time. Where one row can't hold them, line 2 takes another, up to three (four under 50 columns,
a phone held upright), and Pulse's headline row gives way first. Only past that does a figure
lose its clock time.

With `tz` set to a zone the machine isn't in (a box in another country, read over SSH), the
first clock time on line 2 says whose it is: `(21:45 UTC+11)`. With no `tz`, times follow the
zone the machine's system keeps, so a laptop that travels follows it without a restart.

![At 100 columns, line 1 ends with "ctx 11% · 5h 38% · wk 6%" and line 2 reads "Opus 5.6 high · cache warm ~59m (108k) · 5h resets in 2h (12:00) · wk resets 6d 21h (Tue 07:00)"](line-100.png)
![At 80 columns, line 2 takes two rows and the week's reset moves to the second](line-80.png)

Prefer one line? Set `lines` to `1`: everything goes on the hint line, and Claude Code's
standing hint `(shift+tab to cycle)` shortens to `⇧⇥` to make room. Already using another
status line? Set `lines` to `receipts`: g-line then adds only the receipts, the spinner and the
heads-ups.

## The spinner

`Sautéing… · 3 tools · +4.1k ctx · 5h 74%` while a turn runs, and
`⚠ 3× Edit failures on core.ts` first once calls keep failing.

![The spinner mid-turn: Sprouting… · 7 tools · +71k ctx · 5h 37%, then Claude Code's own seconds and tokens](spinner.png)

## The pane, settings and dashboard

`/g-line` opens a pane with every figure spelled out: limits with bars and reset times on your
own clock (`5-hour 62% used, resets 14:12 (in 2h 47m)`), warnings, agents, the last turns'
receipts, what fills the context, tools used and failed, the other sessions on this machine, and
today's and this week's totals. Its top row flips common settings with one key (`l` layout,
`r` receipt, `p` Pulse); `s` opens all settings, `n` the news reader, `b` the dashboard and `c`
the share card. In the settings, `z` clears the choices you made with `/g-line`. The branch is in
the pane only when `git` is on, as on line 2.

![The /g-line pane: the model, the context, the 5-hour window, the week and the cache, then the agents and the last turns](details-pane.png)

`/g-line settings` lists every setting with its value and where the value comes from
(`default`, `config.json`, `/config` or `your choice`). Press a key and the setting changes at
once, in every open session.

![/g-line settings: rows grouped under Show, Heads-ups and Extras, each with its key, its value and where the value comes from](settings.png)

`/g-line dashboard` writes a local page and opens it in your browser: usage windows, this
machine's sessions, and two weeks of history. It loads nothing from the network. See
[the dashboard](dashboard.md).

`/g-line audit` (or `a` in the pane) lists what g-line itself did in this session: every request
it made and prompt it sent, one by one with what came of it (a keep-warm re-read, a compaction,
your held prompt), and everything else it started counted by purpose (`git status · 40×`,
`your usage_command · 12×`). It says what it can't see: what your own commands do inside, and the
command hooks Claude Code runs for it.

`/g-line card` shows a share card of the session, without your repository, branch, paths or
account. `/g-line off` hides everything g-line draws until `/g-line on`. `/g-line set all off`
turns every on/off setting off. `/g-line guard` and its subcommands are in [Guard](guard.md).

## Why a mod

A `statusLine` command is a separate program: Claude Code runs it and prints its output in a
status area under the prompt. A mod runs inside Claude Code and can draw on Claude Code's own
lines. That is what lets g-line:

- write a receipt on each turn's own closing line, where it stays in scrollback beside the turn;
- show the burn and failures on the spinner while the turn runs;
- put the gauges at the end of the existing hint line, so the footer grows by one row;
- read each request's cache reads and writes, every tool call and its result, subagents and
  compactions from the engine as they happen, rather than from the transcript file;
- offer a `/g-line` command that runs without a Claude turn, a pane with buttons, and native
  notifications.
