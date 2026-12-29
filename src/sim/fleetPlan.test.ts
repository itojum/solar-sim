import { expect, it } from 'vitest'
import { holdsNeeded, lineTrades, planFleets } from './fleetPlan'
import { hulls, productSize } from './freighter'
import { found } from './economy'
import { createWorld, step } from './index'
import { lineKey, recordShipment, type SupplyLine } from './lines'
import type { Port } from './portQuotes'

const copper = 9
function pair() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const [from, to] = Object.values(w.bases) as Port[]
  from.plant.available![copper] = 3000
  from.plant.used[copper] = 1000
  const line = (quantity: number, cycle?: number): SupplyLine => ({
    from: from.id,
    to: to.id,
    item: copper,
    start: w.day,
    last: w.day,
    interval: 30,
    quantity,
    trips: 1,
    profit: 1,
    cycle,
    next: w.day + 30,
    misses: 0,
    seller: from.ownerId,
    buyer: to.ownerId,
  })
  return { w, from, to, line }
}

it('counts the holds that a round trip keeps away from the port', () => {
  const { from, line } = pair()
  const need = (...lines: SupplyLine[]) => holdsNeeded(lineTrades(from, lines))
  // 1500 a month for 900 days are 45000 units on their way out or back.
  const load = productSize(copper, 45000).mass / hulls[2].maxMass
  expect(need(line(1500, 900))).toBeCloseTo(load, 8)
  // Two buyers do not get more than the mine can spare.
  expect(need(line(1500, 900), line(1500, 900))).toBeCloseTo(
    (load * 2000) / 1500,
    8,
  )
  expect(need({ ...line(1500, 900), misses: 2 })).toBe(0)
  // Lines from old saves are counted from their next voyage on.
  expect(need(line(1500))).toBe(0)
})

it('remembers how long a hull was away', () => {
  const { w, from, to } = pair()
  to.plant.used[copper] = 1000
  to.plant.made[copper] = 0
  recordShipment(w, from, to, copper, 500, 10, 820)
  const key = lineKey(from, to, copper)
  expect(w.lines![key].cycle).toBe(820)
  recordShipment(w, from, to, copper, 500, 10)
  expect(w.lines![key].cycle).toBe(820)
})

it('orders hulls before a cargo is left behind, and no more than it needs', () => {
  const { w, from, line } = pair()
  const f = w.factions[from.ownerId]
  const moon = found(w, f, 'colony', 'moon', '月面港', 1000) as Port
  const l = { ...line(1500, 900), to: moon.id, buyer: moon.ownerId }
  const own = moon.plant
  own.price[copper] = 1000
  own.stock[copper] = 0
  own.target[copper] = 1000
  from.plant.price[copper] = 1
  // Local construction takes priority when the yard has parts. Disable
  // its slips to exercise the transfer of the nearest spare hull.
  from.facilities[5].level = 0
  delete from.parked
  for (const id in w.bases) delete w.bases[id].shipOrders
  for (const id in w.ships) delete w.ships[id]
  const coming = () => Object.values(w.ships).filter((s) => s.delivery)
  w.lines = {}
  planFleets(w)
  expect(coming()).toHaveLength(0)
  w.lines = { [lineKey(from, moon, copper)]: l }
  planFleets(w)
  expect(coming()).toHaveLength(1)
  expect(coming()[0].targetId).toBe(from.id)
  // Hulls on their way here are set against the need.
  coming()[0].delivery!.hull.maxMass = 1e6
  w.day += 30
  planFleets(w)
  expect(coming()).toHaveLength(1)
})

it('orders the same hull for a profitable future line in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, from, line } = pair()
  const f = w.factions[from.ownerId]
  const moon = found(w, f, 'colony', 'moon', '月面港', 1000) as Port
  moon.plant.price[copper] = 1000
  moon.plant.stock[copper] = 0
  moon.plant.target[copper] = 1000
  from.plant.price[copper] = 1
  from.facilities[5].level = 0
  delete from.parked
  for (const b of Object.values(w.bases)) delete b.shipOrders
  for (const id in w.ships) delete w.ships[id]
  const trade = { ...line(1500, 900), to: moon.id, buyer: moon.ownerId }
  w.lines = { [lineKey(from, moon, copper)]: trade }
  function run(world: typeof w) {
    planFleets(world)
    const orders = Object.values(world.ships).filter((s) => s.delivery)
    return orders.map((s) => [s.originId, s.targetId, s.delivery!.hull.maxMass])
  }
  const expected = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(expected)
  expect(expected).toHaveLength(1)
  expect(e.world!.counts[192]).toBe(1)
})
