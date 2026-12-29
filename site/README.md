# The g-line page

The page at https://gline.lifeofgurpreet.com. Its terminal, its section drawings and its sample
dashboard are drawn by the mod's own code in `../hooks`, so they can't show a line g-line
wouldn't draw. The session it plays is made up.

```sh
bun install
bun test ./test      # the played session, at every width a visitor can drag to
bun run types        # checks the page's own types
bun build.ts         # writes dist/
bunx wrangler@4.177.0 dev
```

| File | What it holds |
| --- | --- |
| `src/session.ts` | The played session: tokens, prices, the clock, and the screen drawn from them |
| `src/draws.ts` | The drawings inside the sections: the bill, the week, the other sessions, the guard's rules |
| `src/compare.ts` | The comparison. Check every cell again before changing its date |
| `src/term.ts` | Drawn lines as HTML |
| `src/page.ts` | The browser's part: buttons, sliders, width, copying, the page's own receipts |
| `src/index.html`, `src/style.css` | Words and looks |
| `build.ts` | Prints the first frame into the HTML, cuts the fonts down, writes `version.json` |

Prices are Anthropic's for Claude Opus 5.6 (`PRICE` in `src/session.ts`). When they change,
change them there and in the first section's text.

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
