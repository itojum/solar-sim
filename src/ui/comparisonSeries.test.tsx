import { countryLimit } from './countryLimit'
import { WorldStats } from './WorldStats'
import { NationalPopulation } from './NationalPopulation'
import { PageSize } from './Pages'
import type { Save } from '../worker/types'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import type { Sample } from '../worker/types'
import Analysis from './Analysis'
import { start, visit } from './navigation'
import {
  compareRange,
  compareRatio,
  logTicks,
  nationSeries,
} from './comparisonSeries'

const rows = [
  { day: 10, data: { large: [1e9], small: [0] } },
  { day: 20, data: { large: [1e9], small: [0] } },
  { day: 30, data: { large: [1e9], small: [] } },
  { day: 40, data: { large: [1e9], small: [8] } },
  { day: 40.00001, data: { large: [1e9], small: [10] } },
]
it('distinguishes independence, measured zero and missing samples, marking isolated runs', () => {
  const small = nationSeries(rows, { id: 'small', founded: 20 }, 0)
  expect(small.values).toEqual([null, 0, null, 8, 10])
  expect(small.markers).toEqual([1, 3])
  expect(compareRange([small], rows.length)).toEqual({
    hasData: true,
    start: 1,
    log: false,
  })
  const none = nationSeries(rows, { id: 'small', founded: 20 }, 1)
  expect(compareRange([none], rows.length).hasData).toBe(false)
  const latest = nationSeries(rows, { id: 'small', founded: 40 }, 0)
  expect(compareRange([latest], rows.length).start).toBe(3)
  expect(latest.values.slice(3)).toEqual([8, 10])
})
it('makes a single founding sample visible even after years of history', () => {
  const one = nationSeries(rows.slice(0, 4), { id: 'small', founded: 40 }, 0)
  expect(one.markers).toEqual([3])
  expect(compareRange([one], 4)).toEqual({
    hasData: true,
    start: 2,
    log: false,
  })
})
it('offers log scaling for colonies vs Earth without losing zero or changing original values', () => {
  const both = ['small', 'large'].map((id) =>
    nationSeries(rows, { id, founded: 10 }, 0),
  )
  expect(compareRange(both, rows.length).log).toBe(true)
  expect(compareRatio(10, 1e9, true)).toBeGreaterThan(0.1)
  expect(compareRatio(10, 1e9, false)).toBe(1e-8)
  expect(compareRatio(0, 1e9, true)).toBe(0)
  expect(compareRatio(0, 0, true)).toBe(0)
  const ticks = logTicks(1e9, 240)
  expect(ticks[0]).toBe(0)
  expect(ticks.length).toBeGreaterThan(4)
  for (let i = 1; i < ticks.length; i++) {
    expect(
      compareRatio(ticks[i], 1e9, true) - compareRatio(ticks[i - 1], 1e9, true),
    ).toBeGreaterThanOrEqual(30 / 240)
  }
})
it('starts the national graph with just the chosen country and preserves measured zero', () => {
  const world = createWorld(2026)
  const day = world.day
  world.day += 30
  const series: Sample[] = [
    { day, data: { f0: [1] } },
    { day: world.day, data: { f0: [0], f2: [1e9] } },
  ]
  world.day += 365
  series.push({ day: world.day, data: { f0: [789] } })
  const noop = () => {}
  const html = renderToStaticMarkup(
    <Analysis
      save={{ version: 1, world, series }}
      nav={visit(start, { section: '国別統計', page: '人口', nation: 'f0' })}
      navigate={noop}
      jump={noop}
      send={noop}
      openBase={noop}
      openShip={noop}
    />,
  )
  expect(html).toContain('0人')
  expect(html).not.toContain('789人')
  expect(html).not.toContain(world.factions.f2.name)
  expect(html).toContain('対数')
  expect(html).toContain('人口の推移')
  expect(html).toContain('比較する国を追加')
  expect(html).not.toMatch(/全ての国|選んだ国/)
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
})

it('reads annual nominal GDP in Cr without substituting production for missing GDP', () => {
  const series = [undefined, 0, 12].map((value, day) => ({
    day,
    data: { f0: [100, 500] },
    gdp:
      value == null ? undefined : { nation: { f0: value }, base: {}, body: {} },
  }))
  expect(nationSeries(series, { id: 'f0', founded: 0 }, 1, 4).values).toEqual([
    null,
    0,
    48,
  ])
})

it('does not enumerate all countries even when few remain or the page size is raised', () => {
  const world = createWorld(2026)
  const save: Save = { version: 1, world, series: [] }
  for (const count of [6, 4, 3, 2]) {
    world.factions = Object.fromEntries(
      Object.entries(world.factions).slice(0, count),
    )
    const limit = Math.min(4, count - 1)
    expect(countryLimit(world)).toBe(limit)
    const html = renderToStaticMarkup(
      <PageSize.Provider value={100}>
        <WorldStats
          save={save}
          page="技術・軍事"
          years={0}
          goNation={() => {}}
          goBody={() => {}}
        />
      </PageSize.Provider>,
    )
    expect(
      Object.values(world.factions).filter((f) => html.includes(f.name)),
    ).toHaveLength(limit)
    expect(html).toContain('国家の次のページ')
    const chart = renderToStaticMarkup(<NationalPopulation save={save} />)
    expect(chart).toContain('比較する国を追加')
    expect(chart).not.toMatch(/初期国|現存国/)
    expect(
      Object.values(world.factions).filter((f) => chart.includes(f.name)),
    ).toHaveLength(1)
  }
})
