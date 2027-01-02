import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { closeCompanies, spinOff, type Company } from './companies'
import { growCompanies } from './companyGrowth'
import { START_DAY } from './core'
import { foundingShare, smallestScale, typicalSales } from './entry'
import { coldWorld } from './index'
import { material } from './materialId'
import { closePlots, cooperative, splitLot } from './plots'
import { layOutWorld } from './shapes'
import { fundSettlers } from './siteFixture'

function opening() {
  const w = coldWorld(0),
    b = w.bases.b0
  fundSettlers(w.factions[b.ownerId], b)
  b.factories = ['製鋼所']
  b.businesses = {
    製鋼所: {
      capacity: 100, state: '稼働', reason: '', rate: 1,
      reserves: 500, profit: 20, revenue: 70, losses: 0,
    },
  }
  b.plant!.made[15] = 7
  b.plant!.stock[material] = 0
  return { w, b }
}
function advance(w: ReturnType<typeof opening>['w'], periods: number) {
  for (let i = 0; i < periods; i++) {
    w.day += 30
    closePlots(w)
  }
}
const company = (sales: number, day: number, closed?: number) =>
  ({ closed, reports: { day, flows: [[sales]] } }) as unknown as Company

it('sizes a new company by the median existing one, between a small floor and two plots', () => {
  const live = [900, 10, 40].map((v) => company(v, 360))
  expect(typicalSales(live, 360)).toBe(40)
  // Companies without a report for this closing, and closed ones, do not count.
  expect(typicalSales([...live, company(1, 330), company(1, 360, 360)], 360)).toBe(40)
  const l = cooperative(15).lots[0]
  l.sales = 8000
  expect(foundingShare(l, 40)).toBeCloseTo(0.05, 2)
  expect((foundingShare(l, 40) * l.sales) / l.units).toBeLessThanOrEqual(40)
  expect(foundingShare(l, 1e9)).toBe(2)
  // The very first company keeps the original two plots.
  expect(foundingShare(l, typicalSales([], 360))).toBe(2)
  expect(smallestScale(1000, 100)).toBeCloseTo(0.05)
  expect(smallestScale(1000, 0)).toBeCloseTo(0.15)
})

it('keeps exactly ten plots through fractional purchases and withdrawal', () => {
  const p = cooperative(15)
  expect(splitLot(p, '', 'a', 0.1)).toBe(false)
  expect(splitLot(p, '', 'a', 0)).toBe(false)
  for (let i = 0; i < 7; i++) expect(splitLot(p, '', 'a', 51 / 1024)).toBe(true)
  expect(p.lots.reduce((n, l) => n + l.units, 0)).toBe(10)
  expect(splitLot(p, 'a', '', p.lots[1].units)).toBe(true)
  expect(p.lots.map((l) => [l.owner, l.units])).toEqual([['', 10]])
})

it('founds small and grows by retained cash alike in TypeScript and Wasm, across a restore', ({
  onTestFinished,
}) => {
  const { w, b } = opening()
  advance(w, 12)
  const f = spinOff(w, b, '製鋼所', 51 / 1024)!
  const unit = b.plots!.製鋼所.book / 10
  expect(f.capital).toBeCloseTo((1.5 * 51 * unit) / 1024)
  expect(f.cash).toBeCloseTo((0.5 * 51 * unit) / 1024)
  w.day = START_DAY + 720
  closePlots(w)
  f.cash = f.capital * 10
  f.samples = Array.from({ length: 11 }, () => [1, 1, 1, 1])
  f.reports = {
    day: w.day, interest: 0, workers: 0, specialtySales: 0,
    flows: Array.from({ length: 12 }, () => [50, 20, 10, 0]),
  }
  const grow = (source: typeof w) => {
    const world = structuredClone(source),
      firm = world.companies![f.id],
      x = world.bases.b0.businesses!.製鋼所
    const money = firm.cash + x.reserves
    growCompanies(world, [firm])
    const lots = world.bases.b0.plots!.製鋼所.lots
    // Limited to doubling the stake in one year. Ownership and cash are kept.
    expect(lots[1].units).toBe(102 / 1024)
    expect(lots.reduce((n, l) => n + l.units, 0)).toBe(10)
    expect(firm.cash + x.reserves).toBeCloseTo(money)
    expect(firm.branches[0].cost).toBeCloseTo((102 * unit) / 1024)
    return world
  }
  const expected = grow(w)
  const restored = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(restored)
  expect(grow(restored).companies).toEqual(expected.companies)
  setEngine(testEngine())
  onTestFinished(() => setEngine(undefined))
  const actual = grow(w)
  expect(actual.companies).toEqual(expected.companies)
  expect(actual.bases.b0.plots).toEqual(expected.bases.b0.plots)
  expect(actual.bases.b0.businesses).toEqual(expected.bases.b0.businesses)
  expect(actual.chronicle).toEqual(expected.chronicle)
})

it('starts the next company at the size of an existing small one in both engines', ({
  onTestFinished,
}) => {
  const { w, b } = opening()
  advance(w, 35)
  expect(w.day).toBe(START_DAY + 1050)
  for (const c of Object.values(w.factions)) c.accounts!.gdp = 0
  w.factions[b.ownerId].accounts!.gdp = (300 * 365.2425) / 30
  const peer = structuredClone(b)
  peer.id = 'b1'
  w.bases.b1 = peer
  const small = spinOff(w, peer, '製鋼所', 51 / 1024)!
  const review = (source: typeof w) => {
    const world = structuredClone(source)
    world.day += 30
    closePlots(world)
    closeCompanies(world)
    return world
  }
  const expected = review(w)
  const young = Object.values(expected.companies!).find((c) => c.home === 'b0')!
  const units = expected.bases.b0.plots!.製鋼所.lots[1].units
  expect(small.home).toBe('b1')
  expect(young.founded).toBe(expected.day)
  expect(units).toBeGreaterThan(0)
  expect(units).toBeLessThanOrEqual(51 / 1024)
  setEngine(testEngine())
  onTestFinished(() => setEngine(undefined))
  const actual = review(w)
  expect(actual.bases.b0.plots).toEqual(expected.bases.b0.plots)
  expect(Object.keys(actual.companies!)).toEqual(Object.keys(expected.companies!))
})
