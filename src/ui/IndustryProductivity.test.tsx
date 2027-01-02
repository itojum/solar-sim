import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createWorld, step } from '../sim'
import { YEAR } from '../sim/core'
import {
  productivityRows,
  worldProductivity,
} from '../sim/industryProductivity'
import { captureClosing, summarize } from '../worker/periods'
import { IndustryProductivity } from './IndustryProductivity'

it('reconciles world real value added after the first close', () => {
  const w = createWorld(2026)
  expect(worldProductivity(w)).toEqual([])
  for (let i = 0; i < 30; i++) step(w)
  const rows = worldProductivity(w)
  const gdp = Object.values(w.bodyAccounts!).reduce((v, a) => v + a.real, 0)
  expect(rows).toHaveLength(12)
  expect(
    rows.reduce((v, a) => v + a.real, 0) / (gdp * w.usdPerCr!),
  ).toBeCloseTo(1, 8)
  expect(rows[1].hours).toBeGreaterThan(0)
  expect(rows[1].missing).toBe(false)
  delete w.bodyAccounts
  expect(worldProductivity(w)).toEqual([])
})

it('weights by scheduled hours and handles gaps in older rolling windows', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  w.accountsDay = w.day + 30
  w.usdPerCr = 2
  w.bases = { b0: b }
  w.bodyAccounts = { earth: { ...b.accounts!, sectors: Array(12).fill(0) } }
  const values = w.bodyAccounts.earth.sectors!
  const week = YEAR / 7
  values[0] = 40 * week
  values[1] = -100
  values[11] = 40
  b.labor!.growers = 1
  const shop = b.businesses!.農場
  b.businesses = {
    農場: { ...shop, workers: 2, hours: 20 },
    採掘場: { ...shop, workers: 1, hours: 10 },
    銅鉱山: { ...shop, workers: 3, hours: 30 },
    教育・職業訓練: { ...shop, workers: 1, hours: 15 },
    大学: { ...shop, workers: 2, hours: 10 },
  }
  const first = captureClosing(w)
  const rows = productivityRows(first.productivity)
  expect(rows[0].perHour).toBeCloseTo(1)
  expect(rows[1].perHour).toBeCloseTo(-2 / week)
  expect(rows[8].hours).toBeCloseTo(35 * week)
  expect(rows[11].perHour).toBeNull()
  values[0] = 240 * week
  b.businesses.農場.workers = 6
  delete b.businesses.大学.hours
  const average = summarize(
    JSON.parse(JSON.stringify([{}, first, captureClosing(w)])),
  )
  const mean = productivityRows(average.mean.productivity)
  expect(mean[0].perHour).toBeCloseTo(560 / 240)
  expect(mean[8].perHour).toBeNull()
  expect(
    productivityRows(average.mean['productivity:last'])[0].perHour,
  ).toBeCloseTo(3)
  const html = renderToStaticMarkup(
    <IndustryProductivity
      save={{ world: w, version: 4, average, series: [] }}
      averaged
    />,
  )
  expect(html).toContain('直近2期平均')
  expect(html).toContain('2.33')
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
})
