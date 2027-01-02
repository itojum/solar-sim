import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createWorld, step } from '../sim'
import { laborSnapshot } from '../sim/labor'
import type { Base } from '../sim/types'
import type { Save } from '../worker/types'
import { LaborStats } from './LaborStats'
import { Living } from './Living'
import { laborMetrics, laborTotals, pay } from './businessData'
import { date } from './common'

function labor(
  force: number,
  employed: number,
  payroll: number,
): Base['labor'] {
  return {
    force,
    employed,
    payroll,
    incomeTax: payroll * 0.2,
    unemployed: force - employed,
    unemployment: 1 - employed / force,
    reference: 0.2,
    automation: 1,
  }
}
it('sums payroll and jobs before computing average wages and unemployment, excluding robotic or abandoned sites', () => {
  const world = createWorld(17)
  const [a, b, c, d] = Object.values(world.bases)
  a.labor = labor(100, 80, 12)
  b.labor = labor(20, 10, 6)
  c.labor = d.labor = labor(100, 90, 18)
  c.unmanned = true
  d.status = 'abandoned'
  const bases = [a, b, c, d]
  const totals = laborTotals(bases)!
  expect(totals.slice(0, 3)).toEqual([120, 90, 18])
  const result = laborMetrics(totals)
  expect(result).toMatchObject({ unemployment: 25, unemployed: 30, wage: 0.2 })
  expect(result.net).toBeCloseTo(0.16)
  const html = renderToStaticMarkup(<Living bases={bases} />)
  for (const t of [
    '雇用者数',
    '120 人',
    '90 人',
    '25.0%',
    '0.2 Cr',
    '所得の購買力',
    '加重幾何平均',
    '医療・介護',
    '消費の充実度',
    '余暇',
    '安全',
  ])
    expect(html).toContain(t)
})
it('shows unreported wages before the first closing, including legacy saves and empty cohorts', () => {
  const world = createWorld(17)
  const b = world.bases.b0
  delete b.labor
  const save: Save = {
    world,
    version: 1,
    series: [{ day: world.day, data: {} }],
  }
  const page = () =>
    renderToStaticMarkup(<LaborStats save={save} id={b.id} bases={[b]} />)
  expect(page()).toContain('未集計')
  expect(renderToStaticMarkup(<Living bases={[b]} />)).toContain(
    '雇用・賃金は未集計',
  )
  expect(laborMetrics([0, 0, 0, 0])).toMatchObject({
    unemployment: null,
    wage: null,
    net: null,
  })
  b.unmanned = true
  expect(page()).toContain('有人拠点なし')
  expect(page()).not.toMatch(/undefined|NaN|Infinity/)
})
it('preserves the selected historical scope even when ownership changes, without rounding small salaries to zero', () => {
  const world = createWorld(17)
  const b = world.bases.b0
  world.usdPerCr = 2
  b.labor = labor(120, 100, 0.00321)
  const save: Save = {
    world,
    version: 1,
    series: [
      { day: world.day, data: {} },
      {
        day: world.day + 30,
        data: {},
        labor: { f0: [800, 405, 20, 4], earth: [3000, 1000, 50, 10] },
      },
      {
        day: world.day + 60,
        data: {},
        labor: { f0: [801, 406, 20, 4], earth: [3001, 1001, 50, 10] },
      },
    ],
  }
  const page = (id: string) =>
    renderToStaticMarkup(<LaborStats save={save} id={id} bases={[b]} />)
  for (const v of [
    '労働人口・雇用の推移',
    '所得税',
    '平均手取り月給',
    '0.0000642 Cr',
    date(world.day + 60),
    '406 人',
  ])
    expect(page('f0')).toContain(v)
  expect(page('f0')).not.toContain('1,001 人')
  expect(page('earth')).toContain('1,001 人')
  // The base has no records of its own before this closing.
  expect(page('b0')).toContain('30日ごとに')
  expect(pay(0.0000123)).not.toBe('0')
  expect(pay(0.0000000123)).toBe('0')
})
it('renders actual labor snapshots for countries, bodies and bases', () => {
  const world = createWorld(17)
  const save: Save = { world, version: 1, series: [] }
  for (let i = 1; i <= 60; i++) {
    step(world)
    if (i % 30 === 0)
      save.series.push({
        day: world.day,
        data: {},
        labor: laborSnapshot(world),
      })
  }
  const b = world.bases.b0
  for (const id of [b.id, b.ownerId, b.bodyId]) {
    const bases = Object.values(world.bases).filter((x) =>
      [x.id, x.bodyId, x.ownerId].includes(id),
    )
    const html = renderToStaticMarkup(
      <LaborStats save={save} bases={bases} id={id} />,
    )
    expect(html).toContain('労働人口・雇用の推移')
    expect(html).not.toMatch(/未集計|NaN|undefined|Infinity/)
  }
})
it('uses paid headcount for settled pay and current jobs for unemployment, including mixed old and new records', () => {
  const world = createWorld(17)
  const [a, b] = Object.values(world.bases)
  world.usdPerCr = 3
  a.labor = labor(100, 0, 10)
  a.labor!.paidWorkers = 50
  b.labor = labor(20, 10, 2)
  const result = laborMetrics(laborTotals([a, b])!)
  expect(result).toMatchObject({
    paidWorkers: 60,
    employed: 10,
    unemployed: 110,
    wage: 0.2,
    net: 0.16,
  })
  expect(laborMetrics([100, 0, 10, 2, 50])).toMatchObject({
    unemployment: 100,
    wage: 0.2,
    net: 0.16,
  })
  expect(laborMetrics([100, 50, 0, 0, 0]).wage).toBeNull()
  const save: Save = {
    world,
    version: 1,
    series: [
      { day: world.day, data: {}, labor: { f0: [100, 50, 10, 2] } },
      { day: world.day + 30, data: {}, labor: { f0: [100, 0, 10, 2, 50] } },
    ],
  }
  const page = renderToStaticMarkup(
    <LaborStats save={save} id="f0" bases={[a, b]} />,
  )
  expect(page).toMatch(/給与受取人数<\/span><b[^>]*>60 人/)
  expect(page).toContain('労働人口・雇用の推移')
  expect(page).toContain('0.6 Cr')
})
it('separates current local jobs from historical pay and uses only credits', () => {
  const world = createWorld(17)
  const b = world.bases.b0
  world.usdPerCr = 2
  b.labor = labor(12, 10, 1)
  const save: Save = {
    world,
    version: 1,
    series: [
      { day: world.day, data: {}, labor: { b0: [15, 11, 1, 0.2] } },
      { day: world.day + 30, data: {}, labor: { b0: [12, 10, 1, 0.2] } },
    ],
  }
  const page = (part: 'detail' | 'statistics') =>
    renderToStaticMarkup(
      <LaborStats part={part} id={b.id} bases={[b]} save={save} />,
    )
  const detail = page('detail')
  expect(detail).toContain('0.2 Cr')
  expect(detail).toContain('0.16 Cr')
  expect(detail).toContain('給与受取人数')
  expect(detail).not.toContain('所得税（30日）')
  expect(detail).not.toMatch(/laborTrends|米ドル/)
  const history = page('statistics')
  expect(history).toContain('労働人口・雇用の推移')
  expect(history).not.toMatch(/laborSummary|<span>給与受取人数|米ドル/)
})

it('computes the farm share after summing employed people, including period averages', () => {
  const world = createWorld(2026)
  const bases = [world.bases.b0, world.bases.b1]
  const save: Save = { world, version: 1, series: [] }
  const page = () =>
    renderToStaticMarkup(<LaborStats save={save} bases={bases} id="earth" />)
  bases[0].labor = labor(120, 100, 5)
  bases[1].labor = labor(350, 300, 10)
  bases[0].businesses!.農場.workers = 50
  bases[1].businesses!.農場.workers = 30
  expect(page()).toMatch(/農業就業率<\/span><b>20(?:\.0+)?%/)
  bases[0].labor!.periodFarmWorkers = 90
  expect(page()).toMatch(/農業就業率<\/span><b>30(?:\.0+)?%/)
  bases[1].labor!.periodFarmWorkers = null
  expect(page()).toContain('農業就業率</span><b>―')
})
