import { it, expect } from 'vitest'
import { createWorld } from './index'
import { found } from './economy'
import { cargoRoute, roundTrip, assignFreighter } from './haul'
import { launch, transfer } from './logistics'
import { costForLeg } from './shipCosts'
import { cruiseLimit } from '../orbit/drive'
it('quotes electric freight separately from fast passenger and emergency transport on the same day', () => {
  const w = createWorld(2026),
    a = w.bases.b0,
    f = w.factions[a.ownerId]
  f.tech.propulsion = 4
  f.tech.shipbuilding = 4
  for (const hull of a.parked!) hull.engine = 4
  const b = found(w, f, 'colony', 'mars', '試験港', 20000)
  const fast = transfer(w, 'earth', 'mars', f)!
  expect(cargoRoute(w, a, b)).toEqual(fast)
  f.tech.energy = 4
  expect(cargoRoute(w, a, b, true)).toEqual(fast)
  const r = cargoRoute(w, a, b)!
  expect(r.cruise?.level).toBe(4)
  expect(r.arrive).toBeGreaterThan(fast.arrive)
  const load = { hullMass: 20, payloadMass: 460, reused: true, port: a }
  const quote = costForLeg(f, r, 'cargo', load)
  expect(quote.fuel).toBeLessThan(costForLeg(f, fast, 'cargo', load).fuel)
  expect(quote.fuel).toBeGreaterThan(
    costForLeg(f, r, 'cargo', { ...load, payloadMass: 20 }).fuel,
  )
  const invalid = structuredClone(r)
  invalid.cruise!.samples.at(-1)!.p[0] += 0.01
  expect(roundTrip(w, a, b, invalid, { mass: 18, volume: 20 })).toBeNull()
  const plan = roundTrip(w, a, b, r, { mass: 18, volume: 20 })!
  expect(plan.cost.fuel).toBeGreaterThan(0)
  const ship = launch(w, 'cargo', f, a, r, b.id, plan.cost)
  assignFreighter(ship, plan, w)
  expect(ship.dvLeft).toBeCloseTo(cruiseLimit(4) - r.dv)
  expect(ship.returnRoute?.cruise).toBeUndefined()
  f.tech.energy = 1
  expect(ship.route!.cruise?.level).toBe(4)
})
