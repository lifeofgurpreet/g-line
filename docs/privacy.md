# What g-line reads, keeps, runs and sends

- **Reads:** the figures Claude Code hands every mod (usage, turns, tool calls and whether they
  succeeded, subagents, compactions, and each response's own cache-lifetime figures), and the
  machine's time zone. It doesn't read the transcript file.
- **Keeps:** per session per day, numbers only (cost at API prices, turns, tool calls, cold
  rebuilds, keep-warm re-reads, agents) in Claude Code's plugin store, deleted after 35 days;
  your choices made with `/g-line`; when you last opened the news reader; with Pulse on, the
  last feed and which headlines it showed today; and, with `roster` on (the default), each
  running session's heartbeat (state, context, cache, model, and the `account_command` line only
  if you set one), cleared when the session ends.
- **Runs:** your own `account_command`, `usage_command` and `notices_command`, only if you set
  them; `git status` only with `git` on (`git: true`, or a layout that names it) or while the pane
  is open; `readlink /etc/localtime`, every five minutes, for the machine's time zone; `uname -s`,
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
