# Security

g-line runs inside Claude Code with your permissions. It runs only the commands listed here,
makes a network request only when Pulse is on, and writes only under `~/.cache`, in Claude Code's
plugin store, and one line to Claude Code's session environment file. The README's
[Privacy and what it runs](README.md#privacy-and-what-it-runs) says the same.

## What it runs

- your own `account_command`, `usage_command` and `notices_command`, only if you set them;
- `git status`, only with `git` on (`git: true`, or a layout that names it) or while the pane is
  open;
- `readlink /etc/localtime`, every five minutes, for the machine's time zone;
- `uname -s`, to know how to open a link;
- `open` or `xdg-open`, only when you open a link or the dashboard;
- `rm -f` and `find` with `-delete`, on g-line's own files under `~/.cache/g-line` and
  `~/.cache/glanceline/live`;
- the three shell commands in `hooks/hooks.json`: SessionStart writes
  `~/.cache/g-line/resume/` for a resumed conversation (and adds `unset FORCE_HYPERLINK` to
  Claude Code's session environment file), PreCompact reads `~/.cache/g-line/hold/`, and
  PostCompact writes `~/.cache/g-line/compacted/`.

## What it writes

- `~/.cache/g-line/state/<session>.json`, only with `export_state`;
- `~/.cache/glanceline/live/<session>`, a one-line timestamp;
- `~/.cache/g-line/hold/<session>`, only while keep-warm holds a cache;
- `~/.cache/g-line/resume/` and `~/.cache/g-line/compacted/`, the notes of the hook commands;
- `~/.cache/g-line/dashboard.html`, when you ask for the dashboard;
- numbers and your choices in Claude Code's plugin store;
- one line, `unset FORCE_HYPERLINK`, in Claude Code's session environment file at each start.

## What it sends

One network request: Pulse's static file from `raw.githubusercontent.com`, only with Pulse on.

## Reporting a vulnerability

Please report security problems privately, through GitHub's
[private vulnerability reporting](https://github.com/lifeofgurpreet/g-line/security/advisories/new),
not in a public issue. Include the g-line and Claude Code versions and the steps to reproduce.
You'll get a reply within a week.

Examples of what counts:

- text from the Pulse feed or any other input reaching your terminal as escape sequences;
- g-line running a command or sending data the README doesn't describe;
- an account, path or other private detail showing where the README says it doesn't.

## Supported versions

Fixes go into the latest release. Update with `claude plugin update g-line`, or from `/plugin`.
