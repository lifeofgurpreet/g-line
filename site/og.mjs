// Draws src/og.png, the picture shown when the page is shared: the page's own terminal after a cold
// turn. Needs a running copy of the page: node og.mjs <playwright module> <address>
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const [, , playwright, address] = process.argv
const { chromium } = createRequire(import.meta.url)(playwright)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, bypassCSP: true, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' })
await page.goto(address)
await page.addStyleTag({ content: `
  .notes, .top, .lede, .get, .keys, .slip, .tabs, .panel, .says, .snap, .slot, .ruler, .edge, .paper { display: none !important }
  .hero { padding: 48px 0 30px !important }
  .machine { padding-bottom: 16px !important; border-radius: 8px !important; width: fit-content !important; margin-left: 24px !important }
  .caret { background: none !important }` })
await page.evaluate(() => document.fonts.ready)
// Lunch first, to its end: a turn sent before the cache lapses would be a reply in time.
for (const [act, until] of [['lunch', 'cache cold'], ['turn', 'rebuilt']]) {
  await page.locator(`[data-act=${act}]`).evaluate(key => key.click())
  await page.waitForFunction(text => document.querySelector('.machine .screen').textContent.includes(text), until, { timeout: 60_000 })
  await page.waitForTimeout(1500)
}
await page.screenshot({ path: fileURLToPath(new URL('src/og.png', import.meta.url)) })
await browser.close()
