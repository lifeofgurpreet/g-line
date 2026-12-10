import { expect, test } from 'claude-code/testing'
import { parseStore, storeFile } from '../hooks/store'

test('the snapshot path belongs to this g-line load and config directory', async () => {
  expect(await storeFile('/cfg', 'g-line@skills-dir')).toBe('/cfg/plugins/store/g-line_skills-dir-bb243e3d8800.json')
  expect(await storeFile('/cfg', 'g-line@inline')).toBe('/cfg/plugins/store/g-line_inline-c879a8de8561.json')
  expect(await storeFile('/cfg', 'land-warm@claude-plugin-test')).toBe('/cfg/plugins/store/land-warm_claude-plugin-test-64cff7679215.json')
  expect(await storeFile('/cfg', '../../other@skills-dir')).toBeUndefined()
  expect(await storeFile('/cfg', 'g-line@../../other')).toBeUndefined()
})

test('the snapshot keeps stored key values and refuses an incomplete file', () => {
  const rows = parseStore('{"d:2025-10-01:one":{"cost":1},"settings":{},"__proto__":"a key"}')
  expect(rows?.get('d:2025-10-01:one')).toEqual({ cost: 1 })
  expect(rows?.get('__proto__')).toBe('a key')
  expect(parseStore('{"d:')).toBeUndefined()
  expect(parseStore('[]')).toBeUndefined()
})
