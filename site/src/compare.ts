// The comparison, from each project's own documentation. Check every cell again before changing the date.
export const CHECKED = '2 January 2027'
const HEAD = ['', 'g-line', 'claude-hud', 'ccstatusline', 'claude-powerline', 'ccusage']
const LINKS = ['', 'lifeofgurpreet/g-line', 'jarrodwatts/claude-hud', 'sirmalloc/ccstatusline', 'Owloops/claude-powerline', 'ccusage/ccusage']
const NOT = 'Not documented'
export const ROWS = [
  ['What it is', 'Claude Code mod', 'Plugin that sets up a status line command', 'Status line command', 'Status line command', 'Usage reports in the shell, with a status line command'],
  ['Where it draws', 'The hint line, one row under it, the spinner, each turn\'s closing line', 'Its status lines, two by default', 'Its status lines, configurable', 'Its status lines, in four styles', 'Its status line, and separate reports'],
  ['A receipt on each turn\'s own line', 'Yes', NOT, NOT, NOT, NOT],
  ['Model and effort', 'Yes', 'Yes, effort optional', 'Yes, as widgets', 'Yes, effort optional', 'Yes, effort if supplied'],
  ['Prompt cache countdown', 'Yes', 'Optional', 'Yes, as a widget', 'Optional', NOT],
  ['Limits with pace', 'Yes, an estimate', 'Usage, optional pace alert', 'Usage and pace widgets', 'Usage, optional even-spend pace', 'Block cost, time and burn rate'],
  ['When limits run out', 'Projected time, both windows', 'Optional pace warning', 'Projected time, 5-hour and weekly', 'Optional even-pace figure', 'Projected 5-hour block usage'],
  ['History', 'Receipts in the scrollback; today, this week and a 14-day dashboard', 'Optional cost ledger', 'Session and compaction widgets', 'Today and month budgets', 'Daily, weekly, monthly, per session'],
  ['Where activity comes from', 'Claude Code\'s own events', 'Status data; optional lines read the transcript', 'Status data, transcript and usage API, by widget', 'Status data and local transcripts, by feature', 'Logs and hook data'],
]
// What each is the one to pick for, said first.
const PICKS = ['', '', 'A configurable overview of the session.', 'A line of your own, built from many widgets.', 'A styled layout, with daily and monthly budgets.', 'Looking back: usage by day, week and month, in the shell.']
const link = (i: number) => `<a href="https://github.com/${LINKS[i]}">${HEAD[i]}</a>`
export const picksHtml = () => `<dl class="facts picks">${PICKS.map((what, i) => (what ? `<div><dt>${link(i)}</dt><dd>${what}</dd></div>` : '')).join('')}</dl>`
export const compareHtml = () => `<table class="compare"><thead><tr>${HEAD.map((h, i) => `<th scope="col">${i ? link(i) : h}</th>`).join('')}</tr></thead><tbody>`
  + ROWS.map(([name, ...cells]) => `<tr><th scope="row">${name}</th>${cells.map((c, i) => `<td data-h="${HEAD[i + 1]}">${c}</td>`).join('')}</tr>`).join('') + '</tbody></table>'
