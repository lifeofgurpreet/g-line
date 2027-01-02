# g-line

**A receipt on every Claude Code turn.** g-line writes what a turn cost, what the prompt cache did
and what failed on the turn's own closing line. Under the prompt it keeps the cache's countdown
and says when your usage windows run out.

**[Play with it in your browser](https://gline.lifeofgurpreet.com)**: the page runs
g-line itself, every switch and command of it, in a made-up session.

To install, type at the prompt of Claude Code 2.1.293 or later:

```text
/plugin install g-line --marketplace lifeofgurpreet/g-line
```

Answer `y` to add the marketplace. It starts at once, with no restart.
`claude plugin update g-line@g-line` in your shell gets a newer one, and `/plugin uninstall g-line`
removes it.

It works in a terminal, including the one in your editor. Claude Code lets plugins draw on a turn's
last line [only there](https://code.claude.com/docs/en/plugins/mods/reference#render-sites), so the
Desktop app gets the two lines and `/g-line` but no receipts, and the VS Code chat panel gets the
spinner's figures and `/g-line`. It isn't tested on Windows.

For a team, pick "Install for all collaborators" when it asks, and commit `.claude/settings.json`. Everyone else
adds the marketplace, then runs `claude plugin install g-line@g-line --scope project` once in their clone. Each
person sees their own figures only.

![A real Claude Code session, sped up. A question closes with "API $0.08 · acct Δ 5h ~+1% · cache read 98%". Under the prompt "cache warm ~59m (84k)" counts down for an hour until it reads "cache cold, rebuilds 84k". The next small job closes with "cache cold · rebuilt 73k · keep-warm not set · API $0.64"](docs/demo.gif)

A real session, sped up. With the cache warm, a question cost $0.08 at API prices. An hour later the cache
had gone cold, and a one-line edit cost $0.64. `acct Δ` is how far the account's limit moved meanwhile.

## What you get

- **A receipt on every turn.** The line that closes a turn (`Worked for 20s · done 11:01 AM`)
  gains what the turn cost at API prices and how much of its input the prompt cache served:
  `API $0.22 · cache read 49%`. A turn that did something unusual leads with it, in colour:
  `+86k context`, `cache cold · rebuilt 42k`, `3 failed Bash calls`, `compacted 182k → 31k`,
  `API $1.42 · 4x recent`. Scroll back and you can see which turn changed things.
- **The running turn on the spinner.** `3 tools · +4.1k ctx · 5h 74%` while it works, and
  `⚠ 3× Edit failures on core.ts` when calls keep failing.
- **Two lines under the prompt.** Context and usage at the end of Claude Code's own hint line
  (`ctx 13% · 5h 1% · wk 79%!`), and one coloured row with the model, the cache countdown and
  what happens next (`Opus 5.6 high · cache ~59m · wk full in ~1d 4h, back Fri 16:00`).
  Nothing goes above the prompt.
- **Heads-ups.** A native notification five minutes before a one-hour prompt cache goes cold,
  with the context at stake (`Prompt cache (148k) goes cold in 5m`), and
  another when a usage window you came close to resets.
- **The cache after a restart.** A resumed conversation (`--resume`, `--continue`, a terminal
  restored after a reboot) shows its cache before its first turn: `cache warm ~41m (180k)` or
  `cache cold, next turn rebuilds 486k`.
- **A dashboard.** `/g-line dashboard` opens a local page with your usage windows, the sessions
  on this machine, and two weeks of turns, cost and cache rebuilds.

Optional, and off until you turn them on: [guard rules](docs/guard.md) for a low usage window,
[keep-warm](docs/guard.md#keep-warm) for idle prompt caches, and [Pulse](docs/pulse.md)
headlines.

![A real session closes a turn with "Brewed for 34s · done 12:53 PM · API $0.26 · cache read 83%"; under the prompt, the hint line ends with "ctx 5% · 5h 6% · wk 1%" and the coloured line reads "Opus 5.5 xhigh · cache warm ~59m (51k) · 5h resets in 3h 26m · wk resets in 6d 10h"](docs/hero.png)

## What it answers

- **Why did that turn cost so much?** An ordinary turn closes with `API $0.14 · cache read 88%`. An
  unusual one leads with the reason: `cache cold · rebuilt 155k`, `+86k context`,
  `3 failed Bash calls`, `compacted 182k → 31k`. It stays in your scrollback, beside the turn.
- **Is my cache still warm?** `cache warm ~41m (180k)` counts down under the prompt, and a
  notification comes five minutes before an hour-long cache goes cold.
- **Will I run out before Friday?** `wk full in ~1d 4h, back Fri 16:00`: when each usage window
  fills at your present pace, and when it comes back.
- **Which agent is waiting for me?** `2 others · 1 waiting` counts the other sessions on this
  machine. `/g-line` opens a pane that lists them. With `roster_names` on it says which:
  `2 others · harbour waiting`.

## What you see

### The receipt

| Receipt | When |
| --- | --- |
| `API $0.22 · cache read 49%` | An ordinary turn: its cost at API prices and the share of its input the cache served |
| `+86k context` | The turn grew the context by at least 8k tokens, or by 2% of the window when that is more |
| `cache cold · rebuilt 42k` | The turn's first request came after the cache's lifetime and rewrote it |
| `model changed · rebuilt 147k` | The turn ran on another model than the one before, whose cache it can't read, so it wrote the conversation again |
| `cache write 84k` | A request wrote at least 20k tokens to the cache, well beyond what the context grew |
| `3 failed Bash calls` | Two or more tool calls failed in the turn (named when they were all one tool) |
| `compacted 182k → 31k` | The context was compacted during the turn |
| `API $1.42 · 4x recent` | At least three times the median of your recent turns, and at least 20 cents more |
| `answered by Sonnet 5.6` | A model other than the one asked for answered (Claude Code fell back) |
| `acct Δ wk ~+0.6%, 5h ~+2%` | How far your plan's weekly and 5-hour windows moved while the turn ran (subscriptions) |

A receipt records what happened. It says a cold cache was rebuilt and leaves the cause to you.
When a background agent ran alongside the turn, the session's cost growth isn't the
turn's alone, so the dollar figure is left out.

A narrow terminal drops the supporting facts first and keeps the price longest. Before the price
goes, the fact takes a shorter name: at 56 columns a turn still says `3 failed · API $0.27`,
`+84k ctx · API $1.42` or `cache cold · $1.39`.

`acct Δ` is the movement of the account's own counters, read by this session just before the
turn (at most three minutes earlier) and after its last response. It's the account's, not the
turn's: it can include a late update from an earlier turn or spend on another machine, hence the
`~`. It's left out whenever it can't stand for the turn: a background agent or another session
on the account was working meanwhile, a window reset during the turn, the account changed, the
reading before the turn was too old, or a figure didn't move or fell. Integer figures move by
whole points; g-line never turns tokens or dollars into a percentage of your plan.

### The two lines under the prompt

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
| others | `2 others · 1 waiting` | Other g-line sessions on this machine, and how many are waiting on you for a permission answer. `roster_names: true` names them by their folder (`2 others · harbour waiting`); `roster: false` turns it off |
| guard | `guard: effort medium`, `kept warm 2× · $0.08` | Only with your [guard](docs/guard.md) rules: what they're doing now |

When the terminal narrows, what line 1 can't fit moves down rather than disappearing, joined to
its window's timing (`wk 88%! full in ~18h, back Thu 21:00`). What line 2 has no room for goes to
the end of line 1 when there's room there. The figures you need at every
width are the model and effort, the context, the cache, each window's percent and when it
resets or fills (how long and when), the account, and a session that waits on you. What isn't
(agents, other sessions, the branch, today's spend) goes first, least important first; then the figures shorten by a word
(`Opus 5.6` to `Opus`, `resets in` to `resets`), never losing the hours of a span or the clock
time. Where one row can't hold them, line 2 takes another, up to three (four under 50 columns,
a phone held upright), and Pulse's headline row gives way first. Only past that does a figure
lose its clock time.

![Three background agents at work: line 2 ends in "agents 3 running", and Claude Code lists them below](docs/agents.png)

With `tz` set to a zone the machine isn't in (a box in another country, read over SSH), the
first clock time on line 2 says whose it is: `(21:45 UTC+11)`. With no `tz`, times follow the
zone the machine's system keeps, so a laptop that travels follows it without a restart.

![At 100 columns, line 1 ends with "ctx 11% · 5h 38% · wk 6%" and line 2 reads "Opus 5.6 high · cache warm ~59m (108k) · 5h resets in 2h (12:00) · wk resets 6d 21h (Tue 07:00)"](docs/line-100.png)
![At 80 columns, line 2 takes two rows and the week's reset moves to the second](docs/line-80.png)

Prefer one line? Set `lines` to `1`: everything goes on the hint line, and Claude Code's
standing hint `(shift+tab to cycle)` shortens to `⇧⇥` to make room. Already using another
status line? Set `lines` to `receipts`: g-line then adds only the receipts, the spinner and the
heads-ups.

### The spinner

`Sautéing… · 3 tools · +4.1k ctx · 5h 74%` while a turn runs, and
`⚠ 3× Edit failures on core.ts` first once calls keep failing.

![The spinner mid-turn: Sprouting… · 7 tools · +71k ctx · 5h 37%, then Claude Code's own seconds and tokens](docs/spinner.png)

### The pane, settings and dashboard

`/g-line` opens a pane with every figure spelled out: limits with bars and reset times on your
own clock (`5-hour 62% used, resets 14:12 (in 2h 47m)`), warnings, agents, the last turns'
receipts, what fills the context, tools used and failed, the other sessions on this machine, and
today's and this week's totals. Its top row flips common settings with one key (`l` layout,
`r` receipt, `p` Pulse); `s` opens all settings, `n` the news reader, `b` the dashboard and `c`
the share card. In the settings, `z` clears the choices you made with `/g-line`. The branch is
always in the pane; line 2 has it only when `git` is on.

![The /g-line pane: the model, the context, the 5-hour window, the week and the cache, then the agents and the last turns](docs/details-pane.png)

`/g-line settings` lists every setting with its value and where the value comes from
(`default`, `config.json`, `/config` or `your choice`). Press a key and the setting changes at
once, in every open session.

![/g-line settings: rows grouped under Show, Heads-ups and Extras, each with its key, its value and where the value comes from](docs/settings.png)

`/g-line dashboard` writes a local page and opens it in your browser: usage windows, this
machine's sessions, and two weeks of history. It loads nothing from the network. See
[the dashboard](docs/dashboard.md).

`/g-line audit` (or `a` in the pane) lists what g-line itself did in this session: every request
it made and prompt it sent, one by one with what came of it (a keep-warm re-read, a compaction,
your held prompt), and everything else it started counted by purpose (`git status · 40×`,
`your usage_command · 12×`). It says what it can't see: what your own commands do inside, and the
command hooks Claude Code runs for it.

`/g-line card` shows a share card of the session, without your repository, branch, paths or
account.

![The share card in the pane: the model, the turns, the tool calls, the cache share, the cost at API prices and the day's total](docs/card.png)

`/g-line off` hides everything g-line draws until `/g-line on`. `/g-line set all off`
turns every on/off setting off. `/g-line guard` and its subcommands are in [Guard](docs/guard.md).

## Optional features

- **[Guard](docs/guard.md).** Rules you write for a low usage window: lower the effort, start new
  subagents on a cheaper model, or hold new prompts, by window, account, group and office hours,
  or by pace through the week. With no rules, g-line changes nothing. Everything it does is
  shown on line 2, in a toast and on the turn's closing line, and `/g-line guard simulate` tries
  your rules without spending anything.
- **[Keep-warm](docs/guard.md#keep-warm).** Re-reads an idle conversation's prompt cache before
  its hour runs out, so the next prompt doesn't pay to rebuild it. Each re-read is shown with its
  cost.
- **[Pulse](docs/pulse.md).** AI news headlines on a dim row under the prompt, from one static
  file fetched at most every 45 minutes, with a reader at `/g-line news`.
- **[Notices](docs/notices.md).** A command of yours prints heads-ups as JSON: a toast the first
  time, a marker on line 2 while they stand, and the full list at `/g-line notices`.
- **[Banked resets](docs/configuration.md#usage_command).** If your `usage_command` reports them,
  line 2 shows how many rate-limit resets you have banked and when the next expires
  (`3 resets banked · next expires in 16d 3h`). g-line never redeems one.

## Configure

`/g-line settings` changes every on/off and layout choice. To set them for every session or
machine, write `~/.config/g-line/config.json`; running sessions pick up an edit within 15
seconds. If you switch accounts with a tool of your own, `account_command` lets g-line see the
switch and share usage readings between sessions. All settings are in
[Configuration](docs/configuration.md).

```json
{
  "lines": 2,
  "git": true,
  "notify": { "cache": true, "reset": true, "long_turn": true },
  "today_budget": 50
}
```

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

## How it compares

From each project's own documentation and source on 2 January 2027. "Not documented" means we
didn't find it there, not that it can't be done.

| | g-line | claude-hud | ccstatusline | claude-powerline | ccusage |
| --- | --- | --- | --- | --- | --- |
| What it is | Claude Code mod | Plugin that sets up a `statusLine` command | `statusLine` command | `statusLine` command | Usage-report CLI with a statusline command |
| Where it draws | The hint line, one row under it, the spinner, each turn's closing line | Its status lines (two by default) | Its status lines, configurable | Its status lines, in four styles | Its status line, and separate reports |
| Receipt on each turn's own line | Yes | Not documented | Not documented | Not documented | Not documented |
| Model and effort | Yes | Yes (effort optional) | Yes (widgets) | Yes (effort optional) | Yes (effort if supplied) |
| Prompt-cache countdown | Yes, an estimate | Optional | Yes (widget) | Optional | Not documented |
| Limits with pace | Yes, an estimate | Usage, optional pace alert | Usage and pace widgets | Usage, optional even-spend pace | Block cost, time and burn rate |
| When limits run out | Projected time, both windows | Optional pace warning | Projected time, 5-hour and weekly | Optional even-pace figure | Projected 5-hour block usage |
| History | Receipts in scrollback; today, this week and a 14-day dashboard | Optional cost ledger | Session and compaction widgets | Today and month budgets | Daily, weekly, monthly and session reports |
| Where activity comes from | Engine events | Status data; optional lines read the transcript | Status data, transcript and usage API, by widget | Status data and local transcripts, by feature | Logs and hook data |
| Pick it to | See which turn changed things, beside the work | Get a configurable session overview | Get extensive widget customisation | Get a styled layout with budgets | Get retrospective usage analysis |

## Privacy and what it runs

- **Reads:** the figures Claude Code hands every mod (usage, turns, tool calls and whether they
  succeeded, subagents, compactions, and each response's own cache-lifetime figures), and the
  machine's time zone. It doesn't read the transcript file.
- **Keeps:** per session per day, numbers only (cost at API prices, turns, tool calls, cold
  rebuilds, keep-warm re-reads, agents) in Claude Code's plugin store, deleted after 35 days;
  your choices made with `/g-line`; when you last opened the news reader; with Pulse on, the
  last feed and which headlines it showed today; and, with `roster` on (the default), each
  running session's heartbeat (state, context, cache, model, the `account_command` line only if
  you set one, and the folder's name only with `roster_names` on), cleared when the session ends.
- **Runs:** your own `account_command`, `usage_command` and `notices_command`, only if you set
  them; `git status` when you open the `/g-line` pane, and otherwise only with `git` on (`git: true`, or a layout that names it); `readlink /etc/localtime`, every five minutes, for the machine's time zone; `uname -s`,
  to know how to open a link; `open` (or `xdg-open`) only when you open a link or the dashboard;
  `rm -f` and `find` with `-delete` on g-line's own files under `~/.cache/g-line` and
  `~/.cache/glanceline/live`; and the three shell commands in `hooks/hooks.json`. SessionStart
  writes `~/.cache/g-line/resume/` for a resumed conversation (and adds `unset FORCE_HYPERLINK`
  to Claude Code's session environment file). PreCompact reads `~/.cache/g-line/hold/`. PostCompact
  writes `~/.cache/g-line/compacted/`.
- **Sends:** nothing, unless Pulse is on (one GET of a static file) or you turn on
  `claude_reads` (the snapshot goes into your conversation). With keep-warm in your `guard`,
  Claude Code sends your conversation again, through its own client, to re-read the cache.
- **Changes:** the one shell variable above. Otherwise nothing, unless you write `guard` rules:
  then a lower effort, a cheaper model for new subagents, a held prompt, with `end_turn` the end of
  a running turn, or with `resume` one prompt after a limit's reset, each as your rule says and
  each shown.
- **Writes:** a one-line timestamp at `~/.cache/glanceline/live/<session id>`, only while Claude
  Code has a `statusLine` command, so an older one can step aside; with `export_state`,
  `~/.cache/g-line/state/<session id>.json` for other bars (when a figure changes, and otherwise
  every five minutes);
  `~/.cache/g-line/hold/<session id>` only while keep-warm holds a cache;
  `~/.cache/g-line/resume/` and `~/.cache/g-line/compacted/`, the notes the hook commands above
  leave; and `~/.cache/g-line/dashboard.html` when you ask for the dashboard.

Claude Code already notifies you when it waits for a permission answer or for your input, so
g-line adds no "Claude is waiting" notifications of its own.

`/g-line audit` lists what g-line did in the session you're in: every request it made and prompt it sent, and
everything else it started, counted by purpose.

## Upgrading from glanceline

glanceline is now g-line, at `lifeofgurpreet/g-line` (the old address redirects). Claude Code
treats the new name as a new plugin, so an installed glanceline updates to a small stub that
tells you, once per session, to switch:

```text
/plugin uninstall glanceline
/plugin install g-line --marketplace lifeofgurpreet/g-line
```

Your `~/.config/glanceline/config.json` keeps working. If you used the old Python status line
(`glanceline install`), run `glanceline uninstall` once to put your previous `statusLine` back.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). [AGENTS.md](AGENTS.md)
has the rules g-line stands on, a map of the code, and recipes for adding a figure or a receipt
event.

```sh
claude --plugin-dir .        # a session with your working copy; saving reloads it
claude plugin validate .     # what the engine reads, the hooks and calls, what it would refuse
claude plugin test .         # the tests
```

The terminal screenshots are real captures (`tmux capture-pane -e`), drawn by
`scripts/ansi2png.py`. The dashboard image is the real page generator run on sample data.

g-line is an independent project. It isn't made or endorsed by Anthropic.

## License

[MIT](LICENSE)
