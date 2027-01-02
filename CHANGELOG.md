# Changelog

## 0.34.5 (2027-01-02): plainer words

- **The guard's line reads straight through**: `guard: held till 13:00, 4% of 5h left`. It used to say
  `guard: held, 4% 5h left till 13:00`.
- **The card's and the pane's total for the day take in everything the session has spent**, a `/compact` or an agent
  between turns included. The session could show more than the whole day.
- The pane says where Claude Code compacts when that is a smaller window than the model's:
  `What fills the context (~84k, compacts before 400k)`. It said `84k of 400k` beside a percentage of a million.
- The dashboard's two-week chart names the price of its dearest day, so the other bars have a scale.
- [The page](https://gline.lifeofgurpreet.com): on a phone only the last rows of the terminal stay in view while you
  use the switches, and a figure you press is explained under it. Keep-warm's switch has its own "Go to lunch".

## 0.34.4 (2027-01-02): one rebuild, not one rebuilds

- The pane counts one cold cache as `1 cold-cache rebuild`.
- The settings pane's first line fits a narrow terminal whole.
- New pictures in the README and on [the page](https://gline.lifeofgurpreet.com): an hour away in a real session, the
  pane and the settings, each from this version, with narrow ones for a phone.
- The page opens in terms of your limits: one small question after 70 minutes away took 3% of the 5-hour limit, the
  bigger job before it under 1%. It answers "how do I stop hitting my weekly limit?", and its clocks agree.

## 0.34.3 (2027-01-02): no half figures

- **The one-line layout never ends in half a figure.** With very little room after Claude Code's own hint it drew
  `cache…`, which says nothing. It now shows the most important figure that fits whole: `wk 68%!`.
- The README and [the page](https://gline.lifeofgurpreet.com) say how a team installs it from one repository.
- The page opens 70 minutes after a turn and runs one small question, so that both receipts stand under each other:
  $0.18 for a whole job, $1.23 for the question. Its real screenshots are large and picked by name, it says when your
  terminal is too narrow for a whole receipt, and every switch that shows nothing yet says what it waits for.

## 0.34.2 (2027-01-02): the lines hold still

- **The figures stay put while a turn runs.** In a narrow terminal a window's percent hopped up to line 1 as each turn
  started and back as it ended, away from its own reset time.
- **A turn on another model says so**: `model changed · rebuilt 147k`. It used to read `cache write 147k`, with no word
  of why the conversation was written again.
- **A price far above your recent turns is coloured**, like the `10x recent` beside it, so it stands out in a narrow
  terminal too, where those words have no room.
- An old reading's age is set off from its reset: `5h last 33% · 57m old, resets in 1h 49m`.
- The dashboard's table fits a phone. Its last columns used to run off the edge with nothing to say so.
- [The page](https://gline.lifeofgurpreet.com) opens on a turn that cost ten times the usual and says why. It explains
  every part of a receipt, and on a phone each question shows its answer first, with the rest one tap away.

## 0.34.1 (2027-01-02): the price stays on the receipt

- **An unusual turn keeps its price at every width.** A narrow terminal said `3 edits failed` or
  `compacted 388k → 41k` and left out what the turn cost. It now shortens the reason and keeps both:
  `3 failed · API $0.27`, `compacted · $0.88`.
- The settings pane's first line fits its room. It used to be cut off before it said what `•` means.
- [The page](https://gline.lifeofgurpreet.com) keeps its terminal in view while you use the switches, says what each
  switch does, and answers questions typed at its prompt.

## 0.34.0 (2027-01-02): nothing falls off the line

- **A session that waits on you can say which one it is.** Turn on `roster_names` (`m` in the settings, or
  `/g-line set names on`) and line 2 reads `2 others · harbour waiting`, by the folder each session runs in. The
  pane and the dashboard name them too. It's off by default, and no name is kept while it's off.
- **`1 waiting` stays at every width.** A narrow terminal could drop it.
- **What line 2 has no room for goes to the end of line 1.** Agents, the branch, today's spend and the other sessions
  used to disappear at some widths while line 1 had room to spare.
- **A cold turn keeps its reason at 55 columns**: `cache cold · $1.39`, where it used to say only `API $1.39`.
- **Today's total counts background agents.** What they spent after the turn had ended was left out of `today`, the
  share card and the dashboard. So was a `/compact` between turns.
- **`/g-line guard why` opens at the guard's reasons** instead of at the top of the whole pane.
- Small ones: `1 notice` and `1 turn`, and no stray dot before the receipt while background agents run.
- New pictures of agents at work and of the share card in the README.

## 0.33.9 (2027-01-02): your branch is back in the pane

- **The `/g-line` pane shows your branch again**, whether or not `git` is on. 0.33.8 had taken it out. The
  lines still show it only with `git` on. `git status` runs when you open the pane, and between turns only with `git` on.
- **A new `account_command` shows at once.** Written into config.json during a session, it used to wait for the
  next turn. Take it out and the account leaves the lines at once too.
- **`/g-line audit` has the right time for what ran at the start of a session.** It read `last Thu 00:00`.
- The README has its whole guide and its comparison back, checked again against today's versions of the others.
- [The page](https://gline.lifeofgurpreet.com) now runs g-line itself: type at its prompt, flip every switch, pick a
  model and a theme, set up guard rules, and watch three sessions hear each other.

## 0.33.8 (2026-12-29): what you meet first

- **A cold turn says what it cost in any terminal.** Its receipt used to vanish under about 80
  columns, because the cause, the size and the reason were one piece. Now the reason goes first
  (`keep-warm not set`), then `rebuilt 155k`, and the price goes last: `cache cold · API $1.39` fits
  60 columns, and `API $1.39` fits 50.
- **A new session no longer opens with "age unknown".** Before Claude's first answer, line 1 read
  `5h 9% · age unknown · wk 52% · age unknown`. It now reads `5h 9% · wk 52%`. A figure that is old
  still says how old it is.
- **Line 1 never cuts a figure.** Around 60 columns its last one could read `wk 68…`. It now moves
  to line 2 whole.
- **The warning before the cache goes cold fits its toast**, so you see what happens if you don't
  reply: `Prompt cache (109k) goes cold in 5m. Reply before then, or the next turn rebuilds it.`
- **The `/g-line` pane shows your branch only with `git` on**, as line 2 does, and runs `git status`
  only then.
- **The pane's top row wraps** where it doesn't fit, instead of drawing its last button over the
  edge.
- **A day that cost nothing reads `$0`** on the dashboard, not `<$0.01`.
- Pulse's feed drops access tokens and tracking from the links it collects.
- The plugin has an icon.

## 0.33.7 (2026-12-11): fewer writes for idle roster entries

Unchanged idle roster entries are refreshed about once a minute, including in
sessions that still check every 15 seconds. State changes still publish as they
happen.

## 0.33.6 (2026-12-11): return to idle after a receipt error

A turn whose receipt could not be built still clears its working marker and
returns to the idle heartbeat once the session settles.

## 0.33.5 (2026-12-11): fewer Pulse checks between headlines

When every other headline is resting, Pulse holds the current one and skips
shared-store reads until another headline can show. Refreshing the feed can
bring a new headline in sooner.

## 0.33.4 (2026-12-11): a quieter idle heartbeat

Settled idle sessions refresh shared state once a minute. The 15-second heartbeat
resumes as soon as a turn or background agent starts, and stays active for held
prompts, keep-warm work and sessions that use a status line command. Roster entries
stay visible between the slower heartbeats.

## 0.33.3 (2026-12-10): one store read per heartbeat

The heartbeat reads one snapshot of g-line's shared store. Roster, shared usage
and settings lookups reuse it, so the number of sessions on the machine no longer
multiplies the reads each idle session makes. Claude Code still handles writes.

Maintenance removes stale roster entries and shared usage rows while keeping current
usage windows. The spend ledger keeps the dashboard's full 14-day history and
clears older session entries.

## 0.33.2 (2026-12-10): an idle session costs less

Claude Code checks every file write, file read and settings read a mod makes, and an idle
session made several on every 15-second beat, all day. Nothing you see changes, and neither
does the guard. On a busy 18-core Linux machine, two fresh idle sessions side by side used
10.4% of a CPU on 0.33.1 and 6.5% on 0.33.2 (wakeups 238 and 132 a second; about 4% with g-line off).

- **No live marker without a status line.** g-line wrote the timestamp under
  `~/.cache/glanceline/live/` on every beat. Only a `statusLine` command reads it, and with
  none set in Claude Code's settings it is no longer written. g-line checks the settings each
  minute. When it can't read them, it writes the marker as before.
- **The state file is written when a figure changes.** With `export_state` on, every beat
  rewrote the same figures with a new `updatedAt`. Now the file is written on the next beat
  after a figure changes. An unchanged file is still rewritten every five minutes, so a bar
  can tell it is current.
- **The roster entry, when unchanged, every 30 seconds.** Every beat rewrote the store file
  that all sessions on the machine share. Others still see the session as live: an entry
  only goes stale for them after 60 seconds.
- **Claude Code's settings, read at most once a minute.** While a session held a cache,
  keep-warm read them on every beat. If you edit a settings file mid-session, g-line now sees
  the change within a minute. The guard's rules in `config.json`, and the account's
  idle-compaction sighting that times keep-warm, are still read on every beat.

## 0.33.1 (2026-12-07): old and new sessions share one keep-warm limit

- **A session still on 0.32 sees the re-reads a 0.33 session made.** 0.33 counts each
  hour in its own file, and 0.32 reads only the older count beside the lock file. Each
  claim is now written to both, so while sessions started before the upgrade are still
  running, the two versions don't each fill the account's hourly limit. Writing the older
  count is best effort: if it fails, the claim still stands.

## 0.33.0 (2026-12-07): a held prompt goes only once, and an account keeps its own readings

- **Cancel really cancels a held prompt.** Before it goes, g-line claims its exact saved ID
  with Claude Code's conditional state write. A cancelled or replaced ID cannot be sent.
  A claim that couldn't be saved goes nowhere. If the send was already in progress when
  g-line reloaded, delivery is uncertain; check before resending. `/g-line guard recover`
  retrieves saved text without sending it.
- **A planned prompt keeps its words and its owner.** Claude Code's generic error doesn't
  say a limit stopped the turn. With resume configured, use `/g-line guard after-reset`
  to schedule one prompt explicitly. The plan expires, and it won't send on a different
  account, under another session's lease, or into a different conversation.
- **Readings belong to the account that was observed.** A switch clears the old windows;
  a command or sharing read that started before the switch cannot install its result
  in the new account's figures. Each session load writes its own sharing row, so a
  delayed writer cannot overwrite another session's newer observation.
- **A live window wins over an expired or missing reset.** A reset near the old clock
  time doesn't make an expired window live again. An old full reading says how old it is.
- **Keep-warm's hourly reservation is a short kernel-locked transaction.** Each request
  has its own ownership token and each hour its own counter. When the shared home,
  lease or count cannot be read, no re-read is sent. A fork that answers after its
  deadline is kept for the ledger even when it settles during cleanup.

## 0.32.0 (2026-12-02): see everything g-line did, and fewer processes while you're away

- **`/g-line audit` lists what g-line itself did in this session.** You can also press `a` in the pane.
  Every request it made and every prompt it sent is listed one by one, with what came of it:
  - a keep-warm re-read: `kept warm, 211k re-read · $0.12`;
  - the fallback compaction;
  - your held prompt;
  - the "continue" after a reset.

  Everything else it started is counted by purpose: `git status · 40×`,
  `your usage_command · 12×`, the lock files, the hold file, the Pulse fetch (its only network
  request). It also says what it can't see: what your own commands do inside, and the command hooks
  Claude Code runs for it. It never shows a prompt's text, nor an engine's refusal, which can quote one.
- **Idle sessions check the branch every two minutes instead of every 30 seconds.** With 30 sessions
  open that was 3,600 `git status` runs an hour. A working session still checks every 30 seconds, and
  the end of a turn reads it at once.
- **`usage_shared`: one `usage_command` run per account, shared.** With it on, a session that finds
  another's run of the same command for the same account, under two minutes old, uses it. Only when
  there is none does it run the command, and it leaves the result for the others. It's opt-in,
  because a command whose answer depends on where it runs mustn't stand in for another session's.
  See `docs/configuration.md`.

## 0.31.0 (2026-12-02): every figure says where it came from and how old it is

### Figures you can trust at a glance

- **An old figure says so.** Each usage reading now carries where it came from (this session,
  another session on the machine, or your `usage_command`) and when it was read. Past half an
  hour, line 1 reads `5h last 34% · command 52m old`. Narrower forms keep the age down to
  `5h 34% 52m old`, so a stale figure never shrinks into one that looks current.
- **A window that has reset says so.** It reads `5h reset, awaiting a reading`, not the old
  percent.
- **No pace from an old reading.** A projection from a figure measured an hour ago read as a
  slower burn than the real one, so none is shown. Paces are worked out at the reading's own time.
- **The pane, the dashboard and the status tool say the same.** The pane names who read each
  window and when (`read 52m ago (10:40) by your usage_command`). The dashboard gives the age as of
  when the page was written. The `status` tool (schema 2) gives each window its own `source`,
  `observed_at`, `age_seconds` and `standing`, with `used_percent` null unless the figure is current.
  The exported state file gives a percent only while current.
- **A `usage_command` that doesn't say when it read a figure gets an unknown age.** Before, the
  time the command ran stood in for it, which made a cached figure look new. Add `observed_at` to
  each window (see `docs/configuration.md`). A negative percent is rejected, and a time more than
  five minutes ahead is a wrong clock.
- **An account switch through an unreadable account reading now clears the old account's
  windows.** Before, if the account command named nobody between account A and account B, A's
  figures carried over and were shown and shared as B's.

### Each turn's receipt says how far your plan moved

- **`acct Δ wk ~+0.6%, 5h ~+2%`** on a turn's closing line: how far the account's weekly and 5-hour
  windows moved while the turn ran. It compares this session's own readings just before the turn
  and after its last response. It's the account's movement, not the turn's, so it's marked `acct Δ`
  and `~`. It's left out whenever it can't stand for the turn: a background agent or another
  session on the account was working, a window reset, the account changed, or nothing moved.
  `plan` is a new field for fixed receipts and is part of `full`.

### Promises kept across a reload

- **A held prompt and a planned "continue" outlive a reload of g-line's code.** Before, an update
  or an edit while developing silently dropped them. One that was being sent at the moment of the
  reload isn't sent twice: the held prompt comes back to your box or clipboard, and either way a
  toast says so. A prompt held in another conversation goes to your clipboard, said, never into
  this one.

### One lock and one hourly count per account, across profiles

- **Profiles with homes of their own now share keep-warm's lock and hourly count.** Where a
  launcher gives each Claude Code profile its own `HOME`, each had its own lock and count, so two
  profiles on one account could re-read at once and each spend the whole hourly limit. The lock
  now lives in your home as the system names it, and the hour's count sits beside it. If the
  system names no home, the pane says so and g-line asks again later.
- **The day's tally can't lose an entry.** A turn's receipt and a late re-read's answer could land
  together and one would overwrite the other.

### Smaller

- **g-line never reads your conversation.** The idle watch counted the conversation's messages,
  which copied the whole transcript and is why the plugin catalogue said g-line reads it. A
  compaction is now found from Claude Code's own count of the context. It also learns the
  summary's size.
- **Sessions on one account no longer rewrite the shared readings every 15 seconds** when their
  resets read a second apart.

## 0.30.1 (2026-12-01): a second reader on 0.30

The independent reader went through 0.30.0 the same day. What it found and is fixed here:

- **A held prompt can't go twice.** Two heartbeats could both pick it up before either marked it
  taken. Now one claims it before anything else happens, and checks again, just before sending,
  that it's still the one you queued.
- **A prompt you typed that another plugin refused leaves the held one queued.** It was dropped
  before your prompt was accepted, leaving you with neither.
- **Your prompt box is yours.** After sending the held prompt, g-line no longer empties the box
  (it could have taken an edit made a moment before); the toast says your copy is still there. A
  prompt g-line can't send goes back into an empty box without replacing anything; otherwise, or
  if that fails, it's copied to your clipboard. It's sent exactly as typed, spaces and newlines
  included.
- **A new prompt that can't be queued disarms the old one.** Sending an image while an earlier
  prompt was queued left the earlier one to go later; now it's put on your clipboard instead.
- **A re-read that outran its two-minute wait is still paid for.** The wait ended, but the
  request didn't: its lock was given back and another re-read could go beside it. Now nothing
  goes until it answers, and its answer is entered in the day's ledger.
- **The hour is reserved before the request goes.** Counted after the answer, a request with no
  answer used capacity without using the limit.
- **A bridge only where it can reach the lift.** For a hold longer than two re-reads can carry,
  bridges went out anyway, and the cache was cold by the lift regardless.
- **No fallback compaction from a used-up week.**

## 0.30.0 (2026-12-01): your held prompt arrives, and every request g-line makes is counted

The second half of the independent reader's findings. What g-line does for you now happens
once, reaches you, and shows up in what you spent.

### A held prompt

- **It goes as your own words.** With `guard.queue`, the prompt g-line held is sent as if you'd
  typed it. Before, Claude read it as a message from the g-line plugin.
- **It's never lost.** It was taken off the queue, and your copy cleared from the prompt box,
  before Claude Code accepted it, so a refused send lost it. It now stays queued until Claude Code
  takes it. If Claude Code refuses it, or the account changes, it goes back into your prompt box
  when that's empty, and a toast says so.
- **It waits through a change of reason.** When the stop it was held by lifted while another still
  held (the 5-hour window reset, the week still at its stop), it was dropped "for a new window",
  though the guard never let it through. It now waits on and goes when the guard lets go.
- **A prompt with an image or an `@file` isn't queued.** A plugin can send text only, so it went
  without the image or the file. A toast now says to send it when the hold lifts.
- **It's sent only into an idle session, and what became of it is always said.** A send that
  waited behind a turn could cross a prompt you typed or a `/clear` and then go unannounced.

### Keep-warm and its bridges

- **One re-read per account at a time, for real.** The lease that lets one session re-read was a
  plugin store entry, written and read back, which two sessions could both pass, and an error let
  anyone through. It's a lock file now (`~/.cache/g-line/lease/`), which the system creates whole
  or not at all. A lock left by a session that died is taken over only by whoever first makes the
  break lock beside it, and the hourly limit is checked again once the lock is held. When the lock
  can't be read, nobody re-reads, and the pane says that rather than "another session is
  re-reading". Keep-warm and a held prompt's bridge in one session never run together.
- **A held prompt's bridge keeps to keep-warm's limits.** The re-reads that carry a held prompt's
  cache to the time the hold lifts went out beside keep-warm's own, outside its hourly count and
  5-hour floor. They now take the same lock and count toward the same `per_hour` and `min_left`.
- **Every request g-line makes is counted.** A re-read that found the cache gone and wrote it
  again, one that ended after your next turn began, and a bridge were left out of the hourly count
  and the day's ledger. They're in both now; line 2's `kept warm` cost stays what the kept
  re-reads cost. A cost that overlapped a turn you started is left out (that turn's receipt has
  it), and the request is still counted. The fallback compaction's cost goes into the day's
  ledger and its toast.

## 0.29.1 (2026-11-30): five more, from a second reader

A second, independent read of the code found these after 0.29.0 went out.

- **An effort rule applies on Fable 5.2.** The guard lowers effort at once only on models known to
  keep their cache across the change, and its list named the releases it was written against.
  On Fable 5.2 a rule such as "high effort under 30% left" waited for the cache to go cold, which a
  busy or kept-warm session never does, so it never applied. The list now covers each family from
  the release that gained the ability, and the guard's own check (0.29.0) still catches a model
  where lowering effort does rewrite the cache.
- **What you type into a running turn is never held.** A stop that started while a turn ran held
  your own correction to that turn. It now goes on into it; only a prompt that would start a new
  turn is held.
- **Every finished background task's report gets through a stop.** One was let through per agent
  started, whoever sent it, so a shell that finished first took the place of the agent's own
  report, and a refused report is lost. A schedule's wake-up is still refused.
- **"continue" after a reset is not sent on another account.** The plan belongs to the account
  that hit its limit; if the account has changed since, g-line says so and sends nothing.
- **A week that is used up gets no re-read.** Keep-warm checked the 5-hour window only, and with
  the week gone a re-read fails or goes to extra usage.

## 0.29.0 (2026-11-30): the clock on your wall, and a read of every line

Every part of g-line was read against what it claims, and the faults that turned up are fixed
here. Three of them showed in one screenshot: a reset time three hours off the clock on the
wall, a command left in the prompt box hours after its reason had passed, and a week at 23%
by hour ten with no warning.

### Times

- **Times follow the machine's own clock, wherever it is.** g-line now reads the zone the system
  keeps (`/etc/localtime`) and reads it again every five minutes, so a laptop that crosses time
  zones with its sessions open shows the new local time without a restart. Before, the zone was
  the one the process started with: a session launched with `TZ` set, or opened before a flight,
  kept the old zone.
- **A `tz` that isn't the wall clock says so.** With `tz` set to a zone the machine isn't in, the
  first time on line 2 names it, `(02:10 UTC+11)`. That check used the process's zone too, so
  under a launcher that sets `TZ` the label could never show, and a time three hours off the wall
  clock read as local. The `/g-line` pane names both zones.
- **A reset on the far side of a clock change is right.** Each time takes the offset of its own
  moment. A weekly reset shown across the start or end of daylight saving used to be an hour out.

### Warnings that come when they help

- **A week that burns fast says so in its first hours.** The weekly projection waited twelve hours
  whatever had been spent. It now speaks from hour three once a tenth of the week is gone:
  `wk 23%! full in ~1d 9h, back Sun 16:00`.
- **A 5-hour window waits out its first half hour.** Its first request is often one large cache
  write, and a projection from it warned of a limit that was never near.
- **A conversation close to compacting says how much room is left**: `92k to auto-compact`, from
  85% of the point where Claude Code compacts on its own. `ctx 88%` used to read like `ctx 12%`.
- **The coach no longer leaves a command in your prompt box.** A suggestion there can be replaced
  but never taken back, so `/effort high` from a window that had since cooled sat in the box for
  hours with nothing saying why. The advice is the heads-up alone now: `try /effort high`.
- `999.5k` reads `1M`, never `1000k`; `99.6%` reads `99%`, since only a full window is `100%`.

### Accounts

- **After an account switch, the old account's figures are gone at once.** They used to stay on
  line 1, steer the guard, and get written into the new account's shared readings, where every
  session on it picked them up until that window reset: up to a week. The engine's own figure now
  waits for the first response on the new account, and of two readings the one observed last wins.
  The account is read as each turn starts, so a switch between turns is known before the turn's
  first response, and a reading is shared with other sessions only once the account has been read
  again after it. During a long turn that makes shared figures up to two minutes old.
- **Account names match whole.** `me@` no longer matches `acme@corp.com`, and switching off
  `lab@example.com` no longer switches off `collab@example.com`. A name ending in `@` (`team@`)
  still matches that name at any domain. **If a rule of yours relied on the end of a name
  matching, write the name in full.**
- **An account in none of your groups is said, once**: the rules written for `other` apply to it.
- An `account_command` that colours its output still names the account. Its escape codes used to
  make the line unreadable, and g-line showed no account without saying why.

### The guard

- **A window is the same window a second later.** Its reset reads a second apart from one
  response to the next; taken for a new window, a rule near its threshold flapped between held and
  free, a prompt sent again was held again, and a queued prompt was dropped "for a new window".
- **The lift time is the real one.** A hold from a rule with `unless_reset_within` said it lifted
  at the reset; it lifts that long before it.
- **A pause is said when it ends**, and while one runs keep-warm no longer treats your
  conversation as held (it compacted a paused seat's conversation at 45 minutes idle).
- **The guard checks its own effort rule.** If lowering the effort is seen to rewrite the cache
  (on a model or provider where effort is a setting of the whole request), it says so once and from
  then on lowers effort only when the cache is cold.
- A held prompt, or a "continue" planned for after a limit's reset, is dropped when another
  conversation takes the session over (`/clear`, `/resume`): it was never sent into the wrong one
  after a `/clear`, and now isn't after a `/resume` either.
- **"Cache kept warm" is promised only when it can be kept**: a held prompt whose hold lifts days
  away is told its cache will be cold.
- **"It's yours to use" is not said of an account that is held or switched off.**

### The cache

- **How long the cache lives is now Claude Code's own figure.** Each response reports whether its
  cache write was for five minutes or the hour, and the countdown and keep-warm stand on that
  instead of inferring it from your plan's windows.
- **A big conversation about to compact is not re-read.** At or past 80% of its auto-compact
  point, keeping all of it warm buys a few turns at the price of the whole conversation each time.
  Keep-warm now stands aside there: Claude Code's idle compaction runs while the cache is warm, and
  g-line compacts it if that never comes. An 875k conversation used to be re-read three times.
  `"near_full": false` under `keep_warm` keeps such a conversation warm as before.
- **A stretch that held off Claude Code's compaction always gets one of its own.** When the
  re-reads ended because you typed in another session, or failed, nothing compacted and the whole
  cache lapsed.
- **Later re-reads wait until the cache is near its end**, so three now cover about half an hour
  more idle time for the same spend. The first still comes early, ahead of Claude Code's own point.
- **A re-read costs what it should.** It asks for an answer without thinking it over, runs at the
  effort the last turn was sent with (under a guard rule a re-read at the session's own effort
  rewrote the whole conversation), and one with no answer after two minutes is given up, where it
  used to leave keep-warm silently off for the rest of the session.
- **Line 2 says what keep-warm is doing at every width**: `kept warm 1/3, compaction on hold`,
  then `compaction deferred`, then `handed to Claude Code`. A full row used to drop those words
  first.
- **After `/model`, the cache reads cold**: `cache cold (model changed), next turn rebuilds 212k`.
  A cache is one model's; switch back before the hour is out and it reads warm again.

### Sturdier

- **A config.json that stops being valid JSON keeps its last good settings, and says so.** One
  trailing comma used to drop every setting in the file, guard rules included, without a word. A
  rule an edit makes unreadable is said as it happens, not only at the next start.
- **`/clear` and `/resume` start clean.** The new conversation no longer wears the old one's
  "compacts in ~2 turns", and a resumed one no longer writes the old session's files while its own
  go unread.
- **What isn't working is listed.** A command of yours that fails three times running is said
  once, and the `/g-line` pane lists everything that isn't working, with the reason. Before, a
  failing `account_command` stopped every figure and rule that depends on the account, in silence.
- **One bad figure no longer blanks the line**, and a step of the 15-second update that fails no
  longer skips the steps after it.
- **An idle session is light.** It used to copy the whole conversation 77 times an hour to count
  its messages; now a few times, and once where the compaction hooks are seen to run. Shared
  readings are written only when they change, and `account_command` runs once per update at most.
- A heads-up raised by two paths in the same moment shows once.

### Pulse

- **A source name is never cut mid-word**: `Ivan Nechepurenko / New York Times` shows as
  `New York Times`, not `Ivan Nechepurenko / New Yor…`.
- **The newest unseen headline comes first.** One more than a day old shows only when nothing
  newer is left.
- Widths are measured as the terminal draws them: an account, branch or headline in Chinese,
  Japanese or Korean, or with emoji, no longer makes a row wider than its room, and a cut never
  lands inside a character.

## 0.28.0 (2026-11-26): an account off for some hours of some days

- **A switch can start later and hold only in certain hours.** `guard.windows` takes the same
  entries as `guard.off`, with `from` (when it starts), `hours` (`"14:00-18:00 mon-fri"`) and
  `tz` (the zone those hours are in): an account kept for a colleague on weekday afternoons this
  week, written once. g-line reads the clock on each machine in the entry's own zone, clock
  changes included, so the window opens and closes on time with no network and whatever zone the
  machine is in. See docs/guard.md.
- **It says when it lets go.** The refusal and line 2 give the end of today's hours
  (`guard: account off till 18:00`), and `/g-line guard why` says for each window whether it is
  in force, not started yet, outside its hours or past.
- `guard.off` reads `from`, `hours` and `tz` too. Entries with them belong in `windows` when a
  config is shared with machines on an older g-line: a version before 0.28 ignores the three
  keys, so in `off` it would hold the account at once and all day. In `windows` it holds nothing.
- The cases are a file (`tests/fixtures/off-windows.ts`) that other readers of the same policy
  can run.

## 0.27.0 (2026-11-23): banked resets on line 2

- **How many resets you have banked, and when the next one expires.** If your `usage_command`
  adds `"banked_resets":{"available":3,"next_expires_at":"..."}` to the line it prints, line 2
  shows `3 resets banked · next expires in 16d 3h`. It is highlighted when the next one expires
  within three days, so a reset is used rather than lost. On a narrow screen it shortens to
  `3 resets banked`, then `3 resets`, and it goes before a window loses its timing or clock
  time. The `/g-line` pane lists it under the usage windows. Nothing shows with none banked or
  without the key, and g-line never redeems a reset. See docs/configuration.md.

## 0.26.1 (2026-11-17): notices stay out of the way of the figures

- **The notice marker no longer pushes figures off line 2.** On a narrow screen with a long account name it could cost the windows their reset timings or clock times. It now narrows one step further, to `⚠ 2`, and gives way to the timings and clock times before anything else.
- **One toast per check.** If several notices are due you get the most severe one with `+N more · /g-line notices`, not a stack. An urgent notice repeats every `notices_repeat_hours` or 2 hours, whichever is shorter.
- **A failed check no longer clears the marker at once.** The last good list stays for two intervals, and `/g-line notices` says why the check failed: command not found, an exit code, not JSON, or timed out.
- **The one-line layout uses the short marker**, `⚠ 2 notices`, so it takes less of the hint's room.
- **Calmer in the background.** The notices command no longer holds up the 15-second update, and `/g-line notices`, the pane's Refresh and the timer share one run, so a notice can't toast twice. Refresh redraws the pane at once, and long notice text wraps in the pane.
- **`until` takes a number of Unix seconds** as well as an ISO time; a notice whose `until` can't be read is dropped.
- **Hidden characters are stripped for good.** All Unicode format characters (tags, soft hyphen, Arabic letter mark, Mongolian vowel separator, zero-width and direction marks) are removed from notices and from Pulse text.

## 0.26.0 (2026-11-16): heads-ups from your own tool, on line 2

- **Notices.** Set `notices_command` to a command of yours that prints a short JSON list of
  heads-ups (a credit about to expire, a login that needs renewing) and g-line shows them where
  you already look. A warn or urgent notice shows once as a toast, and while one stands line 2
  carries `⚠ 2 · /g-line notices` (red when any is urgent). The marker is kept at every width,
  phone and narrow panes included. `/g-line notices` lists them with their detail. The same
  notice isn't toasted again for `notices_repeat_hours` (6 by default; an urgent one every 2
  hours at most), and the command runs every `notices_interval_minutes` (5 by default). Its text
  is cleaned of escape and control characters, and g-line makes no network call of its own.
  See docs/notices.md.

## 0.25.0 (2026-11-11): every figure whole at every width, and times that say whose clock

- **A span keeps its hours.** Every span g-line shows is spelled one way at every width:
  `8h 45m`, `2d 9h`, `45m`. The narrow forms used to run them together (`8h45m`, `2d9h`) and
  the pane and the guard each had their own spelling (`in 3h 0m`, `26h 5m`, `paused 525m`); now
  it's `in 3h`, `1d 2h`, `paused 8h 45m` everywhere.
- **When each window resets, on your clock.** Line 2 now gives the time as well as how long:
  `5h resets in 8h 45m (21:45)`, `wk resets in 2d 9h (Fri 22:00)`. A time on another day always
  names the day, so `08:45` at 23:50 can't be read as minutes away.
- **Whose clock it is.** With `tz` set to a zone the machine isn't in (a box in Europe read from
  the Pacific), the first time on line 2 says so, `(21:45 UTC+11)`, and so do the guard's
  refusals (`Lifts at 21:45 UTC+11, in 8h 45m.`). On a machine in your own zone nothing is added.
- **Phones and narrow panes keep every figure.** The model and effort, the context, the cache,
  each window's percent and when it resets or fills, and the account stay whole at every width.
  What isn't needed (agents, other sessions, the branch, today's spend) goes first; then the
  figures shorten by a word, never losing an hour or a clock time. Where one row can't hold
  them, line 2 takes another, up to three (four under 50 columns), and Pulse's headline gives
  way first. A gauge that line 1 has no room for joins its window's timing:
  `wk 88%! full in ~18h, back Thu 21:00`. Tested at 36, 44, 56, 72, 90, 120, 160 and 220 columns.
- **The account is a figure, not an extra.** It now stays at every width and leads the extras
  on its row, so you can tell which account a reading belongs to on a narrow screen.

## 0.24.0 (2026-11-10): line 2 names the model `/model` just chose

- **No more stale model after `/model`.** Line 2 named the model of the last turn, so right after
  `/model claude-fable-5-2` it still said `Opus 5.5` until a turn ran. It now reads the session's
  model from Claude Code (`$.session.model()`, "the main loop's model, as `/model` shows it") as
  soon as `/model` has run, and every heartbeat, which catches the picker, the `/config` model row
  and a fallback. The pane, the dashboard and the roster heartbeat name the same model.
- **Its effort waits for its first turn.** The effort beside the model is the one the last turn's
  request ran at. Claude Code hands mods no effort for a model that hasn't answered yet, so after a
  switch line 2 reads `Fable 5.2` alone, and `Fable 5.2 xhigh` once Fable has run a turn.
- **Receipts are unchanged.** What actually answered a turn is still that turn's own figure:
  `answered by Sonnet 5.5` on its receipt when Claude Code fell back.
- `Fable 5.2` reads as itself (`claude-fable-5-2`), and as `Fable` with its effort where line 2
  is narrow; the golden cases pin it.

## 0.23.2 (2026-11-09): each session's heartbeat says the effort it runs at

- **The roster carries effort.** Each session's heartbeat in the plugin store now has the effort
  its last main-loop turn ran at, as that turn's first request named it to Claude Code (the
  guard's lower effort when the guard lowered it, not the one set). Before its first turn a
  session has no effort to report, and none is written. Tools that read the machine's roster
  can now show it beside the model.
- **The pane and `/g-line dashboard` show it**: `Opus 5.5 high` where they said `Opus 5.5`.
- Sessions that started before this version keep writing their heartbeat without it until they
  restart.

## 0.23.1 (2026-11-09): no more "hook was skipped" notice for compaction

- **The notice is gone.** Where Claude Code's managed `cc-plugin-sec-default` is installed, a
  session said `g-line: its session.compact hook was skipped. "cc-plugin-sec-default" runs first
  and sent the event on past it.` That plugin passes `session.compact` over user plugins, and
  Claude Code tells you of every hook it skips. g-line no longer hooks `session.compact`:
  `hooks.json`'s PreCompact and PostCompact commands, which nothing passes over, now do all the
  compaction work everywhere, as `SessionStart` did in 0.18.1.
- **A compaction during a turn is back on that turn's receipt** (`compacted 250k → 14k`) with a
  toast, and a `/compact` you type reads `◆ context compacted by /compact · 250k → 14k`. Behind
  the managed plugin 0.23.0 saw only idle compactions. g-line reads the PostCompact note before
  each request as well as every few seconds. The figures are the last request's size and Claude
  Code's own count of the summary.
- Unchanged: keep warm first, then Claude Code's idle compaction, then g-line's `/compact` as
  the fallback, and the toast when idle compaction is deferred.

## 0.23.0 (2026-11-04): keep warm first, then Claude Code's compaction, then g-line's

Keep-warm now works on top of Claude Code's own idle compaction instead of around it, and you
can see which stage an idle conversation is in.

- **Keep warm first.** While keep-warm holds a conversation's cache with re-reads left, Claude
  Code's automatic idle compaction waits: `◆ Claude Code's idle compaction deferred · keep-warm
  holds the cache (kept warm 1/3)`, and line 2 reads `kept warm 1/3`. On Claude Code 2.1.317 the
  0.21 stand-down never ran: a managed plugin Claude Code ships passes the `session.compact`
  event over user plugins. The deferral now also runs as a `PreCompact` command in g-line's
  `hooks.json`, which no plugin passes over, and only while keep-warm says it holds the cache
  (`~/.cache/g-line/hold/<session>`). Your own `/compact` and a compaction when the context
  fills mid-turn are never deferred.
- **Then Claude Code.** When the re-reads run out, the conversation is Claude Code's to compact
  where its idle compaction can still come: line 2 reads `handed to Claude Code`, then
  `compacted by Claude Code, next turn caches 14k`, with a toast (`◆ context compacted by
  Claude Code while idle · 250k → 14k`). g-line now sees that compaction through a
  `PostCompact` command's note and Claude Code's own context figure; before, line 2 kept the
  old size until the next turn.
- **Then g-line, as the fallback.** Where Claude Code doesn't compact it (its one try was
  deferred, the conversation is under its size, or the account has none), keep-warm compacts
  with Claude Code's own `/compact` while the cache is still warm, as in 0.21, and line 2 reads
  `compacted by g-line`.
- `/g-line guard why` names the stage on keep-warm's line (`kept warm 2/3, Claude Code's idle
  compaction deferred …`, `kept warm 3/3, handed to Claude Code …`).
- **Line 2's effort is the one the turn runs at.** Claude Code holds a turn's effort through its
  tool steps, but each step reports the setting as it stands now, so a `/effort` saved by another
  session mid-turn turned line 2 to `medium` while the turn ran on at `xhigh`. Line 2 now takes
  the level from the turn's first request.
- Claude Code's `idleCompaction` setting stays on: g-line builds on it and never needs it off.
  `"compact": false` neither defers nor compacts, and stands keep-warm aside where Claude Code
  compacts idle conversations itself.

## 0.22.2 (2026-11-04): the pane says why keep-warm is waiting

- **`/g-line guard why` shows what keep-warm makes of this conversation now**, on its line in the
  pane: `keep-warm: after 45m idle, up to 6 times, 30k+ context, 0 so far · now: not idle long
  enough`, or `due now`, `another session on this account is re-reading`, `the 5-hour window is
  low` and so on. Before, the reason showed only on the receipt of a cold rebuild.
- A session's first request, made before any usage reading, no longer fixes its cache at five
  minutes: the lifetime follows the readings when they come.

## 0.22.1 (2026-11-03): a full window no longer turns a warm cache cold

- **A cache keeps the lifetime it was written with.** When a 5-hour or weekly window filled after
  your last turn, line 2 switched straight to `cache cold, next turn rebuilds …`, because the
  cache's lifetime was worked out from the windows as they stood now rather than when it was
  written. An hour-long cache written inside the plan stays warm for its hour: line 2, the
  heads-up and keep-warm all count it that way. Requests made past the limit, on usage credits,
  still write five-minute caches.

## 0.22.0 (2026-11-02): switch an account off

- **`guard.off` switches accounts off until a time.** A switched-off account holds every prompt,
  with or without a usage reading, and ends a running turn at its next step. It says why and
  when it comes back on (`It comes back on 16 Nov 09:00.`), on line 2 (`guard: account off till
  16 Nov`), in the toast and in `/g-line guard why`. Keep-warm neither re-reads nor compacts it,
  and a held prompt isn't queued. Enter again still sends a prompt anyway. See
  [docs/guard.md](docs/guard.md#switch-an-account-off).

## 0.21.0 (2026-10-29): keep warm, then compact; one rule on every account

Idle caches behaved differently from one account to the next, because Claude Code's idle
compaction is something Anthropic turns on per account. Keep-warm now runs one policy
everywhere: hold the cache while it can, and compact before it goes cold when it can't.

- **Compacts instead of letting the cache lapse.** When keep-warm's own limits end the re-reads
  (`max`, `per_hour`, `min_left`, or a stop held longer than it can bridge), it compacts the
  idle conversation once, through Claude Code's own compaction, while the cache is still warm.
  The next prompt sends the summary instead of rebuilding the whole conversation cold. A toast
  says so.
- **Holds big conversations on idle-compaction accounts too.** Instead of standing aside for
  Claude Code's idle compaction, keep-warm re-reads as usual and stands that compaction down
  while the cache it holds is live. When the re-reads run out, it compacts itself. Your own
  `/compact` is never stood down.
- **`"compact": false`** under `keep_warm` turns both off and brings back 0.20's behaviour.
- **A spent extra-usage cap no longer stopped keep-warm.** The automatic cache lifetime counted
  the `spend_limit` reading, so a used-up credits cap put every session on the account at five
  minutes, and keep-warm stopped. Only the 5-hour and weekly windows count now.
- **A 100% reading from before its reset no longer held the cache at five minutes.** A window
  that has reset since that reading counts as a fresh one, as keep-warm's 5-hour check already
  did.

## 0.20.0 (2026-10-28): keep-warm keeps more caches warm, quieter toasts, clickable headlines

An audit of five machines' counters found cold rebuilds every day despite keep-warm (34 on
10-27). These were the causes, now fixed:

- **`/clear` read as idle compaction.** A conversation that shrank while idle counted as Claude
  Code compacting it, so a `/clear`, `/compact` or `/rewind` marked the whole account as one
  whose big conversations Claude Code would compact itself. Keep-warm then stood aside for every
  conversation of 200k tokens or more on that account for up to 14 days. Only a conversation
  that shrank to a summary with no such command counts now, and sightings recorded before 0.20
  are dropped.
- **One failed re-read turned keep-warm off for the session.** An API error, an empty reply or
  a refused re-read now gets tried again, up to three times an idle stretch. A re-read that
  finds no cache, or a next turn that rebuilds it anyway, ends that stretch only; the second
  time in a session keep-warm turns off, and says so. A rebuild after a model or account change
  no longer counts against it.
- **A 5-hour reading from before its reset held keep-warm back.** A window that has reset since
  its last reading counts as full, and no reading at all no longer stops it.
- **A model change taught "five-minute cache".** The rewrite after `/model` or an account change
  no longer sets the cache's lifetime, which stopped keep-warm for the session.
- **A guard pause stopped keep-warm.** `/g-line guard pause` and `off here` let prompts through
  and now leave keep-warm running; `/g-line guard off` still stops it.

When a cache goes cold anyway, the turn's receipt says why keep-warm didn't keep it
(`cache cold · rebuilt 412k · 5h window low`, `out of re-reads`, `the machine slept`), and
`/g-line dashboard` counts the week's cold rebuilds by reason. Only the first re-read of an idle
stretch is a toast now (`◆ cache kept warm · 182k re-read after 46m idle`); line 2 counts the rest.

**Toasts.** Claude Code's toast holds three lines of about 37 columns, and many of g-line's ran
to 120 to 230 characters, cut off and up for 12 to 15 seconds. Each now says it in a line or
two, led by `◆` (`◆ account changed · the next turn starts a new cache`, `◆ guard · held: 4% of
5h left · agents on sonnet`), stays about as long as it takes to read (3 to 9 seconds), and the
same heads-up isn't repeated within ten minutes. `/g-line guard why` keeps the long form.

**Pulse links.** In Claude Code's fullscreen layout a plain click on the headline opens it:
g-line opens the browser itself (or copies the link over SSH), so it no longer depends on the
terminal or multiplexer passing links through, or on cmd-click. The main screen keeps the link.

## 0.19.3 (2026-10-27): idle compaction is counted per account

- On a machine running several accounts, big conversations went cold after an idle hour.
  Keep-warm stands aside for a conversation of 200k tokens or more once Claude Code has been
  seen compacting an idle conversation, because it expects that compaction to summarise it.
  The sighting was kept for the whole machine, but Claude Code turns idle compaction on per
  account: one account's compaction left every other account's big conversations to a
  compaction that never came. On one shared machine, cold rebuilds went from none on the day
  before such a sighting to several a day after it, while keep-warm's re-reads fell.
- The sighting is now kept per account (the account `account_command` reads, or the machine's
  when there is none). A sighting recorded by 0.19.2 or earlier, machine-wide, no longer counts.
- If a big conversation sits idle a full hour and its cache lapses with nothing compacting it,
  g-line drops that account's sighting and says so in a toast: keep-warm covers the account's
  big conversations again until a compaction is seen on it.

## 0.19.2 (2026-10-27): a window on pace to run out says how long until it fills

- Line 2 read `5h out ~00:35, resets 02:10`. At 00:20 that looked like 35 minutes left beside
  a reset two hours away, two figures that seemed to disagree. It now reads
  `5h full in ~15m, back 02:10`: how long until the window fills, then the time it comes back,
  in the same words line 2 already uses for a full window (`5h back in 1h 50m`). The one-line
  layout reads `5h 85% ! full in ~15m (back 02:10)`.
- The weekly nudge's short form was `use 50% wk`, which read like an instruction. It's now
  `50% wk left`; the long form is still `use it: 50% of the week left`.
- The dashboard's pace line uses the same words.

## 0.19.1 (2026-10-26): the newest usage reading wins, so a wrong 100% clears

- Sessions on one account share their usage readings, and within a window the higher percent
  used to win and was written back every 15 seconds. One reading that was wrong, or a window the
  provider gave back early, then stayed at that figure for every session until the reset: an
  account read `wk 100%` while it was at 21%, and guard rules acted on the 100%. Each reading now
  carries when it was observed (a session's figure as of its last response), and within a window
  the newest wins. A timed reading also beats one shared by an older g-line.
- A `usage_command` can say when each figure was read with `"observed_at"`; without it a reading
  counts as taken when the command ran. See [Configuration](docs/configuration.md#usage_command).

## 0.19.0 (2026-10-26): a local dashboard, and documentation split into pages

- **`/g-line dashboard`** (or `b` in the `/g-line` pane) writes one page,
  `~/.cache/g-line/dashboard.html`, and opens it in your browser: the 5-hour and weekly windows
  with their pace, the g-line sessions on this machine, the last 14 days of turns, cost at API
  prices, cold cache rebuilds, keep-warm re-reads and tool calls, this session's cache, and your
  guard rules. It's a snapshot made when you ask; nothing runs in the background. The page loads
  nothing from the network, has no JavaScript, and shows no paths, branches or repository
  names, and no account unless you set an `account_command`. Over SSH or with no display, a
  toast says where the file is.
- **The README is shorter.** It covers what g-line shows and how to install it; the reference
  moved to [docs/guard.md](docs/guard.md), [docs/pulse.md](docs/pulse.md),
  [docs/configuration.md](docs/configuration.md) and [docs/dashboard.md](docs/dashboard.md).
  New: [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). The screenshots are
  new captures of this version.
- **The Pulse builder** (`tools/pulse/build_pulse.py`, maintainer tooling) takes `--push` for a
  push wrapper and `--author` for the commit identity, and uses plain `git` and git's own
  identity by default.

## 0.18.1 (2026-10-24): line 2 shows the resumed cache behind a managed plugin

- 0.18.0 read a resumed conversation's figures from a hooks-module `SessionStart`, and a
  managed plugin seated ahead (a security default some organisations ship) sent that event on
  past g-line, so line 2 still had no cache figure and the session said the hook was skipped.
  g-line's own `SessionStart` command in `hooks.json` now leaves the figures (the last
  response's age, the next request's size, Claude Code's "likely expired") in
  `~/.cache/g-line/resume/<session>.json`. A command runs beneath every hooks module, so nothing
  can skip it. The mod reads the file once and removes it.

## 0.18.0 (2026-10-24): cache figures after a restart, and keep-warm for big conversations

- **A resumed conversation shows its cache straight away.** After a restart, `--resume` or a
  terminal brought back by herdr, line 2 had no cache figure until the next turn: nothing said
  whether the cache was still warm. Claude Code says how long ago the resumed conversation's
  last response came and what the next request sends, and line 2 now reads from that:
  `cache warm ~41m (180k)`, or `cache cold, next turn rebuilds 486k`. Claude Code's own
  "likely expired" verdict settles a five-minute cache.
- **Keep-warm no longer stands aside for idle compaction it hasn't seen.** It left
  conversations of 200k tokens or more to Claude Code's idle compaction, which Claude Code
  turns on per account; where it's off, those conversations went cold untouched, and they're
  the dearest to rebuild. Now keep-warm stands aside only once a session on the machine has been
  seen compacting while idle (in the last 14 days), and so does the heads-up's "Claude Code
  compacts the conversation first".
- Keep-warm waits for a resumed conversation's first request: before it Claude Code has
  nothing to send again, so it no longer tries, and it isn't switched off for the session.

## 0.17.1 (2026-10-23): pace rules that leave models alone

- A `pace` rule takes `"agents": false`: its steps lower the effort and then stop, and never move
  a subagent to another model. The rule's text and toasts leave the model step out.

## 0.17.0 (2026-10-23): keep-warm through a hold, and a one-line refusal

- **Keep-warm keeps going through a hold** that lifts within the re-reads it has left, so a
  held session doesn't come back to a cold cache and a 180k rebuild. A hold that lasts days is
  left alone. Before, keep-warm stood aside for any stop.
- **The refusal is one short line**: `g-line held this: sam@example.com has 35% of its 5-hour
  window left; g-line keeps the last 40% for its owner. Lifts at 13:00, in 3h 0m. Enter again
  sends it anyway.` It names when the hold lifts (a pace step's lift, the end of a rule's
  hours), not the window's reset days away, and drops the talk of groups.
- **A loop or schedule held again** in the same hold gets `g-line: still held, lifts about
  13:00.`, not the whole paragraph each time it fires.

## 0.16.0 (2026-10-23): pace the 5-hour window, and `drain` at the end of the week

- **A pace rule can pace the 5-hour window** (`"window": "5h"`): the allowance rises across the
  five hours instead of the week. With `hours`, it paces only in those hours, so a shared seat
  lasts the office day and is free to spend outside it. The words follow the window
  (`ahead of pace: 45% of the 5-hour window used, 22% allowed by now`).
- **`drain`** in `guard`: in the last 48 hours of a week with 20% or more left (both yours to
  set), g-line says once that it's there to use, with what the guard still keeps back, and line 2
  reads `use it: 64% of the week left`.
- Times take days (`"unless_reset_within": "3d"`), and a rule reads `unless it resets within 3d`
  rather than in minutes.
- The README has a short "Change it yourself".

## 0.15.0 (2026-10-23): see usage spent on another machine

- Usage spent in a session on another machine never reached this one, so `5h` and `week` read
  low and the guard waited. A new opt-in `usage_command` in config.json prints the account's
  usage as one line of JSON; g-line runs it about every 2 minutes (only with an `account_command`)
  and merges the answer into line 1, line 2 and the guard. It can raise a figure and never lowers
  one in the same window; a command that fails, times out or prints something else changes
  nothing. The command is your own, like `account_command`: g-line makes no network call itself.

## 0.14.0 (2026-10-23): sessions on one account share their usage

- A session learns the account's usage only from its own requests, so an idle terminal kept
  reading `5h 84%` while another on the same account spent it to 88%. With an `account_command`,
  sessions on the same machine and account now share their readings through Claude Code's plugin
  store every 15 seconds: in one window the higher percent wins (use only grows until the reset),
  across a reset the newer window. Line 1, line 2 and the guard all read the shared figure, so a
  rule stops an idle session as soon as a busy one crosses it. Different accounts never mix.

## 0.13.1 (2026-10-23): a cold cache keeps its size, and a hold names when it lifts

- A cold cache read only `cache cold` on a busy line, where a warm one kept `cache ~48m 57k`.
  It now keeps its size the same way (`cache cold, rebuilds 57k`, `cache cold 57k`) and gives it
  up only before something as important would be dropped.
- Line 2's `over pace till …` named the week's reset, days away. It now names about when the pace
  step lets go as the allowance grows (`over pace till ~Sun 12:00`). A rule with hours says when
  its hours end, if that comes before the reset.

## 0.13.0 (2026-10-23): the effort that ran on line 2, and `/g-line guard off here`

- **The effort that ran, next to the one you set.** When the guard lowered the conversation's
  effort, Claude Code's own label still read `xhigh` and nothing said the turn ran at `medium`.
  Line 2's model now reads `Opus 5.5 xhigh→medium by guard`, in amber, and plain
  `Opus 5.5 xhigh` once the effort is yours again.
- **`/g-line guard off here`** (or `off me`) lets this session alone: prompts, effort and new
  agents run as you set them, keep-warm waits, and line 2 says `guard off here`. Other sessions on
  the machine stay guarded, where `pause` and `off` free every one of them. `/g-line guard on here`
  brings the rules back; a new session starts guarded.

## 0.12.2 (2026-10-23): a turn the pace ended says so

- The line under a turn that a `pace` rule ended read `guard: ended the turn, 38% week left`,
  which looked like a stop well above any reserve. It now says what the toast and the refusal
  say: `guard: ended the turn, ahead of pace: 62% of the week used, 48% allowed`. A turn ended
  inside the week's reserve, and one a plain rule ended, still say how much of the window is left.

## 0.12.1 (2026-10-23): Pulse headlines are links in herdr, Zellij and over SSH

- Claude Code decides whether to draw links on every draw, from its own environment, and it
  doesn't recognise herdr, Zellij or SSH sessions. With Pulse on, g-line now sets
  `FORCE_HYPERLINK=1` in Claude Code's process, so the headline is a link there, with nothing to
  set by hand. A SessionStart hook unsets it again for Bash commands: tried on 2.1.309, a
  command's `env` no longer shows it, where without the hook tools inherit it and print link
  codes into what Claude reads. `FORCE_HYPERLINK=0` where Claude Code starts keeps links off.

## 0.12.0 (2026-10-23): a paced week, and the guard says why

- **A paced weekly allowance** (`pace`, a rule of its own). The cliff rules waited for the last
  few percent, so a shared seat could still be drained by Friday. A `pace` rule gives the week an
  allowance that opens up with the clock (office hours count more) and steps in when the account
  has used more than that: first a lower effort, then cheaper new subagents, then a stop (with
  `end_turn`, a running turn ends too). It says it in words: `ahead of pace: 62% of the week
  used, 48% allowed by now`. The week is anchored on the weekly reset the engine reports, office
  hours are read in your own `tz` (daylight saving included), and it works for groups like any
  rule: `{ "groups": ["team", "other"], "pace": { "reserve": 10, "burst": 8, "office":
  "09:00-18:00 mon-fri", "office_weight": 4, "tz": "Asia/Kuala_Lumpur" } }`. README: Guard.
- **`/g-line guard why`.** A toast gives the verdict and the pane's guard section lists the
  weekly and 5-hour figures, this account's group, each rule's state, the pace allowance now
  and about when the hold lifts.
- **A pass or a held prompt belongs to its account and window.** `/g-line guard once`, Enter
  again and a queued prompt are each bound to the account and the window's reset they were
  given for. A switch of account, or a stop that comes back for a new window, makes them lapse,
  with a toast, instead of carrying over.
- **A malformed rule is left out whole.** An empty `accounts` or `except_accounts`, an unknown
  `window`, a bad `effort`, `agents`, `unless_reset_within` or `end_turn` used to be said and
  then half-read into a rule that applied more widely than written. Now the rule is left out
  and the startup toast says which. `09:99-18:00` is no longer an hour range, and a number
  too big to be one is refused.
- A new subagent model g-line can't rank no longer hides a cheaper one it can. A change of
  effort or agent model between two rules that both stay in force now gets its toast. A reading
  that isn't a number can't start keep-warm, hold a lease or schedule a resume.

## 0.11.0 (2026-10-23): a held prompt is queued and sent when the hold lifts

- **`guard.queue`.** A typed prompt the guard holds is kept and sent by g-line as soon as the
  guard lets go (the window's reset, or the end of a rule's hours), with a toast. The refusal
  says about when; line 2 adds `1 queued`; `/g-line guard cancel` keeps it from going; Enter
  again still sends it now. A prompt you type that goes through, `/clear`, the session ending or
  an account change drops it. Sending takes it out of the prompt box if it's still there.
- **The cache is kept warm for it.** If the prompt cache would lapse before the prompt goes,
  g-line re-reads it once, four minutes before, so the prompt doesn't pay for a rebuild: at most
  twice, and only with room in the window (a used-up window can't be read from; the refusal
  says the cache will be cold).
- An account in no group reads "in none of your groups".

## 0.10.0 (2026-10-23): account groups, your own time zone, and the guard's reasons

- **Account groups** (`guard.groups`). Name buckets of accounts (yours, the team's seats,
  someone's own seat) and give rules to whole groups with `"groups": ["team"]`. An account is in
  the first group whose words its account line contains, or in `other`. The refusal and line 2
  name the group (`people reserve`), and the pane lists the groups with this session's marked.
- **The guard gives its reason.** `g-line held this prompt: sam@example.com is in your
  people group, with 35% of its 5-hour window left. g-line keeps the last 40% of it for its
  owner. It resets at 13:00, in 3h 0m.` Rules with hours say them (`Mon-Fri 04:00-17:00 Kuala
  Lumpur time`). A weekly reset reads `Sat 10:00, in 4d 0h`.
- **Press Enter again to send it anyway.** Claude Code puts a held prompt back in the box; the
  same prompt sent again within three minutes goes through, with a toast. Only for prompts you
  type: a loop's or schedule's never does. `/g-line guard once` and `pause` still work.
- **The reason stays the same.** With several stop rules in force on the same window, the one given
  is the one that started first (a team reserve before the general 5% stop), so the reason no
  longer changes between two prompts.
- **Line 2 says why and until when:** `guard: team reserve, 9% 5h left till 08:20`, narrowing to
  `team reserve till 08:20`; otherwise `guard: held …`.
- **Your time zone** (`tz`). Every time g-line shows can be in your zone instead of the
  machine's, useful when the machine is in a different time zone from you. The pane says which.
- **The cache's size stays on line 2.** On a crowded line it was the first thing dropped. It now
  outlasts the reset times and the session roster, and goes only before a warning would:
  `cache ~48m 57k`. Segments can keep spare forms for this (`spare` in `core.ts`).

## 0.9.0 (2026-10-23): a stop that ends a running turn

- **`end_turn`**, for a stop rule. A stop used to refuse only new prompts, so one long agentic
  turn (an agent working through a task on its own for an hour) ran a shared account's window
  to nothing with the rule in force the whole time. With `"end_turn": true`, a stop rule that
  starts during a turn ends it between steps, before the next request: every tool call the last
  response asked for has finished, so nothing is cut off mid-call. Claude Code's `$.turn.abort`
  does the ending. A turn that began with the rule already in force (let through by
  `/g-line guard once`, a pause, a slash command or an agent's report) runs to its end, and so
  does every turn while the guard is paused. Said in a toast, a notification and line 2
  (`guard: stopped`). Claude Code draws no closing line for a turn ended this way; where it
  does, the receipt reads `guard: ended the turn, 8% 5h left`. `/g-line guard once`, then
  `continue`, carries on.
- **Tried in a real session** (Claude Code 2.1.309, Haiku 5.5): with a stop rule in force on
  another account, the account changed to a shared one while a long tool call ran. The call
  finished, the turn made no further request, and the background task's later wake-up was
  refused like any other.

## 0.8.2 (2026-10-23): rules for every account except the ones you name

- **`except_accounts`.** A rule can now apply to every account except the ones named, so
  "keep a reserve on shared accounts" no longer means listing each shared account and missing
  the next one added. `{ "left": 10, "stop": true, "except_accounts": ["me@"] }` stops at 10%
  on any account whose `account_command` line doesn't contain `me@`. With no account reading
  it waits, as `accounts` does. It works on the weekly window too, which is the one a
  shared account runs out of for days.
- **A test that broke on Claude Code 2.1.308.** The test harness now runs a call's permission
  check inside `tool.call`, so the roster test's "ask" stub asked again and the call never
  ran. The stub now asks once. No change to the mod.

## 0.8.1 (2026-10-21): fixes from trying the guard in a real session

Until now 0.7 and 0.8 had been tested only through the engine's dispatch. In a signed-in session
the guard lowered effort, moved a subagent to a cheaper model, refused a typed prompt and let one
through with `once`; keep-warm re-read a 45k cache after 12 idle minutes; the roster counted the
other session. These were wrong:

- **A subagent's run wiped the turn's record.** Every hook hears a subagent's `turn.start`,
  and g-line took it for the main turn's. A turn that lowered effort and then started an agent
  closed with no `guard:` note; tool counts and the cost baseline went too, and a subagent run
  starting after the turn ended left the session reading busy, so keep-warm never ran and the
  roster said `working`. Now only the main loop's start counts.
- **A stop rule lost a background agent's report.** After `/g-line guard once`, the agent the
  turn started finished, and its report was refused like a new prompt, so Claude never saw
  it. A report from a background agent your conversation started now goes through; other
  wake-ups (a `/loop`, a schedule, other tasks' notices) are still refused.
- **A refusal while simulating didn't say so.** It now reads `(simulated; your rule: stop
  at 5%)`.
- **Toasts cut off their way out.** The simulate, pause and limit toasts ran past the toast's
  three lines, losing `/g-line guard simulate off ends it`. They're shorter, and
  `/g-line guard` lists what's in force in a few words (`stop (4% of 5h left), effort low,
  agents on haiku`) instead of every rule; the pane still lists them all.
- **Account changes.** An account switched while idle, with the next turn already on the new
  account, read as `cache cold (account changed)` once g-line read the account. A cache now
  counts cold only if it was written before the old account's last confirmed reading, and the
  account is read again within two minutes of each turn to confirm it. A changing note at the
  end of the line, such as `(82% left)`, no longer reads as another account, and no longer
  splits keep-warm's and resume's per-account shares.
- **The agents rule could raise a cost.** An agent type whose definition picks its own model
  (a plugin's agent on Haiku, say) was taken to run on the parent's model and moved to the
  rule's. Such a type is now left alone until g-line has seen what it runs on; Claude Code's
  own types are known (`general-purpose` and `Plan` run on the parent's model, `Explore` on
  Haiku).
- **Resume.** A `/clear` or the session ending now drops a planned `continue` and its lease
  (it used to go into the cleared conversation, or hold the account's lease for nobody). A
  prompt you type before the reset drops it too, and at the reset nothing is sent while the
  guard is off or paused; each says why, whatever the toasts setting. The same limit is said
  once, not once per jittered plan.
- **Leases** (keep-warm's and resume's, one session per account) are read back after they're
  written, and a session gives back only its own.
- **Keep-warm** with the latest `after` (55 minutes) and the most spread could miss its
  window; it now always leaves a minute. Its hourly counts are pruned from the store.
- Rules naming `accounts` with no `account_command` never apply; g-line now says so when the
  session starts and in `/g-line guard`. The "simulation ended" toast and the refusal's Tab
  suggestion stay quiet after `/g-line off`.
- README: the Guard section has a real screenshot, says how to get a refused prompt back
  (ctrl+u, `/g-line guard once`, ctrl+y), and notes that a keep-warm fork in one test
  session read only the cached tools and system prompt; keep-warm noticed and stopped.

## 0.8.0 (2026-10-21): the other sessions, and going on after a limit

- **The other sessions on this machine.** Each g-line session keeps a heartbeat in Claude
  Code's plugin store, shared by the machine's sessions and nowhere else. It holds whether
  the session is working, waiting on a permission answer from you, or idle, plus its context,
  cache and model, and the `account_command` line only where you set one. Line 2 adds
  `2 others · 1 waiting` when there are others; it's the first thing a narrow line drops. The
  pane lists every session. A session's entry goes when it ends. `roster: false` turns it off.
- **A usage limit stops a turn.** When a turn ends on an error while a window reads full,
  g-line says so with the reset on your clock. With `"resume": true` in `guard` (off by
  default) it also plans one `continue` (or your text) for just after the reset plus up to
  five random minutes. You get a notification, line 2 reads `resumes 14:17`, and
  `/g-line guard cancel` drops it. One session per account holds the plan; the others say so
  and wait for you. No handoff file is written.
- **Resets on your clock.** The pane gives each window's reset in local time:
  `5-hour 62% used, resets 14:12 (in 2h 47m)`.
- Not added: a "waiting on you" notification. Claude Code already sends one for each
  permission ask and after a minute idle, through the same channel. Also not added: the cause
  of a cache miss on the receipt. Claude Code's `/usage` names one, but nothing in the API it
  gives mods (2.1.304) carries it.

## 0.7.1 (2026-10-21): the guard, sturdier; an account change counts the cache cold

- **Account changes.** When the `account_command` line changes, as when an account manager
  switches accounts mid-session, line 2 reads `cache cold (account changed), next turn
  rebuilds 120k`, a toast says so once, and the next turn's closing line reads `cache cold
  after account change · rebuilt 120k`. Prompt caches are kept per organization (Claude's
  prompt-caching docs), so a cache written under another account isn't counted on. That
  holds for every model. The account is read again after a turn when the reading is over two
  minutes old.
- **Keep-warm, one per account.** By default it keeps only the session you typed in last on
  each account (`"sessions": "all"` for every idle one). It holds a lease so one session per
  account re-reads at a time. The hourly cap is per account.
- **Keep-warm stands down** when a re-read reads nothing or writes a tenth or more of what it
  read, after an account change, a model change, a compaction or `/clear`, while the guard is
  paused, and, after an Esc, for the rest of that idle stretch.
- **What keep-warm costs** shows: line 2 reads `kept warm 2× · $0.08` until your next turn,
  each toast gives the cost, and the pane's day line adds `kept warm 3× ($0.12)`. The cost is
  the session's own ledger before and after the re-read, and it's left out when something
  else was running.
- **`/g-line guard simulate 5h 96`** (or `week 90`) has the guard act as if that much of the
  window were used, for 15 minutes, marked `(sim)`, so rules can be tried with no quota spent.
  `simulate off` ends it.
- With no usage readings, `/g-line guard` says the rules can't act, and a headless `claude -p`
  run logs it once instead of passing silently. A reading from before a window's reset no
  longer counts.
- README: stop before usage credits (real money, and five-minute caches there).

## 0.7.0 (2026-10-21): guard rules for a low usage window

- **Guard (opt-in, off by default).** Rules you write under `guard` in config.json act when a
  usage window runs low. With none, nothing changes. A rule names the percent left of the
  5-hour window, or the week's, and one action. `effort` lowers the conversation's effort
  for whole turns. `agents` starts new subagents on a cheaper model, never a dearer one.
  `stop` refuses prompts that would start a turn, typed or started by a loop or schedule,
  with the window, what's left, when it resets and the way past. Conditions are
  `unless_reset_within`, `accounts` (matched against the `account_command` line, for shared
  accounts) and `hours` in a `tz`. A rule lets go 2 points past its threshold, at the
  window's reset, or when a condition stops holding. Missing figures decide nothing.
- The guard never touches a tool call, a running turn or the main model. A lower effort keeps
  the prompt cache on Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable 5.1 through the Claude API, as
  Claude Code's own prompt-caching page says. Elsewhere the guard waits for the cache to go
  cold before lowering it.
- Everything it does is shown: a toast when a rule starts or stops, line 2 while one is in
  force (`guard: effort medium, agents sonnet`, `guard: stopped, 4% 5h left`), the turn's
  receipt (`guard: effort medium, 1 agent on a cheaper model`), `/g-line guard`, and the pane.
  `/g-line guard once` lets one prompt through (Tab offers it after a refusal). `pause [30m]`
  pauses the guard on the machine, `resume` ends a pause, and `off`/`on` switch your rules.
- **Keep-warm** (`guard.keep_warm`) re-reads an idle conversation's hour-long prompt cache at
  about 45 minutes, through Claude Code's own `$.model.fork`, which adds nothing to the
  conversation. It runs at most twice per idle stretch and six times an hour across the
  machine. It skips caches under 50k, a five-minute cache (as on usage credits), a low 5-hour
  window, an active stop rule, and conversations Claude Code's idle compaction will summarise.
  Each re-read is a toast and moves the cache countdown. A re-read, or a later turn, that
  finds the cache gone turns it off for the session.
- **Fallback on the receipt.** When a model other than the one asked for answers, the turn's
  closing line says `answered by Sonnet 5.5`.
- AGENTS.md rule 5 now says when g-line may steer (only by the person's rules) and what it
  must show when it does.

## 0.6.9 (2026-10-21): Pulse's links, and headlines that don't come round every minute

- **Links.** Since 0.6.3 Pulse's headline was a link only when `TERM_PROGRAM` named Ghostty,
  iTerm2, WezTerm or VS Code, and never inside tmux. In herdr (`TERM_PROGRAM=herdr`), and in a
  session over SSH or in a multiplexer's server, which carry no `TERM_PROGRAM` at all, the
  headline was plain text, so clicking it did nothing. g-line now follows Claude Code's own
  rule for drawing links, the one Claude Code 2.1.304 applies to every `Link`: `FORCE_HYPERLINK`
  first, then the terminals it knows (Ghostty, iTerm2, kitty, WezTerm, VS Code, Windows
  Terminal, Warp, JetBrains, tmux 3.4 or later). herdr, Zellij and SSH sessions get links
  with `FORCE_HYPERLINK=1` set where Claude Code starts; g-line says so once when it draws
  headlines as plain text. The reader prints a link's whole address once, for the terminal
  to find, instead of a link Claude Code would print twice.
- `/g-line open` (and `o` and `d` in the reader) on a Linux machine with no display copies
  the link, instead of trying `xdg-open` where no browser opens for you. A multiplexer's
  server started over SSH carries no SSH variables, so g-line used to try there.
- A link of up to 1000 characters is kept. A publisher's gift link carries a token and can run
  past the old 400-character cap, which dropped the item.
- **Cycling.** The row used to step through the feed every 8 seconds and start over, so with
  10 items the same headline came back every 80 seconds. Now headlines you haven't seen come
  first; a shown headline rests 30 minutes and shows at most 3 times a day; when every headline
  is resting the row holds still; the same headline never shows twice in a row, even across a
  feed refresh. Every session on the machine shares the counts. The README's Pulse section
  states the rules. The spinner, in the receipts-only layout, follows them too.
- The feed builder fills the page from the other sources' leftovers when 𝕏 is quiet, so the
  feed carries up to 15 items instead of stopping at 10.

## 0.6.8 (2026-10-20): the account line survives a busy machine

- On a loaded machine the `account_command` sometimes ran past its 5 seconds (one call measured
  5.5 s on a box with a load average near 94). The failure blanked the account, and the next
  try came ten minutes later, so a remote session could go without its account for long
  stretches. A command that fails or runs out of time now keeps the last reading and is tried
  again a minute later. A command that answers still says what is now known, an empty line
  included.

## 0.6.7 (2026-10-20): idle compaction shows even when no event reports it

- After Claude Code compacted an idle session, line 2 could still read `cache cold, next turn
  rebuilds 215k` under Claude Code's own "Compacted while idle, before the prompt cache
  expired". On a machine with managed settings, Claude Code's built-in security plugin sits
  ahead of user plugins and sends both `session.compact` and the `compaction` rows on past
  them, and the context count stays at the old size until the next request. So none of the
  signals g-line used reached it.
- While the session is idle, g-line now counts the messages the next request is built from
  (`$.session.messages({ as: "api" })`), every two minutes until it sees a compaction. A count
  that falls below half reads as one: `cache compacted`, with no size until the engine reports it.
- The context-count check from 0.6.4 also runs on the session's own refresh, not only on
  `session.measure`.
- The idle-compaction threshold follows Claude Code's floor: `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`
  below 100k counts as 100k.

## 0.6.6 (2026-10-20): a warm cache shows its size

- Line 2 reads `cache warm ~59m (57k)` while the cache is warm. Every request restarts the
  clock, so in a busy session the time always read about 59 minutes and said little. The size
  is what the next turn would rewrite if the cache lapsed. Narrow lines drop it first.

## 0.6.5 (2026-10-19): Pulse at your pace, without the sources you skip

- `pulse_speed`: `normal` moves Pulse to the next headline every 8 seconds, `slow` every 40,
  and `paused` holds one until you page in `/g-line news`. `v` in `/g-line settings`, or
  `/g-line set pulse_speed slow`. The spinner's headlines follow it too.
- `m` in `/g-line news` mutes the picked item's source on Pulse's row and the spinner; `m`
  again unmutes it. A muted source stays in the reader, marked muted. In config.json,
  `pulse_mute` lists them: `["𝕏"]` skips every post on 𝕏.

## 0.6.4 (2026-10-19): the cache line handles compaction

- After a compaction the cache line reads `compacted, next turn caches 31k`: the size of the
  summary the next turn writes. It used to keep timing the old conversation and, an hour
  later, warned `cache cold, next turn rebuilds 204k` about a conversation that was no longer
  there. This matters most with Claude Code's idle compaction, which summarises a long
  conversation shortly before an hour-long cache expires.
- A compaction counts even when no compaction event reaches the mod: if Claude Code's
  context count falls below half of the last request with no request in between, the cache
  line treats it as one.
- The heads-up before an hour-long cache goes cold says, when idle compaction covers the
  conversation, that Claude Code compacts it to a summary if you don't reply, instead of
  saying the next turn rebuilds it all. It reads `"idleCompaction"` from settings and
  `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` (200k unset), as Claude Code does.
- `/clear` forgets the cleared conversation's cache instead of counting it down.
- The `status` tool reports the cache state `compacted` in that case.

## 0.6.3 (2026-10-19): one headline at a time, on one row

- With a footer, Pulse's headline shows only on its row under the prompt. The spinner no
  longer carries a second, different headline at the same time; it does so only in the
  receipts-only layout, where there is no row.
- The row's headline is a link only in terminals known to draw OSC 8 links (Ghostty, iTerm2,
  WezTerm, VS Code) and not inside tmux. Elsewhere Claude Code prints a link's whole address
  after its text, which pushed the row onto a second line; there the headline is plain text,
  and `/g-line open` opens it.

## 0.6.2 (2026-10-19): headlines with emoji stay on one row

- Feed text is measured in terminal columns, not characters: an emoji or an East Asian wide
  character counts two. A post starting with 🚀 used to run one column over and wrap Pulse's
  row under the prompt onto a second line. The spinner and the reader now cut such headlines
  in the right place too.
- Variation selectors are dropped from feed text, so a symbol such as ❤ draws in its
  one-column form.
- The README shows the settings manager, the news reader and Pulse's row under the prompt,
  captured from a real session; screenshots draw emoji in colour, two columns wide.

## 0.6.1 (2026-10-16): the news reader keeps the feed's order

- `/g-line news` keeps the feed's own order, best first, instead of re-sorting by time; items
  since your last look are still marked new.
- The picked item shows the story a post on 𝕏 is about (`↳ …`), Hacker News points (`▲ 290`)
  and a link to the comments (`d` opens them), and a publisher's name with who found it
  (`Reuters via Techmeme`). A headline the text doesn't repeat is shown above it.
- The key row wraps instead of running off a narrow pane.

## 0.6.0 (2026-10-16): a settings manager, a news reader, and Pulse's row under the prompt

- **`/g-line settings`.** Every setting on one screen: its key, its value, where the value
  comes from (`default`, `config.json`, `/config`, `your choice`) and a `•` where it differs
  from a fresh install. One key flips it. `/g-line set <name> on|off`, `/g-line toggle <name>`,
  `/g-line reset [name]` and `/g-line set all on` do the same from the prompt.
- **Changes apply at once.** A change made in the pane or by command takes
  effect in the running session and reaches every other open session within 15 seconds, and
  so does an edit to `~/.config/g-line/config.json`: no restart. Turning on `claude_reads`
  registers the `status` tool for your next message; turning it off makes the tool answer
  that it's off (Claude Code can't take a tool back mid-session, so it's gone from the next
  session).
- **Pulse under the prompt.** With Pulse on, a dim row under line 2 shows one headline at a
  time, `𝕏 @handle · 2h:` first, moving on every 8 seconds, and the headline is a link
  (cmd-click). Turning Pulse on shows it within seconds. `/g-line open` opens the one showing.
- **`/g-line news`, the reader.** Every item, the picked one in full with its author, age,
  likes and link; `j`/`k`, `o`, `c`, `r`, `q`; items since your last look marked new. The
  feed's new optional fields are read when present: 0.5 readers ignore them, and 0.6 falls
  back to the title.
- **Where the ideas come from.** One table drives every setting, its toggle, its command name and
  its docs, like starship's per-module config; `/g-line toggle` is `starship toggle`. Showing
  where each value comes from is `git config --show-origin`; the `•` and per-setting reset are
  VS Code's "Modified" marker and "Reset Setting". Instant apply and the line itself as the
  preview come from ccstatusline's and p10k's live configurators, without their wizard; the
  hot reload of the config file is starship reading its config on every prompt. The reader's
  `j`/`k`/`o`/`r`/`q`, the expanded picked item and "new since last look" are newsboat's and
  circumflex's, in a pane that sizes itself to the room it gets.

## 0.5.2 (2026-10-16): posts on 𝕏 from the last hours, not the last week

- **Fresh posts on 𝕏.** Pulse now finds posts through the links Techmeme's front page and AI
  subreddits carry, as well as the Internet Archive, so they can be minutes old. A post has to
  be about AI itself, and either under 2 hours old, or gaining about 30 likes an hour (up to a
  day), or past 3,000 likes (up to 3 days). The strongest lead; two of the five slots go to the
  newest, so a quiet hour's posts aren't crowded out. At most two per story or author.
- **Every post shows its age:** `𝕏 @AnthropicAI · 3h:`, `· 40m`, `· 2d`.
- The feed rebuilds every 30 minutes.

## 0.5.1 (2026-10-15): posts on 𝕏 in Pulse

- **Pulse carries posts on 𝕏.** The feed now picks the best recent posts from @claudeai,
  @AnthropicAI and the Claude Code team (most likes, discounted by age; replies left out).
  On the spinner and in the pane they lead with the author, and with their age once a day
  old: `𝕏 @claudeai · 2d: Claude Dashboards and Claude Motion are in beta today…`. No X API
  key is involved; the feed finds posts through X's public embed pages and the Internet
  Archive's index, so it can trail X by a few days.
- **Maintainer picks can be just a link.** An X post's URL in `curated.json` is enough; the
  author and text are filled in.
- Anthropic news titles no longer end in "| Anthropic".

## 0.5.0 (2026-10-14): glanceline is now g-line

Live status and per-turn receipts. g-line is a mod only.

- **New name.** The plugin, the marketplace and the command are now `g-line`
  (`/plugin install g-line --marketplace lifeofgurpreet/g-line`). The repository moved to
  `lifeofgurpreet/g-line`, and GitHub redirects the old address. `/glanceline` still answers
  for this release, and `~/.config/glanceline/config.json` is still read. Day and week totals
  start again under the new name. See the README's upgrade section.
- **Two lines under the prompt (the new default).** Line 1, at the end of Claude Code's hint
  line, holds the gauges (`ctx 13% · 5h 1% · wk 79%!`). Line 2, g-line's own coloured row,
  holds the model and its **effort**, the **cache countdown** (back on screen, now `~59m`
  because it's an estimate), and what happens next (`wk out ~Thu 19:00, resets Fri 16:00`;
  projections are rounded). What line 1 can't fit moves to line 2 rather than vanishing. The
  footer labels (agents, compaction) move onto line 2. `lines: 1` keeps everything on the hint
  line, with `(shift+tab to cycle)` shortened to `⇧⇥` to make room. `lines: receipts` draws no
  footer at all, for people who keep another status line.
- **Receipts can say two things.** A turn whose first request rebuilt a cold cache says so
  (`cache cold · rebuilt 42k · API $0.31` in the demo), and when it also grew the context a
  lot, both facts show, for example `cache cold · rebuilt 42k · +45k context`.
- **The spinner shows the burn.** `3 tools · +4.1k ctx · 5h 74%` while a turn runs. Once calls
  keep failing, it leads with the tool and file: `⚠ 3× Edit failures on core.ts`. The toast
  says the same.
- **Pulse (opt-in).** `/g-line pulse` shows AI-dev headlines on turns that run past 15
  seconds, after the burn, and lists five in the pane with links. It's one static file from
  the repository's `pulse` branch, fetched at most every 45 minutes, with nothing sent.
  Headline text is cleaned of escape and control characters, and there's a five-second
  timeout. Off by default, so g-line makes no network requests unless you turn it on.
- **Settings in the pane.** Buttons for the layout, notifications, Pulse and the receipt style.
  Choices stick across sessions.
- **The cache heads-up shows the context at risk.** `Claude cache goes cold in 5m (148k of context at
  risk)`.
- **Claude can read the figures, if you let it** (`claude_reads: true`, off by default). A
  `status` tool returns a JSON snapshot with scope and basis, `null` for anything unknown, and
  no advice.
- **No fallback.** The Python `statusLine` script (`glanceline.py`, `install.sh`) is gone;
  g-line is a mod. If you installed the old script, `glanceline uninstall` restores your
  previous `statusLine`.
- Commands answer through toasts and put nothing into the conversation (Claude reads a
  command's text). `today $` leaves the default line (it shows with `today_budget`). The
  window's headroom leaves line 1, because it isn't the room before auto-compact.
- glanceline 0.3/0.4 installs update to a stub (`legacy/glanceline`) that keeps loading and says how to switch, instead of failing with "Plugin glanceline not found".
- `AGENTS.md`, `.claude/CLAUDE.md` and a project skill (`.claude/skills/g-line-dev`) explain
  the mod API surfaces g-line uses, so an agent can extend it without inventing old
  `statusLine` APIs.

## 0.4.0 (2026-10-14)

The receipt flags an unusual turn. No extra row.

- **Adaptive receipts** (the new default, `receipt: adaptive`). An ordinary turn closes
  with two quiet facts (`· API $0.13 · cache read 82%`). A turn that did something unusual
  leads with it, bold and in colour: `+86k context` (at least 8k tokens, or 2% of the
  window), `cache write 84k` (a large cache write the context's growth doesn't explain),
  `3 failed Bash calls`, `compacted 182k → 31k`, or `API $1.42 · 4x recent` (three times the
  median of the last attributable turns and 20 cents more). Each receipt is fixed when the
  turn closes. `short`, `full` and field lists still work, worded the same way.
- **Dollar figures with background agents.** When a background agent overlaps a turn, the session's cost growth
  isn't the turn's alone, so the receipt and spinner leave the dollar figure out. Costs read
  `API $0.75`. The share card's cache figure is now weighted by tokens over the whole session
  instead of an average of turn percentages. A cold-cache rebuild is recorded on its own
  turn, so a later turn can't take it.
- **A shorter hint line.** The default layout drops the git branch (add `git` to
  `segments` to keep it; glanceline then runs `git status` only when the branch is shown or
  the pane is open). A warm prompt cache stays off the line until under 15 minutes are left;
  `full` always shows it. `context` reads `ctx`, and "on track" is gone.
- **Warnings survive a narrow terminal.** A pace warning reads `5h 72% ! out ~10:03` (the
  `!` and `~` work without colour, as the line is drawn dim), keeps its words while calm
  segments narrow, and outlasts them, the model name first. The hint line now keeps room for
  Claude Code's `⏸ manual mode on` label, so the engine no longer cuts the line's end.
- **The spinner** says when a tool keeps failing: `· 5 tools · 2 failed Bash`.
- **Quieter defaults.** The pace coach and the `/compact` suggestion are off by default
  (`coach: true` brings them back). `/glanceline off` now silences toasts, notifications and
  suggestions too, not just the line. The compaction forecast says `compacts soon` instead
  of promising the next turn.
- `scripts/frames.py` records a tmux pane as timed frames and cuts them into the MP4 and GIF
  in the README, from real captures. New screenshots throughout.

## 0.3.0 (2026-10-13)

Everything new uses lines Claude Code already draws, so the screen gains no row.

- **A receipt for every turn.** The line that closes each turn (`Baked for 1m 4s`) adds what
  the turn cost at API prices, how much the prompt cache served and how many tools it ran
  (`receipt`: `short`, `full`, `off` or a field list; a `/config` row too).
- **Native notifications** through your own notification channel: five minutes before a
  one-hour cache goes cold, and when a usage window resets after you passed 80% of it. A
  long turn finishing and a background agent finishing can notify too (off by default).
  Where no channel takes it, the heads-up is a toast.
- **Agents in the footer.** `agents 2 running` joins the footer's mode labels while
  subagents or teammates are at work, from Claude Code's own agent list. A background agent
  that fails raises a toast. The pane lists each agent with its type, model, status and age.
- **Compaction forecast and log.** `compacts in ~3 turns` in the footer once the context
  passes 60% of the auto-compact threshold; a toast two turns out suggests `/compact` with a
  note (Tab starts it); each compaction is logged with its before and after size.
- **Spinner progress**: the running turn's cost so far, tools and agents.
- **Context breakdown** in the pane, counted locally like `/context`, naming MCP servers
  whose tool definitions take room but went unused this session.
- **Today and this week across sessions**, kept in the mod's own store (numbers only), with a
  seven-day sparkline in the pane, an optional `today` segment and a `today_budget`.
- **`/glanceline card`**: a share card of the session with a Copy as text button. It leaves
  out repository, branch, paths and account.
- **Repeated-failure warning**: one toast when the same tool call fails three times in a row
  (`tool_streak`). Tool calls are observed only, never gated or rewritten.
- **Pace coach**: when the 5-hour window is on pace to run out, the toast says how much
  slower would last until the reset and offers `/effort` or `/model` for Tab to take. It
  never changes the model or effort itself.
- `export_state` writes the figures as JSON for tmux, sketchybar and other bars (off by
  default). Usage windows of kinds glanceline doesn't know yet are listed in the pane.
- After `/clear` the line refills at once instead of waiting for the next response.
- The account (`account_command`) stays off unless configured, as before.

## 0.2.0 (2026-10-13)

- **One line under the prompt, no extra rows.** The band above the prompt is gone. The
  figures now ride at the end of Claude Code's own hint line under the prompt (the
  `PromptHint` site's `tail`), after the permission mode, so the mode label and the
  engine's pills stay live. Everything fits one line: segments narrow together and the
  least important drop first, measured against the room the hint leaves. The `[-]`
  collapse control and the blank spacer row went with the band.
- **The account folds into the line.** `account_command`'s output is the last segment,
  shortened to the address (`account you@example.com (via my-accounts)` reads `you@example.com`),
  and drops before the limits on narrow terminals. It stays off unless configured.
- **The fallback steps aside reliably.** The mod keeps `~/.cache/glanceline/live/<session
  id>` fresh every 15 s, and `glanceline.py` prints nothing while that file is under a
  minute old. The old `GLANCELINE_MOD` environment variable never reached the status line
  process, so both used to draw.
- `/glanceline off` and `on` hide and show the line. Toasts and the details pane are unchanged.

## 0.1.0 (2026-10-12)

First release.

- **The mod**: a live band above the prompt (one line under it since 0.2.0) with model and effort, context left, the
  5-hour and weekly windows with a pace projection (`5h 72%, out at 10:03`), gateway spend,
  a prompt cache countdown and the git branch. It updates from Claude Code's pushed usage
  figures, with no polling.
- **Heads-up toasts** before the prompt cache goes cold and when a usage window is on pace
  to run out before it resets. Each one fires once.
- **`/glanceline`** opens a details pane. `/glanceline off` and `on` hide and show the band.
- Presets `minimal`, `default` and `full`, a custom `segments` layout, Nerd Font icons, and
  an `account_command` plug-in line.
- Width-aware layout: every segment has a wide, medium and short form, and the least
  important segments drop first.
- **The status line fallback** (`glanceline.py`): the same segments for any Claude Code
  version, using only the Python 3.8+ standard library. `install` changes only the
  `statusLine` key, after a backup. `uninstall` restores the previous value, byte for byte
  when nothing else changed. The fallback steps aside while the mod draws the same session.
- One golden file (`tests/cases.ts`) keeps the mod and the fallback in agreement.
