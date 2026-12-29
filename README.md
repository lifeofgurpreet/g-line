# g-line

**A receipt on every Claude Code turn.** g-line writes what a turn cost, what the prompt cache did
and what failed on the turn's own closing line. Under the prompt it keeps the cache's countdown
and says when your usage windows run out.

**[Play with it in your browser](https://gline.lifeofgurpreet.com)**: the page's terminal is drawn by
g-line's own code, with a made-up session.

To install, type at the prompt of Claude Code 2.1.293 or later:

```text
/plugin install g-line --marketplace lifeofgurpreet/g-line
```

Answer `y` to add the marketplace. It starts at once, with no restart.
`/plugin uninstall g-line` removes it.

![A real Claude Code session, sped up. The cache has gone cold after an hour away, and a one-line edit closes with "cache cold · rebuilt 81k · keep-warm not set · API $0.71". Under the prompt "cache warm ~59m (109k)" then counts down for an hour until it reads "cache cold, next turn rebuilds 109k"](docs/demo.gif)

A real session, sped up. After an hour away, a one-line edit cost $0.71 at API prices, because the cache had
gone cold. Under the prompt the countdown starts again.

## What it answers

- **Why did that turn cost so much?** An ordinary turn closes with `API $0.14 · cache read 88%`. An
  unusual one leads with the reason: `cache cold · rebuilt 155k`, `+86k context`,
  `3 failed Bash calls`, `compacted 182k → 31k`. It stays in your scrollback, beside the turn.
- **Is my cache still warm?** `cache warm ~41m (180k)` counts down under the prompt, and a
  notification comes five minutes before an hour-long cache goes cold.
- **Will I run out before Friday?** `wk full in ~1d 4h, back Fri 16:00`: when each usage window
  fills at your present pace, and when it comes back.
- **Which agent is waiting for me?** `2 others · 1 waiting` counts the other sessions on this
  machine. `/g-line` opens a pane that lists them.

[Reading g-line](docs/reading.md) explains every figure, the pane, and how the lines fit a narrow
terminal.

## More, when you want it

| | |
| --- | --- |
| [Guard](docs/guard.md) | Rules you write for a low usage window: lower the effort, start new subagents on a cheaper model, or hold new prompts. With no rules it does nothing |
| [Keep-warm](docs/guard.md#keep-warm) | Re-reads an idle conversation's cache before its hour runs out, and shows what each re-read cost |
| [Dashboard](docs/dashboard.md) | `/g-line dashboard` opens a local page: usage windows, sessions, two weeks of cost and rebuilds ([a sample](https://gline.lifeofgurpreet.com/dashboard)) |
| [Pulse](docs/pulse.md) | AI headlines on a dim row under the prompt |
| [Notices](docs/notices.md) | Heads-ups from a command of your own |
| [Configuration](docs/configuration.md) | Every setting. `/g-line settings` changes most of them with one key |

Guard, keep-warm, Pulse and notices are off until you turn them on.

## Privacy and what it runs

g-line works from the figures Claude Code hands every mod. It doesn't read the transcript file. What it
keeps stays on your machine: per-day totals for 35 days, your settings, and a heartbeat for each running
session.

It sends nothing unless you turn something on. Pulse fetches one static file of headlines.
`claude_reads` puts a snapshot of the figures into your conversation. Keep-warm has Claude Code send your
conversation again to re-read its cache. `guard` can send a prompt it held, or one "continue" after a limit
resets. Commands you configure yourself do whatever you wrote them to do.

[Every file it writes and command it runs](docs/privacy.md) is listed there, and `/g-line audit` shows
what it did in your session.

## Why a mod, and how it compares

A `statusLine` command prints in one area under the prompt. A mod runs inside Claude Code and can
write on each turn's own closing line, which is where a receipt belongs. claude-hud, ccstatusline,
claude-powerline and ccusage are good at other things:
[the comparison](https://gline.lifeofgurpreet.com/#compare) says which to pick for what. If you already
have a status line, it stays, and g-line's lines go under it. Set `lines` to `receipts` to add only the
receipts.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). [AGENTS.md](AGENTS.md)
has the rules g-line stands on and a map of the code. The terminal pictures are real captures.
Coming from glanceline? [Switch in two commands](docs/configuration.md#upgrading-from-glanceline).

g-line is an independent project. It isn't made or endorsed by Anthropic.

[MIT](LICENSE)
