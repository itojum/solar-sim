import { initializeAcademy } from './labs'
import { expect, it } from 'vitest'
import { createWorld, relationKey } from './index'
import { found } from './economy'
import { shipParts } from './hull'
import { reviewYard, quoteYard, shouldRebuildYard } from './yardBusiness'
import { requestFreighter, advanceYards } from './shipyard'
import { dockTarget } from './dockParts'
import { nextInvestment, build, rebuildSurplus } from './facilities'
import { manufacture, products } from './products'
import { recruit } from './labor'
import {
  commerce,
  dockCeiling,
  settleContract,
  settleParcels,
} from './commerce'
import { shipyardRequirement } from './industry'
import { localTech } from './localTech'
import { factoryFor } from './factories'
import type { Port } from './portQuotes'

function colony() {
  const w = createWorld(2026),
    f = w.factions.f1
  const b = found(w, f, 'colony', 'moon', '復旧試験港', 50000) as Port
  const a = w.bases.b0 as Port
  for (const other of Object.values(w.bases))
    if (other !== b) other.blockade = 'f0'
  b.facilities[5] = { type: '造船所', level: 1 }
  b.status = 'stable'
  b.industry = 50
  b.facilities[1].level = b.facilities[2].level = 3
  localTech(b, f).shipbuilding = 4
  reviewYard(w, b, f)
  const shop = b.businesses!.造船所
  Object.assign(shop, { state: '閉鎖', closedDay: w.day - 1, rate: 0 })
  b.facilities[5].level = 0
  for (const i of shipParts) b.plant.stock[i] = 0
  expect(shipyardRequirement(b, f)).toBeUndefined()
  expect(requestFreighter(w, b, { mass: 12000, volume: 9000 })).toBe(false)
  expect(shouldRebuildYard(b)).toBe(false)
  return { w, b, f, p: b.plant, a }
}
it('shares a single risk-adjusted net margin across the missing kit, never over pending supply', () => {
  const { w, b, f, p } = colony()
  p.dockWait = { 34: w.day - 60, 35: w.day - 60, 36: w.day - 60 }
  const order = b.yardActivity!.prospect!
  expect(order).toBeDefined()
  p.salePrice ??= Array.from(p.price)
  p.salePrice[33] = 0.001
  const expected = rebuildSurplus(b, f, order.asset, order.months)
  expect(expected).toBeGreaterThan(0)
  let premium = 0
  for (const i of [34, 35, 36]) {
    const bill = dockTarget(b, i)
    premium += bill * (dockCeiling(w, b, i, 0, 10) - 11)
    expect(dockCeiling(w, b, i, bill, 10)).toBe(10)
  }
  expect(premium).toBeCloseTo(expected)
  expect(b.yardActivity!.sales).toBe(0)
  const restored: Port = JSON.parse(JSON.stringify(b))
  expect(dockCeiling(w, restored, 34, 0, 10)).toBe(dockCeiling(w, b, 34, 0, 10))
  delete restored.yardActivity!.prospect
  expect(dockCeiling(w, restored, 34, 0, 10)).toBe(11)
  const level = localTech(b, f).shipbuilding
  localTech(b, f).shipbuilding = 1
  expect(dockCeiling(w, b, 34, 0, 10)).toBe(11)
  localTech(b, f).shipbuilding = level
  const metal = b.stock.metal
  b.stock.metal = 0.4 * b.reserves.metal
  expect(dockCeiling(w, b, 34, 0, 10)).toBe(11)
  b.stock.metal = metal
  p.salePrice[33] = 1e9
  expect(dockCeiling(w, b, 34, 0, 10)).toBe(11)
  p.salePrice[33] = 0.001
  b.maintenancePaid = 0.9
  expect(dockCeiling(w, b, 34, 0, 10)).toBe(11)
  b.maintenancePaid = 1
  w.day += 91
  reviewYard(w, b, f)
  expect(b.yardActivity?.prospect).toBeUndefined()
})
it.each(['trade', 'local', 'glass'])(
  'rebuilds from real %s supply, recruits and completes a new freighter',
  (source) => {
    const { w, b, f, p, a } = colony()
    if (source === 'trade') {
      b.merchants = 1e7
      delete a.blockade
      w.relations[relationKey(a.ownerId, b.ownerId)] = 90
      for (const i of shipParts) {
        a.plant.target[i] = 10000
        a.plant.stock[i] = 11000
        a.plant.price[i] = products[i].price * 0.7
        a.plant.unitCost![i] = products[i].price * 0.6
        p.target[i] = 200
        p.used[i] = 20
        p.price[i] = products[i].price * 3
      }
      commerce(w)
      for (const s of Object.values(w.ships)) {
        w.day = s.route!.arrive
        settleParcels(w, s, true)
        settleContract(w, s, true)
      }
      for (const i of shipParts) expect(p.stock[i]).toBeGreaterThan(0)
      a.blockade = 'f0'
    } else {
      b.factories = shipParts.map((i) => factoryFor(i)!)
      Object.assign(localTech(b, f), {
        automation: 5,
        propulsion: 2,
        navigation: 3,
      })
      for (let i = 5; i < 34; i++) if (i !== 24) p.stock[i] = 10000
      if (source === 'glass') {
        p.stock[18] = p.made[18] = 0
        ;(b.equipment ??= {}).電子部品工場 = {
          levels: { ...localTech(b, f) },
          reason: '実験',
          samples: 0,
          head: 0,
        }
      }
      for (const i of shipParts) p.price[i] = products[i].price * 4
      for (let n = 0; n < 4; n++) {
        manufacture(b, f, p, false)
        w.day += 30
        quoteYard(w, b)
      }
      if (source === 'glass') {
        expect(p.glassBoards).toBe(true)
        expect(p.stock[18]).toBe(0)
        expect(p.inputs[17]).toBeGreaterThan(0)
      }
      for (const i of shipParts) expect(p.made[i]).toBeGreaterThan(0)
    }
    quoteYard(w, b)
    expect(shouldRebuildYard(b)).toBe(true)
    b.construction = nextInvestment(b, f)
    expect(b.construction?.target).toBe(5)
    p.stock[33] = 1e8
    delete p.warrant
    delete b.kit
    build(w, b, f)
    expect(b.construction?.spentMonths).toBe(0)
    p.warrant = { owner: f.id, arms: 0, works: 1e9 }
    p.buildGrant = 1e9
    for (let n = 0; n < 60 && b.construction; n++) {
      w.day += 30
      build(w, b, f)
    }
    expect(b.facilities[5].level).toBe(1)
    expect(p.warrant.civil).toBeGreaterThan(0)
    reviewYard(w, b, f)
    initializeAcademy(b)
    recruit(b, 1)

    expect(b.businesses!.造船所.workers).toBeGreaterThan(0)
    expect(requestFreighter(w, b, { mass: 10, volume: 10 })).toBe(true)
    const order = b.shipOrders![0]
    for (let d = 0; d < order.days; d++) {
      w.day++
      advanceYards(w)
    }
    expect(b.parked?.[0].hullId).toBe(order.hull.hullId)
  },
)
