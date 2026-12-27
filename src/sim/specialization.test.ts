import { expect, it } from 'vitest'
import { coldWorld, resources, techs } from './index'
import { found, refresh } from './economy'
import { manufacture, products, productionRestriction } from './products'
import { automatedYard, shipyardLevel, shipyardRequirement } from './industry'
import { nextInvestment } from './facilities'
import { buildMonth, supplySite } from './siteFixture'

function port(body: string, people: number) {
  const w = coldWorld(2026),
    f = w.factions.f0
  for (const t of techs) f.tech[t] = 5
  const b = found(w, f, 'colony', body, '港', people)
  // Mature fixture with trained staff and commissioned local equipment.
  Object.assign(b.local!.levels, f.tech)
  for (const x of Object.values(b.equipment!)) Object.assign(x.levels, f.tech)
  b.status = 'stable'
  b.stability = 95
  for (const facility of b.facilities) facility.level = 4
  if (b.habitat) b.habitat.level = 4
  for (const r of resources) b.stock[r] = b.reserves[r]
  refresh(b, f)
  return { w, b, f, p: b.plant! }
}
it('supports every commodity somewhere on Earth while every region imports some goods', () => {
  const w = coldWorld(123)
  const covered = new Set<number>()
  const yards = new Map<string, number>()
  for (const b of Object.values(w.bases)) {
    if (b.kind !== 'city') continue
    const f = w.factions[b.ownerId]
    yards.set(f.id, (yards.get(f.id) ?? 0) + shipyardLevel(b))
    const local = products
      .map((_, i) => i)
      .filter((i) => !productionRestriction(b, f, i))
    expect(local.length).toBeLessThan(products.length)
    for (const i of local) covered.add(i)
    manufacture(b, f, b.plant!, false)
    for (let i = 5; i < 40; i++) {
      if (!local.includes(i)) expect(b.plant!.made[i]).toBe(0)
    }
  }
  for (const id in w.factions) expect(yards.get(id)).toBe(2)
  expect(covered.size).toBe(products.length)
})
it('requires local deposits for extraction while a processor can draw from imported stock', () => {
  const { b, f, p } = port('moon', 9000)
  expect(productionRestriction(b, f, 14)).toBeDefined()
  expect(productionRestriction(b, f, 18)).toContain('樹脂工場')
  b.factories!.push('樹脂工場')
  expect(productionRestriction(b, f, 18)).toBeUndefined()
  // A real downstream contract creates a bid for the imported feedstock.
  b.supplyOrders = Array(40).fill(0)
  b.supplyOrders[18] = 1
  p.stock[14] = 0
  manufacture(b, f, p, false)
  expect(p.made[14]).toBe(0)
  expect(p.made[18]).toBe(0)
  expect(p.target[14]).toBeGreaterThan(0)
  p.stock[14] = 10
  manufacture(b, f, p, false)
  expect(p.made[14]).toBe(0)
  expect(p.made[18]).toBeGreaterThan(0)
  expect(p.inputs[14]).toBeGreaterThan(0)
  expect(p.stock[14] + p.used[14]).toBeCloseTo(10)
  expect(p.price.every(Number.isFinite)).toBe(true)
  const titan = port('titan', 9000)
  titan.b.factories!.push('炭化水素採取場')
  titan.b.supplyOrders = Array(40).fill(0)
  titan.b.supplyOrders[14] = 1
  manufacture(titan.b, titan.f, titan.p, false)
  expect(titan.p.made[14]).toBeGreaterThan(0)
  expect(titan.p.made[10]).toBe(0)
})
it('requires workforce, plant, and technology separately for advanced manufacturing', () => {
  const { b, f, p } = port('mars', 4000)
  expect(productionRestriction(b, f, 21)).toContain('工業力')
  b.industry = 60
  expect(productionRestriction(b, f, 21)).toContain('人口')
  b.population = 30000
  b.local!.levels.automation = f.tech.automation = 2
  expect(productionRestriction(b, f, 21)).toContain('効率レベルⅤ')
  manufacture(b, f, p, false)
  expect(p.made[21]).toBe(0)
  expect(p.halted![21]).toBe(true)
  b.local!.levels.automation = f.tech.automation = 5
  expect(productionRestriction(b, f, 21)).toContain('半導体工場')
  b.factories!.push('半導体工場')
  expect(productionRestriction(b, f, 21)).toBeUndefined()
  p.stock[8] = p.stock[11] = p.stock[19] = 100
  manufacture(b, f, p, false)
  expect(p.made[21]).toBeGreaterThan(0)
})
it('constructs a staffed yard through paid installments after local services mature', () => {
  const { w, b, f } = port('moon', 10000)
  b.status = 'settling'
  expect(shipyardRequirement(b, f)).toBeTruthy()
  expect(nextInvestment(b, f)?.target).not.toBe(5)
  b.status = 'stable'
  expect(shipyardRequirement(b, f)).toBeUndefined()
  const order = nextInvestment(b, f)!
  expect(order.name).toBe('造船所')
  supplySite(b)
  for (let i = 0; i < order.months; i++) {
    expect(shipyardLevel(b)).toBe(0)
    buildMonth(w, b, f)
  }
  expect(b.plant!.publicOrders).toBeGreaterThan(0)
  expect(shipyardLevel(b)).toBe(1)
  b.damage = 0.35
  expect(shipyardLevel(b)).toBe(0)
  expect(productionRestriction(b, f, 35)).toContain('船体部材工場')
  b.factories = ['船体部材工場']
  expect(productionRestriction(b, f, 35)).toBeUndefined()
})
it('requires dedicated automation and heavier construction at an unmanned mine', () => {
  const { w, b, f } = port('io', 0)
  b.facilities.push({ type: '造船所', level: 3 })
  expect(shipyardLevel(b)).toBe(0)
  expect(shipyardRequirement(b, f)).toContain('自動造船所')
  b.facilities.pop()
  b.local!.levels.automation = f.tech.automation = 4
  expect(shipyardRequirement(b, f)).toContain('効率レベルⅧ')
  expect(nextInvestment(b, f)?.target).not.toBe(5)
  b.local!.levels.automation = f.tech.automation = 8
  b.stock.energy = b.reserves.energy * 0.6
  expect(shipyardRequirement(b, f)).toContain('65%')
  b.stock.energy = b.reserves.energy
  const order = nextInvestment(b, f)!
  expect(order.name).toBe(automatedYard)
  expect(order.months).toBeGreaterThan(24)
  supplySite(b)
  for (let i = 0; i < order.months; i++) buildMonth(w, b, f)
  expect(shipyardLevel(b)).toBe(1)
  expect(productionRestriction(b, f, 35)).toContain('船体部材工場')
  b.factories!.push('船体部材工場')
  expect(productionRestriction(b, f, 35)).toBeUndefined()
  expect(productionRestriction(b, f, 28)).toContain('有人')
  expect(b.population).toBe(0)
})
