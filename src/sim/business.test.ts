import { it, expect } from 'vitest'
import { coldWorld, createWorld } from './index'
import { operatingSites } from './workplaces'
import { sellOutput } from './sales'
import { settleBusiness } from './business'
import { recruit } from './labor'
import { enterprises } from './factories'
import { reviewFactories, developFactories } from './industrialPolicy'
import { manufacture, productionRestriction } from './products'
import { monthlyMaintenance } from './facilities'
import { initializeAccounts } from './accounts'

const name = '製鋼所'
function fixture() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    p = b.plant!
  b.factories = [name]
  b.stock = { ...b.reserves }
  function close(result: number, reopen = false, protectedOrder = false) {
    w.day += 30
    return settleBusiness(w, b, name, result, 10, reopen, protectedOrder)
  }
  return { w, b, f, p, close }
}
it('uses reserves to absorb short losses, then cuts physical output, maintenance and staffing and restarts on demand', () => {
  const { b, f, p, close } = fixture()
  p.stock[15] = p.stock[16] = 0
  const full = structuredClone(b)
  const first = close(-10)
  expect(first.reserves).toBe(110)
  expect(first.rate).toBe(1)
  close(-10)
  expect(close(-10).state).toBe('減産')
  recruit(b, f.tech.automation)
  expect(first.workers).toBeLessThan(first.jobs!)
  expect(monthlyMaintenance(b, f).energy).toBeLessThan(
    monthlyMaintenance(full, f).energy,
  )
  manufacture(b, f, p, false)
  manufacture(full, f, full.plant!, false)
  expect(p.made[15]).toBeGreaterThan(0)
  expect(p.made[15]).toBeLessThan(full.plant!.made[15])
  for (let m = 3; m < 9; m++) close(-10)
  expect(first.state).toBe('休止')
  expect(productionRestriction(b, f, 15)).toContain('休止')
  manufacture(b, f, p, false)
  expect(p.made[15]).toBe(0)
  expect(close(-3, true).state).toBe('減産')
  for (let m = 0; m < 5; m++) close(10)
  expect(first.rate).toBe(1)
  expect(first.losses).toBe(0)
})
it('recomputes staffing and shifts for each production plan, including zero-rate lines', () => {
  const { b, f, p, close } = fixture()
  const shop = close(10)
  recruit(b, f.tech.automation)
  p.stock[15] = 0
  const other = structuredClone(b)
  shop.rate = 0
  expect(productionRestriction(b, f, 15)).toBeUndefined()
  manufacture(b, f, p, false)
  expect(p.available![15]).toBe(0)
  manufacture(other, f, other.plant!, false)
  expect(other.plant!.available![15]).toBeGreaterThan(0)
  shop.rate = 1
  const workers = shop.workers
  shop.workers = 0
  expect(productionRestriction(b, f, 15)).toBe(name + 'の操業要員不足')
  manufacture(b, f, p, false)
  expect(p.available![15]).toBe(0)
  shop.workers = workers
  shop.state = '閉鎖'
  expect(productionRestriction(b, f, 15)).toBeUndefined()
  manufacture(b, f, p, false)
  expect(p.available![15]).toBe(0)
  shop.state = '休止'
  expect(productionRestriction(b, f, 15)).toBe(name + 'が休止中')
})

it('values landed inputs, writes down excess stock and frees the slot after prolonged losses without rebuilding on the same terms', () => {
  const { w, b, f, p } = fixture()
  const funds = f.budget?.reserves
  for (let m = 0; m < 30; m++) {
    w.day += 30
    for (const i of [15, 16]) {
      p.made[i] = 1e7
      p.productionCost![i] = 10
      p.price[i] = 1
      p.stock[i] = p.target[i] * 2
    }
    reviewFactories(w, b, f)
  }
  expect(b.factories).toEqual([])
  expect(enterprises(b)).toEqual([
    ...b.facilities.slice(0, 5).map((site) => site.type),
    '造船所',
  ])
  const x = b.businesses![name]
  expect(x.state).toBe('閉鎖')
  expect(x.reserves).toBe(0)
  expect(x.revenue! - x.cost!).toBeCloseTo(x.profit)
  expect(
    w.chronicle.filter((e) => e.text.includes(name + 'が採算悪化')),
  ).toHaveLength(1)
  developFactories(w, b, f)
  expect(b.factoryProjects?.map((x) => x.name) ?? []).not.toContain(name)
  expect(f.budget?.reserves).toEqual(funds)
  const saved = JSON.parse(JSON.stringify(w))
  initializeAccounts(saved)
  expect(saved.bases[b.id].businesses).toEqual(b.businesses)
  expect(saved.bases[b.id].factories).toEqual([])
})
it('observes the break-even price and feedstock before a suspended factory resumes', () => {
  const { w, b, f, p, close } = fixture()
  for (let m = 0; m < 10; m++) close(-20)
  p.made.fill(0)
  p.price[15] = p.price[16] = 100
  p.stock[15] = p.stock[16] = 0
  p.stock[1] = 0
  reviewFactories(w, b, f)
  expect(b.businesses![name].state).toBe('休止')
  p.stock[1] = 10
  reviewFactories(w, b, f)
  expect(b.businesses![name].state).toBe('減産')
})

it('posts the idle factory’s current cost even if stock already covers orders', () => {
  const { w, b, f, p, close } = fixture()
  for (let m = 0; m < 10; m++) close(-20)
  p.made.fill(0)
  p.stock[15] = p.target[15]
  p.productionCost![15] = -1
  reviewFactories(w, b, f)
  expect(p.productionCost![15]).toBeGreaterThan(0)
  expect(b.businesses![name].state).toBe('休止')
})

it('settles a deferred group with the current factories and current sales', () => {
  const { w, b, p } = fixture()
  const review = (world: typeof w) => {
    const site = world.bases[b.id]
    const jobs: Array<() => void> = []
    reviewFactories(world, site, world.factions[site.ownerId], jobs, {})
    expect(jobs).toHaveLength(1)
    for (const finish of jobs) finish()
  }
  b.factories = [name, '食品工場']
  p.made[15] = 12
  p.made[31] = 0
  review(w)
  w.day += 30
  b.factories.reverse()
  p.made[15] = 0
  p.made[31] = 8
  const fresh = structuredClone(w)
  review(w)
  review(fresh)
  expect(b).toEqual(fresh.bases[b.id])
  expect(w.factions[b.ownerId]).toEqual(fresh.factions[b.ownerId])
})

it('keeps factory settlement independent of the next site’s invoice', () => {
  const { w, b, p } = fixture()
  b.factories = [name, '食品工場']
  p.inputLots = [15, 2, 5, 31, 3, 8, 15, 1, 40]
  const fresh = structuredClone(w)
  const close = (world: typeof w, charges?: Float64Array) => {
    const site = world.bases[b.id]
    const pending: Array<() => void> = []
    reviewFactories(world, site, world.factions[site.ownerId], pending, undefined, charges)
    charges?.fill(1e12)
    for (const settle of pending) settle()
  }
  close(w, new Float64Array(40))
  close(fresh)
  expect(b).toEqual(fresh.bases[b.id])
  expect(w.factions[b.ownerId]).toEqual(fresh.factions[b.ownerId])
})

it('charges a branch for the current equipment even if registration predates a refit', () => {
  const b = createWorld(2026).bases.b0
  const workplace = operatingSites(b).find((row) => row.name === name)!
  const shop = workplace.shop
  b.stock.energy = 1
  b.maintenancePaid = 1
  b.plant!.made[15] = 2
  shop.payroll = 20
  b.equipment![name] = { ...b.equipment![name], tools: 0 }
  const fresh = structuredClone(b)
  const actual = sellOutput(b, name, [15], [{ site: b, shop, weight: 1, workplace }])
  const expected = sellOutput(fresh, name, [15], [
    { site: fresh, shop: fresh.businesses![name], weight: 1 },
  ])
  expect(actual).toEqual(expected)
  expect(b.enterpriseStock).toEqual(fresh.enterpriseStock)
})
