import { expect, it } from 'vitest'
import { createWorld, relationKey, step } from './index'
import { sails, urgent } from './carrier'
import { commerce, settleContract, settleParcels } from './commerce'
import { found } from './economy'
import { loadRatio } from './freighter'
import type { Port } from './portQuotes'
import { products, retention } from './products'
import { layOutWorld } from './shapes'

// Two goods for one colony on the Moon, both far too small for a ship.
function market(items: number[], target = 200) {
  const w = createWorld(2026),
    a = w.bases.b0 as Port,
    b = found(w, w.factions.f1, 'colony', 'moon', '月面都市', 50000) as Port
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f0'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  for (const i of items) {
    a.plant.target[i] = 10000
    a.plant.stock[i] = 11000
    a.plant.price[i] = products[i].price * 0.7
    a.plant.unitCost![i] = products[i].price * 0.6
    b.plant.target[i] = target
    b.plant.stock[i] = 0
    b.plant.used[i] = 20
    b.plant.made[i] = 0
    b.plant.price[i] = products[i].price * 3
  }
  return { w, a, b }
}

it('puts the small orders for one base on a single ship and settles each', () => {
  const items = [21, 28]
  const { w, a, b } = market(items)
  const before = items.map((i) => a.plant.stock[i])
  commerce(w)
  const ships = Object.values(w.ships)
  expect(ships).toHaveLength(1)
  const [ship] = ships
  const cargo = [ship.contract!, ...ship.parcels!.map((p) => p.contract)]
  expect(cargo.map((c) => c.item).sort()).toEqual(items)
  expect(loadRatio(ship.freighter!, ship.freighter!)).toBeLessThanOrEqual(1)
  expect(ship.freighter!.mass).toBeCloseTo(
    cargo.reduce((n, c) => n + c.quantity * products[c.item].mass, 0),
  )
  for (const c of cargo) {
    // Nothing is created or lost on the quay, and every order pays its way.
    expect(a.plant.stock[c.item] + c.quantity).toBeCloseTo(
      before[items.indexOf(c.item)],
    )
    expect(c.cost).toBeLessThan(c.unitPrice * c.quantity)
    expect(w.agreements![`${a.id}|${b.id}|${c.item}`].inTransit).toBe(
      c.quantity,
    )
  }
  w.day = ship.route!.arrive
  const days = ship.route!.arrive - ship.route!.depart
  settleParcels(w, ship, true)
  settleContract(w, ship, true)
  expect(ship.parcels).toBeUndefined()
  for (const c of cargo) {
    // No more than the store takes
    const got = Math.min(200, c.quantity * retention(c.item, days))
    expect(b.plant.stock[c.item]).toBeCloseTo(got)
    expect(w.unposted!.filter((d) => d.item === c.item)).toHaveLength(1)
    expect(w.agreements![`${a.id}|${b.id}|${c.item}`].inTransit).toBe(0)
  }
})

it('charges the seller for parcels lost with the ship', () => {
  const { w, b } = market([21, 28])
  commerce(w)
  const [ship] = Object.values(w.ships)
  const cost = ship.parcels!.reduce((n, p) => n + p.contract.cost, 0)
  settleParcels(w, ship, false)
  expect(b.plant.stock[ship.contract!.item === 21 ? 28 : 21]).toBe(0)
  expect(w.unposted!.reduce((n, d) => n + d.profit, 0)).toBeCloseTo(-cost)
})

it('keeps small cargo until the hold fills, the wait ends or the base is in need', () => {
  const { w } = market([])
  const key = 'b0|b9'
  expect(sails(w, key, 0.2, 400, false)).toBe(false)
  w.day += 100
  expect(sails(w, key, 0.2, 400, false)).toBe(false)
  expect(sails(structuredClone(w), key, 1, 400, false)).toBe(true)
  expect(sails(structuredClone(w), key, 0.01, 400, true)).toBe(true)
  w.day += 80
  expect(sails(w, key, 0.2, 400, false)).toBe(true)
  // The next cargo waits anew. A crossing to the Moon never waits.
  expect(sails(w, key, 0.2, 400, false)).toBe(false)
  expect(sails(w, 'b0|b8', 0.2, 3, false)).toBe(true)
})

it('takes a base for urgent by what it uses, not by what it would like to have', () => {
  const { b } = market([21, 28])
  const p = b.plant
  p.forecast = Array(products.length).fill(0)
  p.used[21] = p.used[28] = 0
  p.forecast[21] = p.forecast[28] = 10
  expect(urgent(b, 21, 0)).toBe(false)
  // Medicine
  expect(urgent(b, 28, 0)).toBe(true)
  expect(urgent(b, 28, 10)).toBe(false)
  b.criticalMonths = 1
  expect(urgent(b, 21, 0)).toBe(true)
  b.criticalMonths = 0
  p.used[21] = 4
  p.stock[21] = 3
  expect(urgent(b, 21, 0)).toBe(true)
  p.stock[21] = 5
  expect(urgent(b, 21, 0)).toBe(false)
})

it('continues identically from a save with parcels and waiting cargo', () => {
  const { w } = market([21, 28, 29])
  commerce(w)
  w.quays = { 'b0|b1': w.day }
  expect(Object.values(w.ships)[0].parcels?.length).toBeGreaterThan(0)
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  for (let i = 0; i < 90; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(copy)).toBe(JSON.stringify(w))
})
