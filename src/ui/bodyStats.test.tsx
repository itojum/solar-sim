import { start, visit } from './navigation'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { bodyPopulation, bodySummary, systemShares } from '../sim/bodyStats'
import type { Save } from '../worker/types'
import { populationRows } from './populationRows'
import Analysis from './Analysis'

it('counts residents separately from visitors, stocks and facilities by body', () => {
  const w = createWorld(2026)
  w.bases.b0.visitors = 456
  const bases = Object.values(w.bases)
  const earth = bodySummary(w, 'earth')
  expect(earth.visitors).toBe(456)
  expect(earth.residents).toBe(
    Math.round(bases.reduce((sum, b) => sum + b.population, 0)),
  )
  expect(earth.units).toBe(
    bases.reduce(
      (sum, b) => sum + b.facilities.length + Number(!!b.habitat),
      0,
    ),
  )
  expect(earth.stock.fuel).toBeCloseTo(
    bases.reduce((sum, b) => sum + b.stock.fuel, 0),
  )
  expect(bodyPopulation(w)).toEqual({ earth: earth.residents })
  expect(bodySummary(w, 'titan').bases).toHaveLength(0)
})
it('never invents pre-migration observations and preserves same-day changes', () => {
  const w = createWorld(2026)
  const save: Save = {
    version: 4,
    world: w,
    series: [{ day: w.day - 1, data: {} }],
  }
  expect(populationRows(save)).toEqual([
    { day: w.day, population: bodyPopulation(w) },
  ])
  save.series.push(
    { day: w.day, data: {}, population: { mars: 3 } },
    { day: w.day, data: {}, population: { mars: 6 } },
  )
  const rows = populationRows(save)
  expect(rows).toHaveLength(2)
  expect(rows[1].day).toBeGreaterThan(rows[0].day)
  expect(rows[1].population.mars).toBe(6)
})
it('shows a linked body even without previous records', () => {
  const noop = () => {}
  const html = [['基本情報'], ['天体環境'], ['人口'], ['資源', '備蓄']]
    .map(([page, part]) =>
      renderToStaticMarkup(
        <Analysis
          save={{ version: 4, world: createWorld(2026), series: [] }}
          nav={visit(start, {
            section: '天体統計',
            page,
            part,
            body: 'europa',
          })}
          navigate={noop}
          inspectBody={noop}
          jump={noop}
          openShip={noop}
          send={noop}
          openBase={noop}
        />,
      ),
    )
    .join('')
  for (const label of [
    'エウロパのみ',
    '地球を除く',
    '資源備蓄',
    '環境と技術',
    '船舶の動き',
    '天体を見る',
  ])
    expect(html).toContain(label)
  expect(html).not.toMatch(/NaN|undefined/)
})

it('counts completed interbody shipments only and leaves an empty denominator undefined on screen', () => {
  const w = createWorld(17)
  expect(systemShares(w, 'earth').out).toBeNull()
  w.flows = {
    'earth|moon': { ...w.bases.b0.stock },
    'moon|earth': { ...w.bases.b0.stock },
    'earth|earth': { ...w.bases.b0.stock },
  }
  expect(systemShares(w, 'moon')).toEqual({
    population: 0,
    production: 0,
    out: 0.5,
    inbound: 0.5,
  })
})
