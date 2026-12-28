import { expect, it } from 'vitest'
import { createWorld, relationKey, resources } from './index'
import { found } from './economy'
import { aidRow, observeAid, tryAid, type AidStudy } from './aidStudy'
import { arrivals, resupply } from './logistics'
import { layOutWorld } from './shapes'

function fixture() {
  const w = createWorld(2026),
    from = w.bases.b0,
    donor = w.factions[from.ownerId],
    a = w.factions.f1
  const b = found(w, a, 'colony', 'moon', '新都', 8000)
  a.parentId = 'f2'
  a.capitalId = b.id
  a.accounts!.gdp = 1e6
  a.values.autonomy = 95
  a.bilateral = { [donor.id]: 1 }
  for (const f of [a, donor])
    f.budget = { ...f.budget, reserves: 1e6 } as NonNullable<typeof f.budget>
  for (const port of Object.values(w.bases))
    if (port !== from && port !== b) port.blockade = 'f2'
  for (const r of resources) from.stock[r] = from.reserves[r] * 2
  from.balance.water = 1e6
  w.relations[relationKey(a.id, donor.id)] = 95
  const study: AidStudy = { active: true, countries: {}, pacts: {} }
  w.aidStudy = study
  return { w, b, from, donor, a, study }
}
it('requires a third party with transport and pays a real standby fee', () => {
  const { w, b, from, donor, a, study } = fixture()
  expect(tryAid(w, a, donor.id, 60)).toBe(false)
  expect(tryAid(w, a, 'f2', 60)).toBe(true)
  expect(donor.budget!.reserves).toBe(1000100)
  expect(a.budget!.reserves).toBe(999900)
  const saved = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  expect(saved.aidStudy).toEqual(study)
  b.stock = { ...b.reserves, water: 0 }
  const before = from.stock.water
  resupply(w, b)
  const ship = Object.values(w.ships).find((s) => s.aidRecipient === a.id)!
  expect(ship.cargo.water).toBeGreaterThan(0)
  expect(from.stock.water).toBeLessThan(before)
  expect(aidRow(study, donor.id).freightAndCargo).toBeGreaterThan(0)
  w.day = ship.route!.arrive
  arrivals(w)
  expect(b.stock.water).toBeGreaterThan(0)
  expect(aidRow(study, a.id).deliveries).toBe(1)
})
it('records an unfulfilled call at expiry, and rejects a missing fleet', () => {
  const { w, a, study, from, donor } = fixture()
  expect(tryAid(w, a, 'f2', 60)).toBe(true)
  study.pacts[a.id].called = true
  w.day += 360
  observeAid(w, study)
  expect(study.pacts).toEqual({})
  expect(aidRow(study, a.id).failed).toBe(1)
  for (const b of Object.values(w.bases))
    if (b.ownerId === donor.id) b.parked = []
  expect(from.parked).toEqual([])
  expect(tryAid(w, a, 'f2', 60)).toBe(false)
})
