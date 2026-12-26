import { expect, it } from 'vitest'
import { createWorld, step, type World } from './index'
import { economy, found, refresh } from './economy'
import { rations } from './materialId'
import { stockPantries } from './migrate'
import { products, retention } from './products'
import {
  expired,
  foodCover,
  foodOutlook,
  foodUse,
  pantryRoom,
  shelfLife,
  storeDays,
} from './spoilage'

function city() {
  const w = createWorld(2026),
    b = w.bases.b0
  return { w, b, f: w.factions[b.ownerId], p: b.plant!, m: b.meter! }
}

it('loses food only when it cannot be used within a year', () => {
  expect(expired(3650, 10)).toBe(0)
  expect(expired(7300, 10)).toBeCloseTo(10)
  expect(expired(3650, 0)).toBeCloseTo(10)
  // A steady surplus is lost in full, and the store stops growing.
  let stock = 0
  for (let i = 0; i < 6000; i++) stock += 15 - 10 - expired(stock, 10)
  expect(stock).toBeCloseTo(15 * shelfLife, 1)
  expect(expired(stock, 10)).toBeCloseTo(5, 3)
  expect(foodOutlook(3000, 20)).toEqual({ days: 150, lost: 0 })
  expect(foodOutlook(7300, 10)).toEqual({ days: 365, lost: 3650 })
  expect(foodOutlook(600, 0)).toEqual({ days: 365, lost: 600 })
})

it('keeps preserved food for good, ashore and on board', () => {
  expect(products[rations].name).toBe('加工食品')
  expect(retention(rations, 900)).toBe(1)
  expect(retention(3, 73)).toBeCloseTo(0.8)
  expect(retention(3, 365)).toBe(0)
  const { w, p } = city()
  for (let i = 0; i < 60; i++) step(w)
  expect(p.spoiled![rations]).toBe(0)
})

it('books spoiled food as a loss, apart from what residents ate', () => {
  const { w, b, m } = city()
  b.stock.food = 5 * b.reserves.food
  m.made[3] = m.used[3] = m.spoiled = 0
  const before = b.stock.food
  economy(b, w.day)
  const eaten = b.normalFood - b.balance.food
  expect(m.spoiled).toBeGreaterThan(0)
  expect(m.used[3] / (eaten + m.spoiled!)).toBeCloseTo(1, 9)
  expect((b.stock.food - before) / (m.made[3] - m.used[3])).toBeCloseTo(1, 6)
  for (let i = 0; i < 30; i++) step(w)
  const p = b.plant!
  expect(p.spoiled![3]).toBeGreaterThan(0)
  expect(p.unpaid![3]).toBeLessThanOrEqual(p.used[3] - p.spoiled![3] + 1e-6)
})

it('stores no more food than its shelf life allows for the residents present', () => {
  const { b, f } = city()
  refresh(b, f)
  expect(b.reserves.food / foodUse(b)).toBeCloseTo(270, 6)
  const full = b.reserves.food
  b.population /= 2
  refresh(b, f)
  expect(b.reserves.food).toBeLessThan(0.55 * full)
})

it('opens preserved food when fresh food runs out, and bills it', () => {
  const { w, b, p, m } = city()
  b.stock.food = 0
  const need = b.normalFood - b.balance.food
  b.normalFood = 0
  b.balance.food = -need
  p.stock[rations] = 1.5 * need
  const hungry = b.shortages
  economy(b, w.day)
  expect(m.rations).toBeGreaterThan(0)
  expect(m.rations! + p.stock[rations]).toBeCloseTo(1.5 * need, 0)
  expect(b.shortages).toBe(hungry)
  b.stock.food = 0
  economy(b, w.day)
  expect(p.stock[rations]).toBe(0)
  expect(m.rations).toBeCloseTo(1.5 * need, 0)
  expect(b.shortages).toBeGreaterThan(hungry)
  for (let i = 0; i < 30 && !p.rations; i++) step(w)
  expect(p.rations).toBeGreaterThanOrEqual(1.49 * need)
  expect(p.used[rations]).toBeGreaterThanOrEqual(p.rations!)
})

it('counts preserved food in the safety of a colony', () => {
  const { w, f } = city()
  const b = found(w, f, 'colony', 'mars', '試験基地', 5000)
  b.stock.food = 0
  b.plant!.stock[rations] = 0
  expect(foodCover(b)).toBe(0)
  const room = pantryRoom(b)
  b.plant!.stock[rations] = room
  expect(foodCover(b)).toBe(1)
  expect(pantryRoom(b)).toBeCloseTo(0)
})

it('sorts out the stores of worlds saved before food spoiled', () => {
  const { w, f } = city()
  const colony = found(w, f, 'colony', 'mars', '試験基地', 5000)
  delete w.pantries
  const home = w.bases.b0
  for (const b of [home, colony]) b.stock.food = 20 * b.reserves.food
  const old = colony.stock.food + colony.plant!.stock[rations]
  const saved: World = JSON.parse(JSON.stringify(w))
  stockPantries(saved)
  const [a, c] = [saved.bases.b0, saved.bases[colony.id]]
  expect(a.stock.food).toBeLessThanOrEqual(foodUse(a) * storeDays(a) * 1.001)
  expect(c.stock.food + c.plant!.stock[rations]).toBeCloseTo(old, 3)
  const again = JSON.stringify(saved)
  stockPantries(saved)
  expect(JSON.stringify(saved)).toBe(again)
  for (let i = 0; i < 60; i++) step(saved)
  expect(saved.bases[colony.id].population).toBeGreaterThan(0)
})
