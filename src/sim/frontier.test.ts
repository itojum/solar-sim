import { fundSettlers } from './siteFixture'
import { expect, it } from 'vitest'
import { coldWorld, createWorld, intervene, resources, stats } from './index'
import { bodies, techs } from './core'
import { shipParts } from './industry'
import { manufacture } from './products'
import { siteLimit } from './environment'
import { economy, found } from './economy'
import { abandon, canExport } from './stability'
import { secede } from './politics'
import { arrivals, expand } from './logistics'

function independence() {
  const w = createWorld(2026),
    parent = w.factions.f0
  for (const t of techs) parent.tech[t] = 5
  const b = found(w, parent, 'colony', 'ganymede', '新港', 3500)
  for (const facility of b.facilities) facility.level = 4
  b.habitat!.level = 4
  b.status = 'stable'
  b.stability = 90
  b.identity = b.unrest = 90
  secede(w, b, parent)
  const f = w.factions[b.ownerId]
  return { w, b, f }
}
it('funds a real expedition from an independent port with a small population and adequate stocks', () => {
  const { w, b, f } = independence()
  expect(f.parentId).toBe('f0')
  expect(canExport(w, b)).toBe(true)
  const launch = () => {
    for (let i = 0; i < 300 && !Object.keys(w.ships).length; i++)
      expand(w, f, [b])
    return Object.values(w.ships)[0]
  }
  expect(launch()).toBeUndefined()
  b.facilities.push({ type: '造船所', level: 1 })
  manufacture(b, f, b.plant!, false)
  expect(launch()).toBeUndefined()
  fundSettlers(f, b)
  // The independent port has replenished the dock by importing parts.
  for (const i of shipParts) b.plant!.stock[i] = b.plant!.target[i]
  const before = { ...b.stock }
  b.stock.metal = b.reserves.metal * 0.15
  expect(launch()).toBeUndefined()
  expect(b.population).toBe(3500)
  b.stock.metal = before.metal
  const s = launch()
  expect(s.ownerId).toBe(f.id)
  expect(s.route!.depart).toBeGreaterThanOrEqual(s.readyDay!)
  for (const i of shipParts)
    expect(b.plant!.stock[i]).toBeLessThan(b.plant!.target[i])
  expect(s.passengers).toBeGreaterThan(0)
  expect(b.population + s.passengers).toBe(3500)
  for (const r of resources) {
    expect(b.stock[r] + s.cost![r] + s.cargo[r]).toBeCloseTo(before[r])
    expect(b.stock[r]).toBeGreaterThanOrEqual(b.reserves[r] * 0.15)
  }
  s.colonyChance = 1
  w.day = s.route!.arrive
  arrivals(w)
  expect(Object.values(w.bases).filter((x) => x.ownerId === f.id)).toHaveLength(
    2,
  )
  expect(stats(w, f.id)[0]).toBe(3500)
})
it('deteriorates deserted sites according to exposure while maintained robotic mines operate', () => {
  const w = createWorld(2026),
    f = w.factions.f0
  const moon = found(w, f, 'colony', 'moon', '月港', 1500)
  const mercury = found(w, f, 'colony', 'mercury', '水星港', 1500)
  const robotic = found(w, f, 'colony', 'moon', '採掘機', 0)
  for (const b of [moon, mercury, robotic]) {
    b.damage = 0.4
    if (!b.unmanned) abandon(w, b, '退避')
    expect(b.damage).toBe(0.4)
    for (let i = 1; i <= 365; i++) economy(b, w.day + i)
  }
  expect(moon.damage).toBeGreaterThan(0.4)
  expect(mercury.damage).toBeGreaterThan(moon.damage)
  expect(mercury.production).toBe(0)
  expect(robotic.damage).toBeLessThan(0.4)
  const damage = mercury.damage
  intervene(w, { kind: 'migration', target: mercury.id })
  expect(mercury.damage).toBe(damage)
  economy(mercury, ++w.day)
  expect(mercury.damage).toBeLessThan(damage)
  expect(mercury.damage).toBeGreaterThan(0.4)
})
it('records relocation and zero residents without losing the historical faction', () => {
  const { w, b, f } = independence()
  const port = found(w, f, 'colony', 'callisto', '予備港', 700)
  abandon(w, b, '避難')
  expect(f.capitalId).toBe(port.id)
  expect(stats(w, f.id)[0]).toBe(700)
  abandon(w, port, '避難')
  expect(stats(w, f.id)[0]).toBe(0)
  expect(w.chronicle.at(-1)?.text).toContain('常住人口がゼロ')
  intervene(w, { kind: 'migration', target: port.id })
  expect(stats(w, f.id)[0]).toBeGreaterThan(0)
  expect(w.factions[f.id]).toBe(f)
})

it('unlocks a bounded number of marginal sites with engineering milestones on suitable bodies', () => {
  const { w, b, f } = independence()
  const natural = bodies.ganymede.slots
  b.housingProjects = 3
  expect(siteLimit(w, b.bodyId)).toBe(natural)
  b.facilities.push(
    { type: '造船所', level: 1 },
    { type: '軌道エレベーター', level: 1 },
  )
  expect(siteLimit(w, b.bodyId)).toBe(natural + 1)
  const second = found(w, f, 'colony', 'ganymede', '副港', 4000)
  second.housingProjects = 4
  second.facilities = structuredClone(b.facilities)
  expect(siteLimit(w, b.bodyId)).toBe(natural + 1)
  abandon(w, b, '退避')
  expect(siteLimit(w, b.bodyId)).toBe(natural + 1)
  second.bodyId = 'phobos'
  expect(siteLimit(w, 'phobos')).toBe(bodies.phobos.slots)
  expect(siteLimit(w, 'jupiter')).toBe(0)
})

it('keeps damage and facility history on an actual resettlement landing', () => {
  const w = coldWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '旧月面港', 8500)
  b.damage = 0.72
  b.facilities[3].level = 4
  abandon(w, b, '退避')
  w.day += 800
  fundSettlers(f, w.bases.b0)
  for (let i = 0; i < 300 && !Object.keys(w.ships).length; i++)
    expand(w, f, [w.bases.b0, b])
  const s = Object.values(w.ships)[0]
  expect(s.targetId).toBe(b.id)
  s.colonyChance = 1
  w.day = s.route!.arrive
  arrivals(w)
  expect(b.damage).toBe(0.72)
  expect(b.facilities[3].level).toBe(4)
  expect(b.population).toBe(s.passengers)
  expect(b.status).toBe('recovering')
})
