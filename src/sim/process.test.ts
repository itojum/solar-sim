import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { normal, processRecipe, products } from './products'
import { reviewMethods } from './methods'
import { learnCluster, replacementDesk, compileMethod } from './process'

it('uses the installed machinery, preserving a strict input dependency order', () => {
  const w = createWorld(2026)
  for (let day = 0; day < 30; day++) step(w)
  const b = w.bases.b0
  const levels = b.equipment!.医薬品工場.levels
  levels.automation = 1
  w.factions[b.ownerId].tech.automation = 5
  expect(processRecipe(b, 28)).toEqual(products[28].recipe)
  levels.automation = 5
  const next = processRecipe(b, 28)
  expect(next.find(([id]) => id === 25)?.[1]).toBeGreaterThan(0)
  expect(next.find(([id]) => id === 2)?.[1]).toBeGreaterThan(1.45)
  for (let i = 0; i < 40; i++)
    for (const [id, n] of compileMethod(products[i].recipe, 5, i)) {
      expect(id).toBeLessThan(i)
      expect(n).toBeGreaterThan(0)
    }
})

it('charges only actual equipment deliveries and protects payroll', () => {
  const w = createWorld(2026)
  for (let day = 0; day < 30; day++) step(w)
  const b = w.bases.b0
  const name = '製鋼所'
  const shop = b.businesses![name]
  b.factories = [name]
  b.businesses = { [name]: shop }
  shop.workers = shop.openings
  b.equipment![name].levels.automation = 5
  Object.assign(shop, {
    rate: 1,
    state: '稼働',
    arrears: 0,
    wageClaim: 0,
    subsidy: 0,
    customerFunds: 100,
    merchantDue: 0,
    advanced: 0,
    float: 0,
    payroll: 20,
    reserves: 120,
  })
  const desk = replacementDesk()
  desk.order(b, 1000)
  expect(desk.budget[26]).toBe(0)
  shop.customerFunds = 0
  desk.order(b, 1000)
  expect(desk.budget[26]).toBeGreaterThan(0)
  desk.delivered[26] = 0.5
  desk.settle(b)
  expect(shop.reserves).toBeCloseTo(120 - 1.8 * 0.65 * 0.5)
  shop.arrears = 1
  desk.order(b, 1000)
  expect(desk.budget[26]).toBe(0)
})

it('learning by doing rewards local suppliers, then decays when production stops', () => {
  const w = createWorld(2026)
  for (let day = 0; day < 30; day++) step(w)
  const b = w.bases.b0
  const name = '製鋼所'
  const gear = b.equipment![name]
  const train = () => learnCluster(b, name, 15, normal[15], products, 1000)
  const made = b.plant!.made
  gear.cluster = 0
  made[15] = 1000
  made[7] = 0
  train()
  const solo = gear.cluster
  gear.cluster = 0
  made[7] = 100
  train()
  const network = gear.cluster
  expect(network).toBeGreaterThan(solo)
  made[15] = 0
  train()
  expect(gear.cluster).toBeLessThan(network)
})

it('bounds the cluster, lets a stopped incumbent fade and a newcomer catch up', () => {
  const w = createWorld(2026)
  for (let day = 0; day < 30; day++) step(w)
  const b = w.bases.b0
  const name = '製鋼所'
  const gear = b.equipment![name]
  const made = b.plant!.made
  const run = (from: number, closings: number, output: number) => {
    gear.cluster = from
    made[15] = output
    made[7] = output
    for (let k = 0; k < closings; k++)
      learnCluster(b, name, 15, normal[15], products, 1500)
    return gear.cluster
  }
  const busy = 2 * 1.25 * normal[15] * 1500
  // Any initial state converges to the same bounded level, whoever owns it.
  const mature = run(1, 1200, busy)
  expect(mature).toBeLessThanOrEqual(1)
  expect(mature).toBeGreaterThan(0.9)
  expect(run(0, 1200, busy)).toBeCloseTo(mature, 6)
  // A newcomer reaches nine tenths of the incumbent within 66 closings.
  expect(run(0, 66, busy) / mature).toBeGreaterThan(0.9)
  // Idling for the same time forfeits more than three fifths of the lead.
  expect(run(mature, 66, 0) / mature).toBeLessThan(0.4)
  // The incumbent's head start shrinks while both keep producing.
  expect(run(0.8, 24, busy) - run(0.2, 24, busy)).toBeLessThan(0.3)
})

it('forgets the cluster of a closed plant', () => {
  const w = createWorld(2026)
  for (let day = 0; day < 30; day++) step(w)
  const b = w.bases.b0
  b.equipment!.製鋼所.cluster = 0.9
  b.businesses!.製鋼所.state = '閉鎖'
  reviewMethods(w, b, w.factions[b.ownerId])
  expect(b.equipment!.製鋼所).toBeUndefined()
})

it('settles routine equipment renewal only for delivered goods, across all buyers', () => {
  const w = createWorld(2026)
  for (let d = 0; d < 30; d++) step(w)
  const b = w.bases.b0,
    p = b.plant!,
    desk = replacementDesk()
  const balances = () =>
    Object.values(b.businesses!).reduce((n, x) => n + x.reserves, 0)
  const before = balances(),
    paid = p.privateOrders ?? 0
  desk.order(b, 100)
  desk.delivered[24] = 0.25
  desk.delivered[25] = 0.75
  p.salePrice = Array.from(p.price)
  const value =
    desk.budget[24] * p.price[24] * 0.25 + desk.budget[25] * p.price[25] * 0.75
  expect(value).toBeGreaterThan(0)
  desk.settle(b)
  expect(before - balances()).toBeCloseTo(value, 4)
  expect(p.privateOrders! - paid).toBeCloseTo(value, 4)
})

it('sells robots for unfilled posts at a price the firm can earn back, and only those in stock', () => {
  const w = createWorld(2026)
  for (let d = 0; d < 30; d++) step(w)
  const b = w.bases.b0,
    p = b.plant!,
    desk = replacementDesk()
  for (const x of Object.values(b.businesses!)) x.workers = x.openings
  b.factories = []
  const x = b.businesses!.農場
  b.equipment!.農場.levels.automation = 4
  Object.assign(x, {
    // Isolate the order from operating buffers inherited from the city.
    capacity: 40000,
    subsidy: 0,
    wageClaim: 0,
    advanced: 0,
    float: 0,
    customerFunds: 0,
    merchantDue: 0,
    state: '稼働',
    robots: undefined,
    openings: 120000,
    workers: 60000,
    hours: 40,
    wage: 0.3,
    payroll: 18000,
    profit: 0,
    arrears: 0,
    reserves: 1e7,
  })
  p.price[26] = 60
  desk.order(b, 100, 34)
  const wanted = desk.budget[26]
  expect(wanted).toBeCloseTo(500)
  desk.delivered[26] = 0.4
  desk.settle(b)
  expect(x.robots!.units).toBeCloseTo(200)
  expect(x.robots!.value).toBeCloseTo(12000)
  expect(x.reserves).toBeCloseTo(1e7 - 12000)
  // Four years of five wages is 72. Above it the firm waits and says so.
  p.price[26] = 80
  desk.order(b, 100, 34)
  expect(desk.budget[26]).toBe(0)
  expect(desk.waiting().units).toBeGreaterThan(0)
  expect(desk.waiting().worth).toBeCloseTo(72)
})

it('lends up to 45% of the price of robots on the terms of other equipment', () => {
  const w = createWorld(2026)
  for (let d = 0; d < 100; d++) step(w)
  const b = w.bases.b0,
    f = w.factions[b.ownerId],
    desk = replacementDesk()
  for (const x of Object.values(b.businesses!)) x.workers = x.openings
  b.factories = []
  const x = b.businesses!.農場
  b.equipment!.農場.levels.automation = 4
  Object.assign(x, {
    // Isolate the order from operating buffers inherited from the city.
    capacity: 40000,
    subsidy: 0,
    wageClaim: 0,
    advanced: 0,
    float: 0,
    customerFunds: 0,
    merchantDue: 0,
    state: '稼働',
    robots: undefined,
    openings: 120000,
    workers: 60000,
    hours: 40,
    wage: 0.3,
    payroll: 18000,
    profit: 0,
    arrears: 0,
    reserves: 18000 + 110000,
    earningsTrend: 1,
  })
  f.bank!.book = f.bank!.book.filter((l) => l.base !== b.id)
  Object.assign(f.bank!, { equity: 1e9, stress: 0, loans: 0 })
  f.bank!.crisis = false
  b.plant!.price[26] = 50
  desk.order(b, 100, 34, f)
  // 11,000 of its own and 9,000 borrowed.
  expect(desk.budget[26]).toBeCloseTo(400)
  desk.delivered[26] = 0.5
  desk.settle(b, f)
  expect(x.robots!.units).toBeCloseTo(200)
  expect(x.reserves).toBeCloseTo(18000 + 110000 - 5500)
  const loan = f.bank!.book.find((l) => l.base === b.id && l.name === '農場')!
  expect(loan.balance).toBeCloseTo(4500)
  expect(loan.term).toBe(16)
})
