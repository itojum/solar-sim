import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createWorld } from '../sim'
import { regionKey } from '../sim/baseIndex'
import { surfaceStores } from '../sim/region'
import { products } from '../sim/products'
import { recordClosing } from '../worker/series'
import type { Save } from '../worker/types'
import Analysis from './Analysis'
import { back, start, switchView, visit, type Navigation } from './navigation'

const noop = () => {}
function show(save: Save, nav: Navigation) {
  return renderToStaticMarkup(
    <Analysis
      nav={nav}
      save={save}
      navigate={noop}
      jump={noop}
      send={noop}
      openBase={noop}
      openShip={noop}
    />,
  )
}

it('links the country and body breakdowns to one market with a separate chart and back navigation', () => {
  const world = createWorld(2026)
  const japan = Object.values(world.factions).find((f) => f.name === '日本')!
  const [a, b, ...others] = surfaceStores(world, japan.id, 'earth')
  for (const site of others) site.stock.water = 1
  a.stock.water = 100
  // Japan has three cities: 100 + 49 + 1.
  b.stock.water = 49
  const quantity = (n: number) => products.map((_, i) => (i === 0 ? n : 0))
  world.ground = {
    day: world.day,
    transit: [],
    flows: {
      [a.id]: {
        ordered: quantity(80),
        unmet: quantity(50),
        alternate: quantity(0),
        exports: quantity(70),
        curtailed: quantity(50),
      },
    },
  }
  const save: Save = {
    regionDetail: regionKey(japan.id, 'earth'),
    world,
    version: 4,
    series: recordClosing(world, [], []),
  }
  const country = visit(start, {
    section: '国別統計',
    page: '天体別',
    nation: japan.id,
  })
  const body = visit(start, {
    section: '天体統計',
    page: '国別',
    body: 'earth',
  })
  expect(show(save, country)).toContain('地球の地域市場を開く')
  const regions = show(save, body)
  expect(regions).toContain('国の次のページ')
  expect(regions).toContain('の地域市場を開く')
  expect(regions.match(/の地域市場を開く/g)).toHaveLength(10)
  const detail = visit(country, { page: '地域市場' })
  const html = show(save, detail)
  expect(html).toContain('地上の共有在庫と取引')
  expect(html).toContain(
    '<td>150</td><td>0</td><td>80</td><td>50</td><td>0</td><td>70</td><td>50</td>',
  )
  expect(html).toContain(a.name)
  expect(html).toContain(b.name)
  expect(back(detail)).toEqual(country)
  const history = switchView(detail, false)
  expect(history.current.page).toBe('地域市場の推移')
  const chart = show(save, history)
  expect(chart).toContain('地球のGDP推移')
  expect(chart).not.toContain('地上の共有在庫と取引')
  expect(switchView(history, true).current).toEqual(detail.current)
})
