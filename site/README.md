# The g-line page

The page at https://gline.lifeofgurpreet.com. It runs the mod itself: `../hooks/register.tsx`, bundled as it is, inside a
small made-up Claude Code. So the page can't show a line g-line wouldn't draw, and every switch, command and key on it is
g-line's own. The sessions it plays are made up.

```sh
bun install
bun test ./test      # plays the mod through every button, switch and command, at every width a visitor can drag to
bun run types        # checks the page's own types
bun build.ts         # writes dist/
bunx wrangler@4.177.0 dev
```

| File | What it holds |
| --- | --- |
| `mod.ts` | Bundles `../hooks/register.tsx` into `src/gen/mod.js` (not committed), one fresh copy for each session |
| `src/engine.ts` | The made-up Claude Code: the `$` a mod is handed, with its clock, store, tokens, prices, cache and usage windows |
| `src/tape.ts` | One session: the turns it can play, the commands, the prompt, and the screen drawn from them |
| `src/scenes.ts` | The sessions the sections start from: keep-warm, three at once, the guard, the headlines, a warning, the receipts |
| `src/parts.ts` | The 18 switches, and the config.json they come to |
| `src/glass.ts` | A terminal on the page: typing, panes, toasts, width |
| `src/screen.ts`, `src/term.ts` | What the mod draws as lines, and lines as HTML |
| `src/draws.ts` | The drawings inside the sections: the bill, the week, the cache |
| `src/shots.ts` | The captures of real sessions, from `../docs` |
| `src/compare.ts` | The comparison. Check every cell again before changing its date |
| `src/page.ts` | The browser's part: buttons, dials, switches, copying, saving a picture |
| `src/index.html`, `src/style.css` | Words and looks |
| `build.ts` | Runs the mod to print the first frames into the HTML, cuts the fonts down, writes `version.json` |

When the mod starts using something new from `$`, `src/engine.ts` needs it too. A call the mod catches and logs as a fault
ends up in `engine.faults`, and the tests want that list empty.

Prices are Anthropic's (`src/engine.ts`). When they change, change them there and in the first section's text.

The page makes one request of its own, and only when a visitor turns Pulse on: the headlines file on GitHub, the one the
mod fetches. `src/_headers` allows that address and no other.

Fonts come from npm at build time (Iosevka and Departure Mono, both under the SIL Open Font
License), so `/plugin install` doesn't carry them. Keep pictures out of this folder for the same reason: an
install copies the whole repository.

To deploy a commit that is on `main`:

```sh
COMMIT=$(git rev-parse HEAD) KEEP=1 bun build.ts
bunx wrangler@4.177.0 deploy
```

`KEEP=1` ships the live page's script and fonts once more, because some places go on serving the old HTML for a
minute or two. To go back, `bunx wrangler@4.177.0 rollback`. `src/_headers` says `no-transform` for the HTML; without it Cloudflare adds its analytics
script to the pages for visitors outside the EU.

Hosted as static files on Cloudflare Workers (`wrangler.jsonc`). `/version.json` names the commit
the page was built from, and `/health` answers when it is up.
