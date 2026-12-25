import { expect, it } from 'vitest'
import { createWorld, resources } from './index'
import { createAllocation, shipReserve } from './allocation'
import { manufacture, products } from './products'
import { shipParts } from './industry'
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
  a.reserve(b, p)
  a.quantity[28] = 1 / 0.46
  a.quantity[38] = 1 / 0.46
  const before = p.stock.slice()
  a.plan(b, p, products, supply)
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
  expect(split(1, 0.5, true)).toBeGreaterThan(0.8)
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
  a.plan(b, p, products, supply)
  expect(a.release(28, p, products[28].recipe, supply) * 0.46).toBeCloseTo(1)
  expect(a.release(38, p, products[38].recipe, supply)).toBe(0)
})

it('protects all four hull components from routine use without creating stock or cancelling physical spoilage', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    p = b.plant!
  const f = w.factions[b.ownerId]
  for (const r of resources) b.stock[r] = b.reserves[r] * 0.3
  for (const i of shipParts) p.stock[i] = shipReserve(b, i) * 0.95
  const before = p.stock.slice()
  manufacture(b, f, p, false)
  for (const i of shipParts) {
    const expected = before[i] * (1 - products[i].spoilage)
    expect(p.stock[i]).toBeCloseTo(expected)
    expect(p.target[i]).toBeGreaterThan(shipReserve(b, i))
    expect(p.made[i]).toBe(0)
    expect(p.inputs[i]).toBe(0)
  }
  expect(shipReserve(b, 28)).toBe(0)
  b.facilities.pop()
  expect(shipReserve(b, 24)).toBe(0)
})

it('keeps strategic parts off the commercial market even in a save with obsolete inventory targets', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    a = w.bases.b1
  w.relations[relationKey(a.ownerId, b.ownerId)] = 95
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f2'
  const i = 24,
    p = b.plant!,
    q = a.plant!
  p.target[i] = q.target[i] = shipReserve(b, i) * 0.5
  p.stock[i] = shipReserve(b, i)
  q.stock[i] = 0
  p.price[i] = 1
  q.price[i] = 100
  commerce(w)
  expect(q.stock[i]).toBe(0)
  p.stock[i] *= 2
  commerce(w)
  expect(q.stock[i]).toBeGreaterThan(0)
  expect(p.stock[i]).toBeGreaterThanOrEqual(shipReserve(b, i))
})
