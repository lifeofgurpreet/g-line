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
  .top, .lede, .get, .keys, .slot, .ruler, .edge, .paper { display: none !important }
  .hero { padding: 48px 0 30px !important }
  .machine { padding-bottom: 16px !important; border-radius: 8px !important }
  .caret { background: none !important }` })
await page.evaluate(() => document.fonts.ready)
for (const act of ['lunch', 'turn']) await page.locator(`[data-act=${act}]`).evaluate(key => key.click())
await page.waitForTimeout(300)
await page.screenshot({ path: fileURLToPath(new URL('src/og.png', import.meta.url)) })
await browser.close()
