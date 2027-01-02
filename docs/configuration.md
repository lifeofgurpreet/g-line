# Configuration

`/g-line settings` changes every on/off and layout choice without editing a file: press a
setting's key and it flips at once in this session. Other open sessions pick it up on their
next heartbeat. `/config` lists
six: **Layout** (`2`, `1` or `receipts`), **One-line preset**, **Icons**, **Heads-up toasts**,
**Native notifications** and **Turn receipt**.

To set them for every session on a machine, or every machine you manage, write
`~/.config/g-line/config.json` (or put it under `$XDG_CONFIG_HOME`). Running sessions read it
again within 15 seconds while active or a minute while settled and idle. An idle session also
checks for edits when you submit a prompt. If the file stops being valid JSON (a trailing comma will do it), g-line keeps the last settings that read well, says so in a notice, and keeps them until you fix the file. `/g-line` lists what isn't working. Layers, lowest first: defaults, `config.json`, `/config`,
then choices made with `/g-line`.

```json
{
  "lines": 2,
  "git": true,
  "notify": { "cache": true, "reset": true, "long_turn": true },
  "today_budget": 50
}
```

The same from the prompt: `/g-line set pulse on`, `/g-line set receipt short`,
`/g-line toggle git`, `/g-line reset pulse` (back to what your files say), `/g-line reset` (all of
them), `/g-line set all on` and `/g-line set all off`. `/g-line guard` and its subcommands are in [Guard](guard.md). Names are forgiving: `cold cache`, `cache` and `notify.cache` are
the same setting.

## Settings

| Key | Values | Default |
| --- | --- | --- |
| `lines` | `2`, `1`, or `receipts` (receipts, spinner and heads-ups only) | `2` |
| `receipt` | `adaptive`, `short` (cost, cache, tools), `full`, `off`, or a list of `cost`, `plan`, `cache`, `context`, `tools`, `agents`, `output` | `adaptive` |
| `pulse` | `true` fetches the headline feed (see [Pulse](pulse.md)) | `false` |
| `pulse_speed` | `normal` (every 8 s), `slow` (every 40 s), `paused` | `normal` |
| `pulse_mute` | Sources Pulse's row and spinner skip, matched within the source in any case: `["𝕏"]` skips every post on 𝕏, `["@someone", "Hacker News"]` one account and one site | `[]` |
| `git` | `true` puts your branch on line 2, and g-line then runs `git status` in your project between turns. The `/g-line` pane has the branch either way, read when you open it | `false` |
| `notify` | `true`, `false`, or per kind: `cache`, `reset`, `long_turn` (a turn longer than `long_turn_seconds` finished), `agents` (a background agent finished) | `cache` and `reset` on |
| `toasts` | `true`, `false`: g-line's own heads-ups. Each is a line or two, stays about as long as it takes to read (3 to 9 seconds), and the same one isn't repeated within ten minutes. Guard changes and answers to your commands always show | `true` |
| `spinner` | `true`, `false`: the burn on the spinner | `true` |
| `tool_streak` | Failures in a row of the same call before the toast; `0` turns it off | `3` |
| `today_budget` | Dollars at API prices; today's total across sessions joins line 2, and a toast says when you pass it | none |
| `coach` | `true` adds advice to the heads-up when the 5-hour window is on pace to run out, naming the command (`try /effort high`, or `/model` when there is no lower effort). It puts nothing in the prompt box. Before a compaction it also offers `/compact keep ` for Tab to take. It never changes anything itself | `false` |
| `claude_reads` | `true` gives Claude a `status` tool to read these figures when you ask it to (see below) | `false` |
| `footer_labels` | `true`, `false`: agents and compaction in the footer (one-line layout) | `true` |
| `short_hints` | `true` shortens Claude Code's standing hints (`(shift+tab to cycle)` to `⇧⇥`) in the one-line layout. In the default two-line layout it does nothing: the hint stays whole | `true` |
| `export_state` | `true` writes the figures as JSON under `~/.cache/g-line/state/` for tmux and other bars | `false` |
| `roster` | `true` keeps a heartbeat of each g-line session on this machine in Claude Code's plugin store: whether it's working, waiting on you or idle, its context, cache and model, and the `account_command` line when you set one. Line 2 counts the others, and the pane and the dashboard list them. `false` writes and shows nothing | `true` |
| `roster_names` | `true` adds each session's folder name to its heartbeat (the last part of the path, nothing more), so line 2 says `2 others · harbour waiting` and the pane and the dashboard start each row with it. Turn it on in `/g-line settings` (`m`) or with `/g-line set names on`, and every open session follows | `false` |
| `guard` | Your rules for a low usage window, and keep-warm (see [Guard](guard.md)). With none, g-line changes nothing | none |
| `tz` | Your time zone (an IANA name such as `Europe/London`) for every time g-line shows: resets, projections, receipts, the guard's words. With none, or `auto`, times follow the zone the machine's system keeps, read again every five minutes: a laptop that travels follows without a restart, and a `TZ` the session was launched with doesn't decide. With a `tz` that isn't the machine's zone, the first time on line 2 and the guard's refusals name it (`21:45 UTC+11`), and the pane names both zones. A time on the far side of a daylight-saving change takes the offset of its own moment | `auto` |
| `account_command` | A command of yours, as a list of words, whose first line names the account (see below). Off unless set | none |
| `usage_command` | A command of yours that prints the account's usage (see below). Only with an `account_command` | none |
| `usage_shared` | Sessions on one account share one run of `usage_command` (see below) | `false` |
| `notices_command` | A command of yours that prints heads-ups as JSON (see [Notices](notices.md)): a toast the first time, a marker on line 2 while they stand, `/g-line notices` for the list. Off unless set | none |
| `notices_interval_minutes` | How often g-line runs `notices_command` | `5` |
| `notices_repeat_hours` | Hours before the same notice's toast repeats (an urgent one repeats every 2 at most) | `6` |
| `reset_threshold` | A percent from 0 to 100. A heads-up says a window has reset when it did so after you had used at least this much of it | `80` |
| `long_turn_seconds` | A number, 5 or more. A turn at least this long counts as a long turn for the `long_turn` notification | `60` |
| `cache_ttl` | `5m`, `1h` or `auto`. How long g-line takes your prompt cache to live. The figure each response reports, and a hit or miss g-line saw after an idle gap, come first. Then `5m` or `1h` here. With `auto` g-line follows Claude Code's own settings (`FORCE_PROMPT_CACHING_5M`, `CLAUDE_CODE_PROMPT_CACHE_TTL`, `promptCacheTtl`, `ENABLE_PROMPT_CACHING_1H`), then your plan's windows | `auto` |
| `preset` | `minimal`, `default` or `full`: which figures the one-line layout shows. `minimal` is model, context, 5-hour window and cache. `default` adds the weekly window and spend. `full` adds a second row with git, pr, cost, time, lines and vim | `default` |
| `segments` | A string that picks the one-line layout's figures yourself: keys separated by commas, `|` to start a new line, for example `"model,context,five_hour,cache"`. Keys: `model`, `context`, `five_hour`, `seven_day`, `spend`, `cache`, `git`, `pr`, `cost`, `time`, `lines`, `vim`, `agents`, `compact`, `today`. It overrides `preset`, and sets `lines` to `1` unless you set `lines` too | none |
| `icons` | `none` or `nerd` (a Nerd Font icon before each figure) | `none` |

`~/.config/glanceline/config.json` from 0.4 is still read; `g-line/config.json` wins.

## account_command

g-line can't see which account a session runs on: Claude Code doesn't hand that to mods. If you
switch accounts with a tool of your own, give g-line a command that prints the account:

```json
{ "account_command": ["my-account-tool", "--label"] }
```

g-line runs it when the session starts and every ten minutes after (more often when guard rules
name accounts), with a 5-second limit, and shows its first line on line 2. A leading `account` and a trailing note in parentheses are dropped for display, so
`account you@example.com (via my-accounts)` reads `you@example.com`. With it set:

- an account change shows as `cache cold (account changed)`, because prompt caches are kept per
  organization, and the next turn closes with `cache cold after account change · rebuilt 120k`;
- sessions on the same account share their usage readings, so an idle terminal shows what a
  busy one just spent;
- guard rules can name accounts and groups ([Guard](guard.md)).

Without an `account_command`, g-line can't see a switch, and it never shows an account.

## usage_command

A command of yours, as a list of words, that prints the account's 5-hour and weekly usage as one
line of JSON:

```json
{"five_hour":{"used_percentage":42,"resets_at":"2026-10-23T12:00:00Z"},"seven_day":{"used_percentage":70,"resets_at":"2026-10-27T00:00:00Z"}}
```

g-line runs it about every 2 minutes (5-second limit), only with an `account_command`, so usage
spent in a session on another machine shows here and the guard acts on it. Failures and other
output change nothing. g-line makes no network call itself; whatever the command fetches is its
own doing.

With many sessions open, each runs it. If your command's answer depends only on the account (not on
the directory a session works in, nor its environment), set `"usage_shared": true`: a session that
finds another's run for the same account and command under two minutes old uses that run's line,
and only when there is none does it run the command and leave its line for the others. Sessions
share runs only within one Claude Code configuration directory. `/g-line audit` counts runs it
used this way separately from its own.

The same line may also say how many rate-limit resets the account has banked, if your provider
gives them and your command can read them:

```json
{"seven_day":{"used_percentage":70,"resets_at":"2026-10-27T00:00:00Z"},"banked_resets":{"available":3,"next_expires_at":"2026-12-10T22:00:00Z"}}
```

Line 2 then shows `3 resets banked · next expires in 16d 3h` where there is room (it shortens to
`3 resets banked`, then `3 resets`, and goes before a window loses its timing), highlighted when the
next one expires within three days, and the `/g-line` pane lists it under the usage windows.
`available` is a whole number; `next_expires_at` is optional. With none banked, or without the
key, nothing is shown. g-line only shows the count: it never redeems a reset.

Within one window, the newest reading wins: this session's own (as of its last response),
another session's on the same account, or the command's. Say when each figure was read,
`"observed_at":"2026-10-23T11:42:00Z"`, inside the window's object. Without it the reading's age
is unknown: it shows as `5h last 34% · command age unknown`, and any reading that says when it
was taken wins over it. The time the command ran isn't used in its place: a command that prints
a cached figure would make an old reading look new.

### How old a figure is

Each figure carries where it came from and when. While it's under half an hour old it reads as
usual (`5h 34%`). Older, line 1 keeps the age in every form, down to the narrowest:
`5h last 34% · command 52m old`, `5h last 34% 52m old`, `5h 34% 52m old`. A window that has reset
since its last reading reads `5h reset, awaiting a reading`, not the old percent. An old figure
gives no pace projection, since a rate measured then says nothing about now. In a new session,
Claude Code has your figures before the first response but no time for them: line 1 shows them as
they are (`5h 34%`), and the pane says the time is unknown. The `/g-line` pane
says for each window who read it and at what time (`read 52m ago (10:40) by your usage_command`),
the dashboard says the same as of when the page was written, and the `status` tool (schema 2)
gives each window its `source`, `observed_at`, `age_seconds` and `standing`, with `used_percent`
null unless the figure is current.

Use only grows inside a window, so an old figure can only understate it. The guard acts on it as
on any other: it may hold a prompt the real figure would hold too, never free one the real figure
would hold.

## Let Claude read the figures (opt-in, experimental)

With `claude_reads: true`, g-line registers a tool, `status`, that returns a small JSON
snapshot: context used and the room before auto-compact (when Claude Code reports it), the
usage windows with projected run-out times, and the cache's estimated expiry, each with its
scope. Unknown figures are `null`, and it gives no advice. Its description tells Claude to use
it when you ask, and not to change model, effort or compaction on its own.

The result enters the conversation like any tool result, so it goes to your model provider with
the rest of the conversation. The tool is deferred only where tool search is available.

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
