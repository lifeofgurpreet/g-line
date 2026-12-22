# Guard: your rules for a low usage window

Everything else in g-line only watches. The guard acts, but only on rules you write, and it
says what it did. With no `guard` block in `~/.config/g-line/config.json` it does nothing.

Each rule names how much of a usage window is left (`left`, in percent; the 5-hour window
unless the rule says `"window": "week"`) and one thing to do from then on:

```json
{
  "account_command": ["my-account-tool", "--label"],
  "guard": {
    "rules": [
      { "left": 20, "effort": "medium" },
      { "left": 10, "agents": "sonnet" },
      { "left": 5, "stop": true, "unless_reset_within": "1h" },
      { "left": 10, "stop": true, "end_turn": true, "accounts": ["team@"], "hours": "09:00-17:00 mon-fri", "tz": "Europe/London" }
    ],
    "keep_warm": { "after": "45m", "max": 2, "min_context": "50k", "compact": true }
  }
}
```

Read top to bottom:

1. At 20% left, the conversation runs at effort `medium`.
2. At 10%, new subagents start on Sonnet.
3. At 5%, new prompts stop, unless the window resets within the hour.
4. On a shared account (one whose `account_command` line names `team@`), prompts stop at 10%
   during London office hours, and a turn running then ends too, so teammates keep some of the
   window.

## What a rule can do

- **`effort`** lowers the main conversation's effort, never raises it, and applies from the
  start of a turn to its end. On Opus and Sonnet 5.5 and later (5.6 included), Haiku 5.5, and
  Fable 5.1 and later through the Claude API (an API key or a Claude subscription), Claude
  Code keeps the prompt cache when
  effort changes. Elsewhere (Bedrock, Vertex, Foundry, other models) a change of effort reads
  the whole conversation again, so the guard waits until the cache has gone cold, and line 2
  says `effort medium when cache cold`. The guard never switches the main model, since that
  always rebuilds the cache.
- **`agents`** starts new subagents on that model (`sonnet`, `haiku`, or a model id). It only
  moves an agent to a cheaper model: one already on Haiku stays there, and a fork keeps its
  parent's model. An agent type whose own definition picks its model (a plugin's agent, for
  example) is left alone until g-line has seen what it runs on. Running agents aren't touched.
- **`stop`** refuses a new prompt and says which window, how much is left and when it resets.
  That covers typed prompts and machine-started ones (a `/loop` or schedule waking up, a
  background task's notice). The one notice it lets through is the report of a background
  agent your conversation started, because that work is already done and paid for. A stop never
  stops a tool call. A slash command you type still goes through. The refusal is one line:

  ```text
  g-line held this: sam@example.com has 35% of its 5-hour window left; g-line keeps the last
  40% for its owner. Lifts at 13:00, in 3h 0m. Enter again sends it anyway.
  ```

  Claude Code puts the refused prompt back in the box, so **Enter again sends it anyway** (the
  same prompt, within three minutes; a loop's or schedule's prompt never gets this). A loop's
  prompt held again in the same hold gets just `g-line: still held, lifts about 13:00.`
- **`end_turn`** (with `stop`) also ends a turn that's already running when the rule starts
  during it. The turn ends between steps, before its next request, so every tool call the last
  response asked for has finished. A turn that began with the rule already in force (after
  `/g-line guard once`, a pause, a slash command or an agent's report) runs to its end. You get
  a toast, a notification and `guard: held` on line 2. Claude Code draws no closing line for a
  turn ended this way; type `continue` and press Enter twice to carry on. Without `end_turn`, a
  stop only refuses new prompts, so one long agentic turn can still run a window down.
- **`unless_reset_within`**: the rule waits while the window resets within that time. Times take
  `d`, `h`, `m` and `s` (`3d`, `72h`, `1h30m`); a plain number is minutes. A hold from such a
  rule says it lifts that long before the reset, since that is when the rule lets go: a weekly
  stop with `"unless_reset_within": "72h"` and the reset five days away reads `Lifts at Thu
  12:00, in 2d`.
- **`accounts`**: the rule applies only when the `account_command` line names one of these
  accounts (see [How an account is matched](#how-an-account-is-matched)). With no account
  reading it doesn't apply, and with no `account_command` at all, g-line says so when the
  session starts and in `/g-line guard`.
- **`except_accounts`**: every account except those named (`["me@"]` for every shared
  account). With no account reading it doesn't apply either.
- **`hours`** (`09:00-17:00 mon-fri`, `22:00-06:00`, `9-17 sat,sun`) in **`tz`** (an IANA zone;
  the machine's own when left out).
- **`groups`**: the rule applies to every account in these groups (see [Account groups](#account-groups)).
- **`pace`**: a paced week or 5-hour window instead of `left` (see [Pace](#pace-a-week)).

A rule starts when the window falls to its threshold. It lets go when the window climbs 2
points past it, when the window resets, or when one of its conditions stops holding. A reading
taken before the window's reset counts for nothing. The percentages belong to the account, so
every session using it crosses a threshold at about the same time. With several stops in force,
the reason given is the one that started first, so it stays the same from one prompt to the
next.

A shared account runs out by the week as well as by the hour, so a reserve usually wants a
`"window": "week"` rule too, with no `hours`: a week drained overnight is still drained in the
morning.

**Stop before usage credits.** If your plan has extra usage turned on, Claude Code keeps going
past 100% of a window and bills it as usage credits, and the prompt caches it writes there last
five minutes. A cache written before the window filled keeps its hour. A stop rule near the end keeps you off them: `{ "left": 2, "stop": true }`.

## Letting work through

| Command | Effect |
| --- | --- |
| Enter again | Sends the refused prompt anyway |
| `/g-line guard once` | Lets the next prompt through |
| `/g-line guard pause` | Lets everything through for an hour (or `pause 30m`) in every session on the machine |
| `/g-line guard resume` | Ends the pause |
| `/g-line guard after-reset` | Explicitly schedules the configured resume prompt after a currently full window resets |
| `/g-line guard recover` | Copies a saved held prompt without sending it |
| `/g-line guard off here` | Frees this session (your prompts, effort and agents run as you set them) until `/g-line guard on here` or the session ends |
| `/g-line guard off` | Turns your rules off until `/g-line guard on` |
| `/g-line guard cancel` | Drops a queued prompt or a planned resume |

## Pace a week

A rule that waits until the last 10% and then stops still lets a shared seat run dry by Friday,
because nothing slowed down on the way. A `pace` rule gives the week an allowance that opens up
as the week goes by, and steps in when the account has used more than that:

```json
{ "groups": ["team", "other"], "end_turn": true,
  "pace": { "reserve": 10, "burst": 8, "office": "09:00-18:00 mon-fri", "office_weight": 4, "tz": "Europe/London" } }
```

The week runs from seven days before the weekly reset the engine reports to that reset, so it
follows your plan's own week, not Monday. The allowance is `burst` percent from the first
minute, rising to `100 - reserve` percent by the reset. How fast it rises follows the clock: an
hour of `office` hours counts `office_weight` times an hour outside them. The example's week has
45 office hours and 123 others, 303 weighted hours, so by Monday 09:00 about 15% of the rise is
allowed, and by Friday 18:00 about 95%. Office hours are read in `tz`, daylight saving
included. With no `office`, the allowance rises in a straight line.

When the week's used percent plus `buffer` (2 points of slack for a coarse reading) passes the
allowance, the rule steps down, one step at each of `tiers` points ahead (`[0, 3, 6]`):

1. the conversation runs at `effort` (`medium`);
2. new subagents also run on `agents` (`sonnet`);
3. new prompts stop, and with `end_turn`, a running turn ends between steps.

Inside the `reserve` plus the buffer, it stops whatever the pace. Each step lets go 2 points
after it would have started, so it doesn't flicker, and only in the account and window it began
in. The refusal states the figures:

```text
g-line held this: sam@example.com is ahead of pace: 62% of the week used, 48% allowed by now,
so it lasts for the team. Lifts about Sun 12:00, in 2d 1h.
```

A `pace` rule takes the same `groups`, `accounts`, `except_accounts`, `hours` and
`unless_reset_within` as any other, and no `left`, `effort`, `agents` or `stop` of its own. Its
settings and their defaults:

| Setting | Default | Range |
| --- | --- | --- |
| `reserve` | 10 | 0 to 50 |
| `burst` | 8 | 0 to `100 - reserve` |
| `office` | none (the allowance rises in a straight line) | hours like a rule's |
| `office_weight` | 4 with `office`, 1 without | 0.1 to 20 |
| `tz` | the rule's `tz`, else the machine's zone | an IANA zone |
| `buffer` | 2 | 0 to 20 |
| `tiers` | `[0, 3, 6]` | three rising points, -20 to 50 |
| `effort` | `medium` | a level |
| `agents` | `sonnet` | a model family, or `false` |

With `"agents": false` the guard never changes a model: the second step changes nothing and only
marks the way to the stop.

**Pace a 5-hour window** with `"window": "5h"` on a `pace` rule. The allowance then rises from
`burst` to `100 - reserve` across the five hours before the 5-hour reset, so a seat isn't spent
in its first hour. With `hours`, it paces only then: in office hours a shared seat lasts the
day, and outside them it's yours to spend.

```json
{ "groups": ["team", "other"], "window": "5h", "hours": "09:00-18:00 mon-fri", "tz": "Europe/London",
  "end_turn": true, "pace": { "reserve": 10, "burst": 15, "tiers": [0, 5, 10] } }
```

**The end of the week is for using.** With `"drain": { "within": "48h", "left": 20 }` in
`guard` (or `"drain": true`), when the weekly reset is that close and that much is left, g-line
says so once per account and week, and line 2 reads `use it: 64% of the week left` while nothing
holds the account back. It says nothing for an account a stop holds now, or one an off switch
names (in the switch's hours or not):

```text
team@example.com has 64% of its week left, and it resets at Sun 05:00, in 1d 19h.
It's yours to use: g-line keeps only the last 2%.
```

A floor that loosens near the end pairs with it:

```json
{ "groups": ["team"], "window": "week", "left": 10, "stop": true, "unless_reset_within": "3d" },
{ "groups": ["team"], "window": "week", "left": 2, "stop": true }
```

## Account groups

Rules can name groups of accounts instead of listing accounts, so you bucket your accounts once
and give each bucket its rules. An account belongs to the first group, in the order written,
that names it, and to `other` when it's in none:

```json
"guard": {
  "groups": {
    "mine":   ["me@"],
    "team":   { "accounts": ["team@", "ops@"], "for": "the team" },
    "people": { "accounts": ["sam@"], "for": "its owner" }
  },
  "rules": [
    { "groups": ["team"], "left": 10, "stop": true, "end_turn": true, "hours": "09:00-17:00 mon-fri" },
    { "groups": ["people"], "left": 40, "stop": true, "end_turn": true },
    { "groups": ["team", "people"], "window": "week", "left": 10, "stop": true, "end_turn": true },
    { "groups": ["other"], "left": 15, "stop": true }
  ]
}
```

A group is a list of words, or `{ "accounts": [...], "for": "..." }`, where `for` names who the
reserve is kept for in the refusal (`g-line keeps the last 40% of it for its owner`). Line 2
names the group (`guard: people reserve, 35% 5h left till 13:00`), and the `/g-line` pane lists
the groups with the session's own marked. Change a group's rules and every account in it
follows. A rule or an off switch that names one group can write `"group": "team"` in place of
`"groups": ["team"]`.

### How an account is matched

`accounts`, `except_accounts`, a group's accounts and an off switch's accounts are read against
the account itself: the `account_command` line without a leading `account` and without a
trailing note in brackets, in any case. So `account Team@Example.com (via my-accounts)` is the
account `team@example.com`, and a word in the note picks nothing.

- **A name with an `@` is a whole name.** `team@` matches `team@example.com` and
  `team@other.dev`, but not `steam@example.com` or `myteam@example.com`. `me@` matches
  `me@example.com`, not `acme@example.com`.
- **A whole address matches only itself.** `team@example.com` matches `Team@Example.com`, but
  not `ops-team@example.com` or `team@example.com.au`.
- **A name that starts with `@` is a domain.** `@example.com` matches every account at
  `example.com`, and not one at `example.com.au`.
- **Anything without an `@` is a piece of text** found anywhere in the account, as before:
  `"not logged in"`.

Before 0.29 every name was a piece of text found anywhere in the line, so `me@` also matched
`acme@example.com`, and an off switch for `lab@example.com` also held `collab@example.com`. If a
config counted on that (`team@` meant to cover `myteam@` as well), list each account by its own
name.

## Switch an account off

Some accounts shouldn't be used for a while, whatever their windows say: a shared account a
colleague needs this fortnight, say. `off` switches them off until a time:

```json
"guard": {
  "off": [
    { "accounts": ["team@example.com", "ops@"], "until": "2026-11-16T09:00:00+08:00", "why": "reserved for the team" },
    { "groups": ["people"] }
  ]
}
```

- **Every prompt on a switched-off account is held,** with or without a usage reading, from the
  moment the config loads. A running turn ends at its next step unless the entry says
  `"end_turn": false`.
- **`until`** is a time with its zone. Past it the switch is off by itself; without one it stays
  until you remove the entry. **`why`** is said in the refusal and on line 2.
- **It says so:** `g-line held this: team@example.com is switched off: reserved for the team. It
  comes back on 16 Nov 09:00.` Line 2 reads `guard: account off till 16 Nov`, and
  `/g-line guard why` lists each switch and whether it's in force.
- **Nothing is spent on it:** keep-warm neither re-reads nor compacts a switched-off account, and
  a held prompt isn't queued.
- **You can still get past it:** Enter again sends the prompt anyway, as with any hold.

An entry names `accounts` or `groups` (never every account). Over any threshold rule, the switch
is the reason given.

### Off for some hours of some days

A switch can also start later, and hold only in certain hours: an account kept for a colleague
on weekday afternoons this week. Those entries go in `windows`:

```json
"guard": {
  "windows": [
    { "accounts": ["team@example.com"],
      "from": "2026-11-30T00:00:00+08:00", "until": "2026-12-05T00:00:00+08:00",
      "hours": "14:00-18:00 mon-fri", "tz": "Asia/Kuala_Lumpur",
      "why": "kept for the programme team", "end_turn": false }
  ]
}
```

- **`from`** is when it starts (without one: now). **`until`** is when it ends for good.
- **`hours`** are the hours of the week it holds in, written like a rule's hours
  (`"22:00-06:00 mon-thu"` runs past midnight and belongs to the day it starts on), in the zone
  **`tz`** names. The start of the hours is in; the end is out.
- **The zone is the entry's, not the machine's.** A window written for Kuala Lumpur afternoons
  holds at the same moment on a box in Berlin, and follows that zone's clock changes.
- **It works offline.** The window is in your config, and g-line reads the clock: once a box
  has the entry it needs nothing else to start and stop on time.
- **It says when it lets go:** the refusal reads `It comes back on 30 Nov 18:00` (in your own
  time), line 2 reads `guard: account off till 18:00`, and `/g-line guard why` says for each
  window whether it is in force, not started yet, outside its hours, or past.
- **`"end_turn": false`** lets a turn that is running when the window opens finish; the next
  prompt is held. Without it the turn ends at its next step, as with any switch.

`off` reads `from`, `hours` and `tz` the same way. Use `windows` for them when a config is shared
with machines on an older g-line: a version before 0.28 ignores those three keys, so the same
entry in `off` would hold the account at once and all day there. In `windows` an older version
holds nothing.

## Queue a held prompt

With `"queue": true` in `guard`, g-line keeps a refused prompt and sends it itself as soon as the
guard lets go: when the window resets, or when a rule's hours end. The refusal says when (`g-line
will send it when the guard lets it through, about 08:21`), line 2 adds `1 queued`, and
`/g-line guard cancel` keeps it from going.

If the prompt cache would lapse before then, g-line re-reads it once, a few minutes before it
would, so the prompt lands on a warm cache. It does this at most twice, and only with room left
in the window; a window that's used up can't be read from. The refusal promises `cache kept
warm` only when two such re-reads can reach the time the hold lifts (about an hour and fifty
minutes past the cache's own end); for a longer hold, a weekly one say, it says the cache will
be cold by then. These re-reads keep to keep-warm's own limits as well (`per_hour`, `min_left`,
one session per account at a time) and count toward them, whether or not keep-warm is on.
Enter again still sends the prompt straight away. A prompt you type that goes through,
`/clear`, or an account change drops the queued one. If the stop it was held by lifts while
another still holds (the 5-hour window resets, the week is still at its stop), it waits on and
goes when the guard lets go. `/g-line guard once` and Enter again each apply to the account and
window the prompt was held in, and lapse if either has changed.

The prompt goes as your own words, exactly as typed, not as a message from g-line. It stays
queued until Claude Code takes it; if Claude Code refuses it, or the account changes, it goes
back into your prompt box when that's empty (it never replaces what's there), otherwise onto
your clipboard, and a toast says which. It's sent only while no turn runs, and a toast says what
became of it. g-line doesn't clear your own copy from the box after sending; the toast says it's
still there. A prompt you type that goes through replaces the held one; a new prompt that can't
be queued (below) puts the held one on your clipboard rather than leaving it to go later. A prompt with a pasted image or file, or an `@file`
mention, isn't queued, since a plugin can send text only: a toast says to send it when the hold
lifts. If the hold turns into an account switched off, the prompt goes back into your box.

A held prompt and a planned resume outlive a reload of g-line's code (an update, or an edit while
you develop it): the host keeps them for the conversation, and the new load picks them up. One
that was being handed to Claude Code at the moment of the reload may have gone, so it isn't sent a
second time: delivery is uncertain; check before resending. Old plans without a recorded identity
and ownership are not sent automatically.
Neither is ever carried into another conversation.

## Keep-warm

Keep-warm reads an idle conversation's prompt cache again before its hour runs out, so your next
prompt doesn't pay to rebuild it. Claude Code sends the conversation again with one short
question and no tools (`$.model.fork`); nothing is added to the conversation. The re-read
counts toward your usage like any cached read. `"keep_warm": true` takes the defaults. Its
limits:

- The first re-read of an idle stretch runs after `after` idle (45 minutes by default, 10 to
  55), plus up to 3 minutes so sessions that went quiet together don't all run at once. That
  puts it before Claude Code's own idle compaction, so keep-warm can hold that off. Each later
  re-read only has to beat the cache's lapse, so it waits until a few minutes before the hour is
  up (about 52 to 55 minutes after the last one): every re-read buys close to a whole hour, and
  three of them keep a conversation warm about a quarter of an hour longer than at 45-minute
  steps.
- `"sessions": "last"` (the default) keeps only the session you last typed in on each account;
  `"all"` keeps every idle one. One session per account re-reads at a time: it holds a lock file
  in `~/.cache/g-line/lease/` while it does. That's your own home as the system names it, even
  where a launcher gives each Claude Code profile a `HOME` of its own, so profiles on one account
  share the lock and the hourly count kept beside it (`<lock>.hour`). A lock left by a session that died is taken over
  by whichever session first makes the break lock beside it (`<lock>.break`, good for ten
  seconds). When the lock can't be read, nobody re-reads, and `/g-line guard why` says so.
- It runs at most `max` times per idle stretch (2 by default, 6 at most), and `per_hour` times
  an hour per account across the machine's sessions (6), checked again once the lock is held.
  Every answered re-read counts toward that and goes into the day's ledger, including one that
  found the cache gone and wrote it again; line 2's `kept warm` cost is what the kept ones cost.
  A cost that overlapped a turn you started is left out (that turn's receipt has it). The
  fallback compaction's cost goes into the day's ledger and its toast.
- It doesn't re-read a conversation that is close to Claude Code's automatic compaction (80% or
  more of the size at which Claude Code compacts it, when g-line knows that size): such a
  conversation is summarised within a few turns anyway, so keeping all of it warm buys little.
  Nothing is deferred for it either, so Claude Code's idle compaction takes it while its cache
  is warm, and g-line's fallback compaction does if Claude Code's doesn't. A cold turn's
  receipt reads `close to compacting anyway`. `"near_full": false` under `keep_warm` keeps such
  a conversation warm like any other, and with `"compact": false` the rule never applies, since
  nothing would compact it.
- It needs a cache of at least `min_context` (50k), an hour-long cache, and `min_left` percent of
  the 5-hour window left (20). A window that has reset since its last reading counts as full,
  and no reading yet (or an account without a 5-hour window) doesn't hold it back. Past your
  plan's limit, on usage credits, Claude Code uses five-minute caches, so it stops there. Only
  the 5-hour and weekly windows decide that: a spent extra-usage cap leaves plan requests on
  hour-long caches, and a window that has reset since its 100% reading is a fresh one.
- While a stop is in force, it keeps re-reading if the stop lifts within the re-reads it has
  left (`max` of them, about an hour each), and stands aside for a longer hold. A guard pause or
  `off here` lets your prompts through and leaves keep-warm running, since it holds nothing
  back; `/g-line guard off` stops it too.
- It skips a cache the conversation no longer has: after a compaction, a `/clear`, a model
  change or an account change.
- Keep-warm works on top of Claude Code's own compaction, never in its place, in three stages:
  1. **Keep warm first.** While keep-warm holds a conversation's cache (it re-read it this idle
     stretch and has re-reads left), Claude Code's idle compaction waits. Claude Code compacts
     conversations of 200k tokens and up on its own about 54 minutes into an idle stretch
     (`idleCompaction`, on accounts where Anthropic has turned it on); that would only throw the
     warm cache away. g-line defers it through a `PreCompact` command in its `hooks.json`
     (Claude Code's own extension point, which still runs where a managed plugin passes the
     `session.compact` event over user plugins). It writes `~/.cache/g-line/hold/<session>` while it holds the cache,
     and the command defers only Claude Code's automatic compaction of the main conversation
     while that file says so. It says so once (`◆ Claude Code's idle compaction deferred ·
     keep-warm holds the cache (kept warm 1/3)`), and line 2 reads `kept warm 1/3`. Your own
     `/compact`, and Claude Code's compaction when the context fills during a turn, are never
     deferred. Claude Code's idle compaction is never switched off: leave `idleCompaction` on.
  2. **Then Claude Code.** When the re-reads run out (`max`, `per_hour`, `min_left`, or a stop
     held longer than keep-warm can bridge), nothing is deferred any more. If Claude Code's own
     idle compaction can still come (an hour-long cache of its size, an account not known to go
     without it, its point not yet passed), keep-warm waits for it: line 2 reads `handed to
     Claude Code`. When it compacts, line 2 shows `compacted by Claude Code, next turn caches
     14k` and a toast says `◆ context compacted by Claude Code while idle · 250k → 14k`. g-line
     sees that compaction through a `PostCompact` command (it leaves
     `~/.cache/g-line/compacted/<session>.json`) and through Claude Code's context figure,
     which drops with no request since.
  3. **Then g-line, as the fallback.** Where Claude Code doesn't compact it (its one try in an
     idle stretch was deferred in stage 1, the conversation is under its size, or the account
     has no idle compaction), keep-warm compacts the idle conversation itself instead of letting
     the cache go cold: once per idle stretch, at the time a re-read would have run, through
     Claude Code's own compaction (the call `/compact` makes), while the cache it reads is still
     warm. Your next prompt then sends the summary, not the whole conversation rebuilt. It says
     so in a toast (`◆ idle conversation compacted before its cache lapsed · 250k → 20k ·
     keep-warm out of re-reads`) and line 2 reads `compacted by g-line`. It doesn't when the
     5-hour window is spent, since the compaction is a request too. A stretch in which keep-warm
     held Claude Code's compaction off always gets this fallback, however its re-reads end: you
     typed in another session (`"sessions": "last"`), another session's re-read on the account
     outlasted this one's chance, or the re-reads kept failing. Only Esc, a model or account
     change, or a switched-off account leaves the cache to lapse.
- Claude Code tries its idle compaction once per idle stretch, about 54 minutes after your last
  turn, and on 2.1.317 doesn't try again after a deferral until your next turn: a re-read
  doesn't restart its clock. So a conversation keep-warm held past that point is compacted by
  g-line's fallback when the re-reads run out, and one keep-warm let go of before it is
  Claude Code's.
- `"compact": false` neither defers nor compacts: the cache lapses when the re-reads run out.
  With it, keep-warm stands aside for a conversation Claude Code will compact on its own when
  idle (at 200k tokens and up by default), since a re-read would be spent for nothing.
- Claude Code turns idle compaction on per account, so g-line counts on it once a session on the
  same account has been seen compacting while idle in the last 14 days, and until then waits
  for its point anyway before falling back. A conversation emptied while idle, or shrunk after
  you typed `/clear`, `/compact`, `/rewind` or `/resume`, is yours, not idle compaction, and
  isn't counted. A sighting on one account says nothing about another on the same machine. If
  a big conversation then sits idle a full hour and its cache lapses with nothing compacting
  it, the sighting is dropped, with a toast saying so.
- A resumed conversation waits for its first request: before it, Claude Code has nothing to send
  again.

The first re-read of an idle stretch is a toast (`◆ cache kept warm · 182k re-read after 46m
idle · $0.04`), and line 2 shows `kept warm 2/3 · $0.08` (re-reads made of `max`) until your next turn. The cost comes
from the session's own ledger before and after the re-read, and is left out when something
else was running then. The pane's day line adds `kept warm 3× ($0.12)`.

A re-read that gets no answer at all (an API error, an empty reply) says nothing about the
cache, so it's tried again on the next beats, up to three times a stretch. A re-read that reads
nothing, or writes a tenth or more of what it reads, found no cache: that ends the stretch. So
does a next turn that rebuilds the cache anyway, unless a model or account change explains it.
The second time in a session the kept cache turns out gone, keep-warm turns itself off for that
session and says so (`◆ keep-warm off in this session · twice the kept cache was gone`). In one
test session on Claude Code 2.1.305 the fork read only the cached tools and system prompt, not
the conversation. Pressing Esc ends that idle stretch for keep-warm.

When a cache goes cold anyway, the turn's receipt says why keep-warm didn't keep it, from what it
saw while you were away: `cache cold · rebuilt 412k · 5h window low`, `out of re-reads`,
`left to idle compaction`, `handed to Claude Code`, `keep-warm stopped here`, or `the machine slept` (no beat reached
keep-warm for over ten minutes: a laptop asleep, a stalled process). The dashboard's history
counts the week's cold rebuilds by those reasons.

## Resume after a limit

When a turn ends on an error while a usage window reads full, g-line says the window reads
full, with the reset on your clock. Claude Code's generic turn error
doesn't say whether a usage limit caused it, so g-line never plans a prompt from that error alone.
With `"resume": true` in `guard` (off by default), type `/g-line guard after-reset` to
plan one prompt, `continue` (or your `"resume": { "text": "...", "jitter": "5m" }`), for just
after the reset plus up to 5 random minutes, so sessions don't all start at once. You get a
notification, line 2 reads `resumes 14:17`, and `/g-line guard cancel` drops it.

One session per account holds the plan (a lock file in `~/.cache/g-line/lease/`); the others say so and
wait for you. A prompt you type before the reset, a `/clear`, or the session ending drops the
plan. At the reset nothing is sent while the guard is off or paused or a turn is running, or
if the plan has expired, its lease has changed, or the account cannot be confirmed. The scheduled
text is the text you confirmed, not whatever the configuration says later. The prompt reaches
Claude as a message from the g-line plugin. g-line writes
no handoff file.

## Seeing what it does

- A toast when a rule starts or stops.
- Line 2 says what's in force: `guard: effort medium, agents sonnet`, `guard: stopped, 4% 5h
  left`, `guard paused 52m`. The model shows the effort you set next to the one that ran (`Opus
  5.5 xhigh→medium by guard`, in amber).
- A turn the guard changed says so on its closing line (`guard: effort medium, 1 agent on a
  cheaper model`).
- `/g-line guard` says what's in force; `/g-line guard why` adds the figures behind it: the
  weekly and 5-hour readings, this account's group, each rule's state (for a pace rule, the used
  percent against what's allowed now and which step is in force), and about when the hold lifts.
  The `/g-line` pane shows every rule as written.

When a model other than the one asked for answers a request (Claude Code fell back), the turn's
closing line says `answered by Sonnet 5.5`, guard or not.

![A real session under a simulated low window: a turn that started a background agent closes with "guard: effort low, 1 agent on a cheaper model"; the agent's report still reaches Claude; the next typed prompt is refused with "g-line guard stopped this prompt: 4% of the 5-hour window left (simulated; your rule: stop at 5%)", its reset time and the way past; line 2 reads "guard: stopped, 4% 5h left (sim)"](guard.png)

## Try your rules without spending anything

`/g-line guard simulate 5h 96` (or `week 90`) makes the guard act as if that much of the window
were used, for 15 minutes or until `/g-line guard simulate off`. Line 2 marks it `(sim)`, a
refusal says `simulated`, and only the guard sees the made-up reading.

With no usage readings at all (an API key, a cloud provider, or `claude -p` before its first
request), the rules can't act: `/g-line guard` says so, and a headless run logs it once.

## Changing the rules

Every rule lives in `~/.config/g-line/config.json` under `guard`. Edit it and running sessions
follow within 15 seconds while active or a minute while settled and idle. An idle session also
checks for edits before applying guard rules to a new prompt. A mistake is named in a toast,
and only rules that were read successfully apply.

- `"on": false` in the `guard` block keeps the rules written but switched off, as
  `/g-line guard off` does.
- `"guard": false` (or `true`) in place of the block switches off (or back on) the rules another
  config file wrote, without repeating them; `/g-line guard off` and `on` write just that.
- `/g-line guard pause` takes a time up to a day (`pause 30m`, `pause 8h`); an hour if none.
- `resume.jitter` is up to 30 minutes (5 by default); a larger one counts as 30.

## Usage from other machines

The guard acts on the usage windows the engine reports to this session. To act on usage spent
on the same account elsewhere, give g-line a `usage_command`: a command of yours that prints the
account's 5-hour and weekly usage as one line of JSON. See
[Configuration](configuration.md#usage_command).
