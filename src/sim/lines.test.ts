import { it, expect } from 'vitest'
import { createWorld, relationKey } from './index'
import { found } from './economy'
import { commerce } from './commerce'
import { defer, recordShipment, reviewLines, lineKey, survey, berths } from './lines'

function market() {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = found(w, w.factions.f1, 'colony', 'moon', '月面都市', 50000)
  b.merchants = 1e7
  for (const x of Object.values(w.bases))
    if (x !== a && x !== b) x.blockade = 'f0'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  const p = a.plant!,
    q = b.plant!
  p.target[21] = q.target[21] = 10000
  p.stock[21] = 11000
  q.stock[21] = 8400
  p.price[21] = 14
  p.unitCost![21] = 12
  q.price[21] = 46
  q.productionCost![21] = 36
  q.made[21] = q.used[21] = 300
  return { w, a, b, q, key: lineKey(a, b, 21) }
}
it('renews after consumption, prevents duplicate freight, and suspends uneconomic trips', () => {
  const { w, q, key } = market()
  commerce(w)
  expect(w.lines![key].trips).toBe(1)
  w.day = w.lines![key].next
  commerce(w)
  expect(Object.keys(w.ships)).toHaveLength(1)
  const s = Object.values(w.ships)[0]
  delete w.ships[s.id]
  w.day = w.lines![key].next
  commerce(w)
  expect(w.lines![key].trips).toBe(2)
  q.price[21] = 1
  w.day = w.lines![key].next
  commerce(w)
  expect(w.lines![key].misses).toBe(1)
})
it('releases lapsed priorities and drops embargoed orders immediately', () => {
  const { w, a, b, key } = market()
  recordShipment(w, a, b, 21, 300, 400)
  for (let n = 0; n < 6; n++) {
    w.day = w.lines![key].next
    defer(w, reviewLines(w)[0])
  }
  reviewLines(w)
  expect(w.lines![key]).toBeUndefined()
  recordShipment(w, a, b, 21, 300, 400)
  w.relations[relationKey(a.ownerId, b.ownerId)] = -50
  reviewLines(w)
  expect(w.lines![key]).toBeUndefined()
})

it('lets three independent merchants dispatch in the same month', () => {
  const w = createWorld(2026)
  for (const x of Object.values(w.bases)) x.blockade = 'f0'
  for (const [k, item] of [21, 28, 29].entries()) {
    const a = w.bases['b' + k]
    delete a.blockade
    const b = found(
      w,
      w.factions[a.ownerId],
      'colony',
      'moon',
      '輸入港' + k,
      50000,
    )
    b.merchants = 1e7
    const p = a.plant!,
      q = b.plant!
    for (const x of [p, q])
      for (let j = 5; j < 40; j++) {
        x.stock[j] = 0
        x.target[j] = 0
        x.made[j] = x.used[j] = 0
      }
    p.target[item] = q.target[item] = 10000
    p.stock[item] = 11000
    q.stock[item] = 8400
    p.price[item] = 14
    p.unitCost![item] = 12
    q.price[item] = 500
    q.productionCost![item] = 400
    q.made[item] = q.used[item] = 300
  }
  commerce(w)
  const deliveries = Object.values(w.ships).filter((s) => s.contract)
  expect(new Set(deliveries.map((s) => s.ownerId)).size).toBe(3)
  expect(new Set(deliveries.map((s) => s.freighter?.hullId)).size).toBe(3)
})

it('checks live port capacity and reschedules a changed destination', () => {
  const { w, a, b } = market()
  a.damage = 0
  a.maintenancePaid = 1
  a.infrastructure = undefined
  a.industry = 10
  a.facilities[5].level = 0
  expect(berths(a)).toBe(2)
  a.facilities[5].level = 1
  expect(berths(a)).toBe(3)
  a.damage = 0.5
  expect(berths(a)).toBe(1)
  a.damage = 0
  a.industry = 10000
  expect(berths(a)).toBe(7)
  expect(survey(w, a, b, 0)).toBe(true)
  b.bodyId = 'mars'
  const offset = Number(b.id.slice(1)) * 11
  for (let month = 0; month < 12; month++)
    expect(survey(w, a, b, month)).toBe((month + offset) % 3 === 0)
})
