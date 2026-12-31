import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { closeAccounts } from './accounts'
import { basicCosts } from './basicCosts'
import { createWorld } from './index'
import { surfaceStores } from './region'
import { distributeProduction, openDistrict } from './regionalProduction'

it('reads resident production rows alongside an unbound city and posts distributed stock before reconciliation', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  const reference = structuredClone(w)
  const e = testEngine()
  const live = e.world!
  setEngine(e)
  onTestFinished(() => setEngine(undefined))

  function run(world: typeof w, resident: boolean) {
    const cities = surfaceStores(world, 'f0', 'earth')
    const p = cities[0].plant!
    if (resident) {
      live.state.bind(world)
      for (const row of [
        p.stock,
        p.price,
        p.unitCost,
        p.embeddedFreight,
        p.stockFreight,
      ])
        expect(live.state.address(row)).toBeGreaterThan(0)
      // A city may replace individual rows after binding.
      const q = cities[1].plant!
      q.stock = Array.from(q.stock)
      q.price = Array.from(q.price)
      expect(live.state.address(q.stock)).toBe(0)
    }
    p.stock[15] = 17
    p.price[15] = 23
    p.unitCost![2] = 7
    p.embeddedFreight![2] = 0.25
    p.stockFreight![15] = 1
    const costs = basicCosts(world, cities, live)
    if (resident)
      expect(costs.rows.length).toBeLessThan(
        basicCosts(world, cities).rows.length,
      )
    costs.post(
      live
        .ledger(245, 3 + costs.rows.length, (d) => {
          d.set([0, 0, costs.rows.length])
          d.set(costs.rows, 3)
        })
        .subarray(3),
    )
    const d = openDistrict(cities)
    const q = d.market.plant!
    q.stock[0] *= 0.25
    q.stock[15] = 3
    q.inputLots = [15, 2, 4]
    q.plan = q.available = q.forecast = q.made.slice()
    q.salePrice = Array.from(q.price)
    distributeProduction(d)
    expect(p.stock[15]).toBeLessThan(17)
    closeAccounts(world)
    return JSON.stringify({
      plants: cities.map((b) => b.plant),
      books: cities.map((b) => b.accounts),
      country: world.factions.f0.accounts,
    })
  }
  const expected = run(reference, false)
  expect(run(w, true) === expected).toBe(true)
  for (const kind of [142, 123, 245, 104]) expect(live.counts[kind]).toBe(2)
})
