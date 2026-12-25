import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { SatelliteAtlas } from './SatelliteAtlas'
import { Satellites } from './Satellites'
import { childrenOf, moons } from '../data/moons'
import { satelliteDistance } from '../render/satelliteScale'
import { names } from './common'
const w = createWorld(2026)
it('includes Earth’s Moon plus all 24 satellites, filterable by primary', () => {
  const html = renderToStaticMarkup(<SatelliteAtlas w={w} />)
  expect(html).toContain('25 / 25')
  expect(html).not.toMatch(/NaN|undefined/)
  for (const id of ['moon', ...Object.keys(moons)])
    expect(html).toContain(names[id] + 'を観察')
  const saturn = renderToStaticMarkup(<SatelliteAtlas w={w} initial="saturn" />)
  expect(saturn).toContain('8 / 25')
  expect(saturn).toContain('ミマス')
  expect(saturn).not.toContain('フォボス')
})
it('keeps solid parent surfaces and shows short periods in hours', () => {
  const html = renderToStaticMarkup(
    <Satellites w={w} body="mars" choose={() => {}} />,
  )
  expect(html).toContain('フォボス')
  expect(html).toContain('7.65 時間')
  expect(html).not.toContain('固体表面がない')
})
it('keeps all compressed paths ordered and bounded', () => {
  for (const parent of new Set(Object.values(moons).map((m) => m.parent))) {
    let last = 0
    for (const id of childrenOf(parent)) {
      const r = satelliteDistance(parent, moons[id].a)
      expect(r).toBeGreaterThan(last)
      expect(r).toBeLessThan(250)
      last = r
    }
  }
})
