import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { found } from './economy'
import { abandon } from './stability'
import { reopening } from './reopening'
import { material } from './materialId'
import { fundSettlers } from './siteFixture'
import { arrivals, expand } from './logistics'

it.each([0.61, 0.62, 1])(
  'pays for repair cargo at departure and lands it once at damage %s',
  (damage) => {
    const w = coldWorld(2026),
      f = w.factions.f0,
      origin = w.bases.b0
    const b = found(w, f, 'colony', 'moon', '旧港', 8500)
    b.damage = damage
    abandon(w, b, '退避')
    w.day += 800
    fundSettlers(f, origin)

    const stock = origin.plant!.stock
    stock[material] = 1e6
    for (let i = 0; i < 300 && !Object.keys(w.ships).length; i++)
      expand(w, f, [origin, b])
    const s = Object.values(w.ships)[0]
    const expected =
      reopening(b, f, s.route!.arrive - w.day, s.passengers)?.material ?? 0
    expect(s.targetId).toBe(b.id)
    expect(s.repairCargo ?? 0).toBeCloseTo(expected)
    expect(1e6 - stock[material]).toBeCloseTo(s.kit! + expected)
    const prior = b.plant!.stock[material]
    s.colonyChance = 1
    w.day = s.route!.arrive
    const saved = JSON.parse(JSON.stringify(w))
    arrivals(saved)
    arrivals(saved)
    expect(saved.bases[b.id].plant.stock[material] - prior).toBeCloseTo(
      expected,
    )
    expect(saved.bases[b.id].damage).toBe(damage)
  },
)
it('prices deterioration in transit and remembers supply failures without mutating the site', () => {
  const w = coldWorld(168),
    f = w.factions.f0,
    b = found(w, f, 'colony', 'ganymede', '旧基地', 20000)
  abandon(w, b, '生命維持設備の停止')
  b.damage = 0.1
  const saved = JSON.parse(JSON.stringify(b))
  expect(reopening(saved, f, 0, 7000)?.minDays).toBe(840)
  delete saved.lastAbandonment
  expect(reopening(saved, f, 0, 7000)).toBeUndefined()
  const plan = reopening(saved, f, 36525, 7000)!
  expect(plan.months).toBeGreaterThan(7)
  expect(plan.material).toBeGreaterThan(0)
  expect(plan.upkeep.energy).toBeGreaterThan(0)
  expect(saved.damage).toBe(0.1)
  expect(saved.status).toBe('abandoned')
})
