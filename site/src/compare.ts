// The comparison, from each project's own documentation. Check every cell again before changing the date.
export const CHECKED = '29 December 2026'
const HEAD = ['', 'g-line', 'claude-hud', 'ccstatusline', 'claude-powerline', 'ccusage']
const LINKS = ['', 'lifeofgurpreet/g-line', 'jarrodwatts/claude-hud', 'sirmalloc/ccstatusline', 'Owloops/claude-powerline', 'ccusage/ccusage']
const ROWS = [
  ['Draws on', 'Claude Code\'s own lines, and one row', 'Its own status lines', 'Its own status lines', 'Its own status line', 'Reports in the shell, and a status line (beta)'],
  ['Receipt on each turn', 'Yes', 'Not documented', 'Not documented', 'Not documented', 'Not documented'],
  ['Cache countdown', 'Yes', 'Optional', 'Yes, as a widget', 'Optional', 'Not documented'],
  ['When limits run out', 'Projected time, both windows', 'Usage and reset times', 'Projected time, 5-hour window', 'Ahead or behind an even pace', 'Burn rate of the 5-hour block'],
  ['Best at', 'Finding the turn that did it', 'Seeing tools, agents and todos', 'Building your own line from many widgets', 'Good looks, daily and monthly budgets', 'Daily and monthly reports'],
]
export const compareHtml = () => `<table class="compare"><thead><tr>${HEAD.map((h, i) => `<th scope="col">${i ? `<a href="https://github.com/${LINKS[i]}">${h}</a>` : ''}</th>`).join('')}</tr></thead><tbody>`
  + ROWS.map(([name, ...cells]) => `<tr><th scope="row">${name}</th>${cells.map((c, i) => `<td data-h="${HEAD[i + 1]}">${c}</td>`).join('')}</tr>`).join('') + '</tbody></table>'
