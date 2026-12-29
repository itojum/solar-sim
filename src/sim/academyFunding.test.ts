import { closeBudget } from './budget'
import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { createWorld } from './index'
import { census } from './demography'
import { fundAcademies } from './labs'
import { openProductionMonth, updateMarkets } from './market'

it('funds schools in opening order after workforce changes and preserves the qualification roster', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  closeBudget(w)
  const { b0: city, b1: fresh, b2: closed, b3: empty, b4: small } = w.bases
  const a = city.academy!
  a.force *= 2
  a.spent = 123
  const d = census(city)
  d.trend = [1]
  d.seniorParticipation = 0.035
  const shops = Object.entries(city.businesses!)
    .filter(([name]) => !['大学', '研究所', '商社'].includes(name))
    .map(([, shop]) => shop)
  shops[0].specialists = shops[1].specialists = a.engineers
  city.businesses!.大学 ??= { ...shops[0] }
  city.businesses!.研究所 ??= { ...shops[1] }
  city.businesses!.大学.specialists = 71
  city.businesses!.研究所.specialists = 89
  fresh.ownerId = city.ownerId
  fresh.academy = undefined
  fresh.stock.energy = 0
  w.factions[city.ownerId].budget!.researchLimit = 12345
  closed.status = 'abandoned'
  empty.unmanned = true
  small.population = 8
  small.academy = undefined
  const copy = structuredClone(w)
  updateMarkets(w, true)
  fundAcademies(w)
  expect(a.spent).toBe(0)
  expect(shops[0].specialists).toBeLessThan(a.engineers)
  expect(w.bases.b1.academy!.uptime).toBe(0)
  expect(closed.academy).toBeUndefined()
  expect(empty.academy).toBeUndefined()
  expect(w.bases.b4.academy!.seats).toBe(0)
  setEngine(testEngine())
  onTestFinished(() => setEngine(undefined))
  openProductionMonth(copy)
  for (const b of Object.values(w.bases)) {
    const actual = copy.bases[b.id]
    expect(actual.academy).toStrictEqual(b.academy)
    expect(JSON.stringify(actual.academy)).toBe(JSON.stringify(b.academy))
    expect(actual.businesses).toEqual(b.businesses)
  }
})
