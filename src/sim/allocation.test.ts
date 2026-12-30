import { expect, it } from 'vitest'
import { createWorld, resources } from './index'
import { createAllocation } from './allocation'
import {
  dockHeld,
  dockTarget,
  hasParts,
  rebuildMass,
  takeParts,
} from './dockParts'
import { settleAcademy } from './labs'
import { manufacture, products } from './products'
import { hullParts, shipParts } from './industry'
import { commerce } from './commerce'
import { relationKey } from './core'

// Both industries want exactly one unit of the same chemical. Isolate the
// scheduler from physical processing, just as a production plan is quoted
// before the factory has actually consumed any stock.
function split(medicinePrice: number, medicineStock: number, recovery = false) {
  const b = createWorld(2026).bases.b0,
    p = b.plant!
  const a = createAllocation(),
    supply = new Float64Array(5).fill(100)
  b.recovery = recovery
  p.stock.fill(100)
  p.stock[19] = 1
  p.stock[28] = medicineStock
  p.stock[38] = 0.5
  p.target.fill(1)
  p.price.fill(1)
  p.productionCost!.fill(1)
  p.price[28] = medicinePrice
  a.order(b, p)
  a.quantity[28] = 1 / 0.46
  a.quantity[38] = 1 / 0.46
  const before = p.stock.slice()
  a.plan(b, p, products, supply, [28, 38])
  expect(p.stock).toEqual(before)
  const medical = a.release(28, p, products[28].recipe, supply) * 0.46
  p.stock[19] -= medical
  const defense = a.release(38, p, products[38].recipe, supply) * 0.46
  expect(medical + defense).toBeCloseTo(1)
  return medical
}

it('responds to relative prices, shortage and emergency priorities while conserving the shared input', () => {
  expect(split(1, 0.5)).toBeCloseTo(0.5)
  expect(split(3, 0.5)).toBeGreaterThan(0.5)
  expect(split(0.2, 0.5)).toBeLessThan(0.5)
  expect(split(1, 0)).toBeGreaterThan(0.5)
  // Only the defence bid is discounted. No bonus for medicine.
  expect(split(1, 0.5, true)).toBeCloseTo(1 / (1 + 0.35))
})

it('does not reserve shared inputs for an infeasible order', () => {
  const b = createWorld(2026).bases.b0,
    p = b.plant!
  const a = createAllocation(),
    supply = new Float64Array(5).fill(100)
  p.stock.fill(100)
  p.stock[19] = 1
  p.stock[15] = 0
  a.quantity[28] = a.quantity[38] = 1 / 0.46
  a.plan(b, p, products, supply, [28, 38])
  expect(a.release(28, p, products[28].recipe, supply) * 0.46).toBeCloseTo(1)
  expect(a.release(38, p, products[38].recipe, supply)).toBe(0)
})

it('prices even a paused line at the freight in inventory when it is reached', () => {
  const b = createWorld(2026).bases.b0, p = b.plant!
  const a = createAllocation(products)
  const supply = new Float64Array(5).fill(100)
  const recipe: [number, number][] = [[15, 2], [2, 3]]
  p.price[15] = 5
  p.price[2] = 7
  p.embeddedFreight![15] = 1
  p.embeddedFreight![2] = 2
  p.stock[15] = 2
  a.quantity[28] = 1
  expect(a.release(28, p, recipe, supply)).toBe(1)
  expect(a.quote).toEqual({ materials: 10, energy: 21, freight: 8 })
  p.embeddedFreight![15] = 4
  expect(a.release(29, p, recipe, supply)).toBe(0)
  expect(a.quote).toEqual({ materials: 10, energy: 21, freight: 14 })
  expect(p.stock[15]).toBe(2)
})

it('reserves a regional dock shortage after filling the sites in order', () => {
  const b = createWorld(2026).bases.b0, p = b.plant!
  const second = structuredClone(b)
  b.dockParts = second.dockParts = undefined
  const a = createAllocation()
  const target = dockTarget(b, 24)
  expect(target).toBeGreaterThan(0)
  p.target[24] = 0
  p.stock[24] = 1.5 * target
  a.order(b, p, false, [b, second])
  expect(dockHeld(b, 24)).toBe(target)
  expect(dockHeld(second, 24)).toBeCloseTo(0.5 * target)
  expect(a.reserved[24]).toBeCloseTo(0.5 * target)
  expect(p.target[24]).toBeCloseTo(1.7 * target)
  const before = p.target[24]
  p.stock[24] = target
  a.supply(b, p, 24, [b, second])
  expect(a.reserved[24]).toBeCloseTo(0)
  expect(p.stock[24]).toBeCloseTo(0.5 * target)
  expect(p.target[24]).toBe(before)
})

it('gives the dock its own parts, which no other workshop can use or spoil differently', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    p = b.plant!
  const f = w.factions[b.ownerId]
  for (const r of resources) b.stock[r] = b.reserves[r] * 0.3
  // Measure baseline spoilage independently of initial infrastructure funding.
  b.infrastructure!.coverage = 1
  delete b.dockParts
  for (const i of shipParts) p.stock[i] = dockTarget(b, i) * 0.95
  const before = p.stock.slice()
  manufacture(b, f, p, false)
  for (const i of shipParts) {
    // Everything in port went to the dock, and only ageing reduced it.
    expect(p.stock[i]).toBe(0)
    expect(dockHeld(b, i)).toBeCloseTo(before[i] * (1 - products[i].spoilage))
    expect(p.used[i]).toBeCloseTo(before[i])
    expect(p.spoiled![i]).toBeCloseTo(before[i] * products[i].spoilage)
    expect(p.target[i]).toBeGreaterThan(0)
    expect(p.made[i]).toBe(0)
    expect(p.inputs[i]).toBe(0)
  }
  // The laboratories draw on the same electronics, but only from the port.
  const held = dockHeld(b, 24)
  settleAcademy(b)
  expect(dockHeld(b, 24)).toBe(held)
  expect(dockTarget(b, 28)).toBe(0)
})

it('cannot export parts that already belong to the dock', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    a = w.bases.b1
  w.relations[relationKey(a.ownerId, b.ownerId)] = 95
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f2'
  const i = 24,
    p = b.plant!,
    q = a.plant!
  a.merchants = 1e7
  const lot = dockTarget(b, i)
  p.target[i] = q.target[i] = lot * 0.5
  b.dockParts = [0, 0, 0, lot]
  p.stock[i] = q.stock[i] = 0
  // The seller's cost must leave room for a deal at these prices.
  ;(p.unitCost ??= [])[i] = 1
  p.price[i] = 1
  q.price[i] = 100
  commerce(w)
  expect(q.stock[i]).toBe(0)
  p.stock[i] = lot
  commerce(w)
  expect(q.stock[i]).toBeGreaterThan(0)
  expect(dockHeld(b, i)).toBe(lot)
})

it('uses its own parts first and buys the remainder of a large hull at the port', () => {
  const b = createWorld(2026).bases.b0,
    p = b.plant!
  const own = hullParts(10),
    bill = hullParts(15)
  b.dockParts = [...own]
  shipParts.forEach((i, j) => (p.stock[i] = bill[j]))
  expect(hasParts(b, 25)).toBe(true)
  expect(hasParts(b, 25.1)).toBe(false)
  const used = p.used.slice()
  takeParts(b, 15)
  shipParts.forEach((i, j) => {
    expect(dockHeld(b, i)).toBeCloseTo(0)
    expect(p.stock[i]).toBeCloseTo(own[j])
    expect(p.used[i] - used[i]).toBeCloseTo(bill[j] - own[j])
  })
})

it('stocks one small hull for a closed dock while an inquiry is open and sells it back afterwards', () => {
  const b = createWorld(2026).bases.b0,
    p = b.plant!,
    a = createAllocation()
  delete b.dockParts
  b.facilities[5].level = 0
  delete b.yardActivity
  for (const i of shipParts) expect(dockTarget(b, i)).toBe(0)
  b.yardActivity = { sales: 0, cost: 0, quoted: 0 }
  p.stock.fill(100)
  a.order(b, p)
  const bill = hullParts(rebuildMass)
  shipParts.forEach((i, j) => {
    expect(dockHeld(b, i)).toBeCloseTo(bill[j])
    expect(p.stock[i]).toBeCloseTo(100 - bill[j])
  })
  delete b.yardActivity
  a.order(b, p)
  for (const i of shipParts) {
    expect(dockHeld(b, i)).toBe(0)
    expect(p.stock[i]).toBeCloseTo(100)
  }
})

it('clears production but ages imported stock after a factory disappears', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const p = b.plant!
  b.factories = []
  p.stock[28] = 100
  p.available![28] = 100
  p.made[28] = 100
  manufacture(b, w.factions[b.ownerId], p, false)
  expect(p.made[28]).toBe(0)
  expect(p.available![28]).toBe(0)
  expect(p.halted![28]).toBe(true)
  expect(p.spoiled![28]).toBeGreaterThan(0)
})

it('restricts emergency power to repair materials and protects them from other lines', () => {
  const b = createWorld(2026).bases.b0,
    p = b.plant!
  const a = createAllocation(),
    supply = new Float64Array(5)
  const items: { recipe: [number, number][] }[] = products.slice()
  items[32] = { recipe: [[2, 1]] }
  items[33] = { recipe: [[2, 1]] }
  items[38] = { recipe: [[33, 1]] }
  p.stock[33] = 2
  a.reserved[33] = 5
  a.quantity[32] = a.quantity[33] = a.quantity[38] = 10
  a.plan(b, p, items, supply, [32, 33, 38], 4)
  expect(a.quantity[32]).toBe(0)
  expect(a.quantity[33]).toBe(4)
  expect(a.quantity[38]).toBe(1)
  expect(supply[2]).toBe(0)
})

it('quotes marginal output separately from financed orders and kiln power', () => {
  const b = createWorld(2026).bases.b0
  const p = b.plant!
  const a = createAllocation()
  const power = new Float64Array(5)
  const ceiling = Array<number>(40).fill(0)
  const shop = { ...b.businesses!.製鋼所, reserves: 4, revenue: 2 }
  p.price[2] = 2
  p.price[15] = 1
  p.stock[15] = 0
  power[2] = 7
  // A staffed line could process seven units. Its buyer can afford three.
  a.screen(p, 15, [[2, 1]], power, 0, 10, shop, ceiling, 20)
  expect(ceiling[15]).toBe(7)
  expect(a.quantity[15]).toBe(3)
  a.reserved[15] = 1
  a.screen(p, 25, [[15, 1]], power, 0, 10, undefined, ceiling, 20)
  expect(ceiling[25]).toBe(6)
  expect(a.quantity[25]).toBe(2)
  power[2] = 0
  a.screen(p, 33, [[2, 1]], power, 4, 10, shop, ceiling, 20)
  expect(ceiling[33]).toBe(0)
  expect(a.quantity[33]).toBe(3)
  expect(power[2]).toBe(0)
})
