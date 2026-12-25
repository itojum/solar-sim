import { expect, it } from 'vitest'
import { createWorld } from './index'
import { launch, transfer } from './logistics'
import { checkVoyages, voyageRisk } from './voyage'

function scenario() {
  const w = createWorld(55)
  const b = w.bases.b0,
    f = w.factions[b.ownerId]
  const r = transfer(w, 'earth', 'moon', f)!
  const s = launch(w, 'cargo', f, b, r, 'b1')
  w.day = r.depart + 1
  return { w, b, f, r, s }
}
it('uses fuel margin, damage, flight length and technology, and draws once per leg', () => {
  const { w, b, f, r, s } = scenario()
  const initial = voyageRisk(w, s)
  b.damage = 1
  r.arrive += 500
  expect(voyageRisk(w, s)).toBeGreaterThan(initial)
  const stressed = voyageRisk(w, s)
  f.tech.propulsion = 5
  expect(voyageRisk(w, s)).toBe(stressed)
  expect(voyageRisk(w, { ...s, engine: 5 })).toBeLessThan(stressed)
  checkVoyages(w)
  expect(s.checkedLeg).toBeDefined()
  const clone = structuredClone(w)
  const rng = clone.rngState
  checkVoyages(clone)
  expect(clone.rngState).toBe(rng)
})
it.each(['cargo', 'migration', 'tour', 'return', 'warship'] as const)(
  'resolves a %s lost in flight before unloading',
  (kind) => {
    const { w, r, s } = scenario()
    if (kind === 'warship') {
      s.kind = 'warship'
      w.wars.push({
        shipId: s.id,
        attacker: 'f0',
        defender: 'f1',
        targetId: 'b1',
        started: w.day,
        supply: 70,
        siege: 0,
        cause: 'test',
      })
    } else if (kind !== 'cargo') {
      s.travel = kind
      s.passengers = 25
    }
    s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
    s.failureDay = w.day
    const before = w.bases.b1.stock.food
    checkVoyages(w)
    expect(w.ships[s.id]).toBeUndefined()
    expect(w.wars).toHaveLength(0)
    expect(w.bases.b1.stock.food).toBe(before)
    expect(
      w.chronicle.some((e) => e.kind === 'crisis' && e.actors.includes(s.id)),
    ).toBe(true)
  },
)

import { renewBookings } from './migrate'
import { isRouteSafe, position, lambert } from '../orbit'
it('updates a legacy pending Sun-crossing booking before departure', () => {
  const { w, s, f } = scenario()
  f.tech.propulsion = 5
  delete s.engine // Legacy saves did not track the installed propulsion unit.
  const depart = 9920.5,
    arrive = depart + 6
  const r1 = position('earth', depart),
    r2 = position('mars', arrive)
  s.route = {
    from: 'earth',
    to: 'mars',
    r1,
    v1: lambert(r1, r2, 6)!.v1,
    depart,
    arrive,
    dv: 99,
  }
  expect(isRouteSafe(s.route)).toBe(false)
  renewBookings(w)
  expect(w.ships[s.id]).toBeDefined()
  expect(isRouteSafe(s.route)).toBe(true)
})
