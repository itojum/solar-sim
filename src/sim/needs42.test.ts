import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { prepareServices, serviceWork, services } from './services'
import { retrain, recruit } from './labor'
import { grade } from './quality'

function site() {
  const w = createWorld(77)
  for (let i = 0; i < 30; i++) step(w)
  return w.bases.b0
}
it('allows richer baskets beyond the former ceiling subject to purchasing power and local installation', () => {
  const b = site()
  const m = b.serviceMarket!.情報通信
  const gear = b.equipment!.情報通信
  b.serviceDemand = b.population * 0.5
  b.stock.energy = 1
  prepareServices(b)
  const first = m.orders
  b.serviceDemand *= 4
  prepareServices(b)
  expect(m.orders).toBeGreaterThan(first)
  expect(m.orders).toBeGreaterThan(4 * b.population)
  expect(
    services.reduce(
      (sum, k) => sum + b.serviceMarket![k].orders * b.serviceMarket![k].price,
      0,
    ),
  ).toBeLessThan(b.serviceDemand)
  gear.levels.automation = gear.levels.navigation = 5
  prepareServices(b)
  expect(m.quality).toBeGreaterThan(1)
  const places = serviceWork(b, '情報通信', 1, 40).output / m.price
  b.serviceDemand = 0
  prepareServices(b)
  expect(m.quality).toBe(1)
  expect(serviceWork(b, '情報通信', 1, 40).output / m.price).toBeGreaterThan(
    places,
  )
})
it('derives new goods performance from the actual local process and upkeep', () => {
  const b = site()
  const x = (b.equipment!.電子部品工場 ??= structuredClone(
    b.equipment!.情報通信,
  ))
  x.levels.automation = x.levels.navigation = 5
  b.damage = 0
  b.maintenancePaid = 1
  const high = grade(b, 24)
  expect(high).toBeGreaterThan(1)
  b.damage = 0.5
  expect(grade(b, 24) - 1).toBeCloseTo((high - 1) / 2)
  expect(grade(b, 0)).toBe(1)
})
it('reclassifies skilled workers only when both training and open positions exist', () => {
  const b = site()
  const a = b.academy!,
    m = b.serviceMarket!['教育・職業訓練']
  b.labor!.unemployed = 10000
  b.businesses!.医療.openings = b.population
  const original = a.engineers
  m.served = m.remoteIn = 0
  retrain(b)
  expect(a.engineers).toBe(original)
  m.served = m.remoteIn = 100000
  m.importedTraining = 100000
  const n = a.force
  retrain(b)
  expect(a.engineers - original).toBe(55)
  expect(a.force).toBe(n)
  expect(a.scientists + a.skilled + a.engineers).toBeLessThanOrEqual(n)
})
it('freezes discretionary recruitment during arrears while retaining technical staffing needs', () => {
  const b = site()
  b.serviceDemand = b.population * 0.08
  const firm = b.businesses!['商業・生活支援']
  firm.delinquent = 4
  firm.workers = 0
  recruit(b, 1)
  expect(firm.openings).toBeGreaterThan(0)
  expect(firm.hired).toBe(0)
  expect(firm.workers).toBe(0)
})

it('trains replacement operators on the job without creating workers or researchers', async () => {
  const { apprenticeships } = await import('./labs')
  const b = site()
  const a = b.academy!
  const before = { ...a }
  // No power was delivered in the closing, nor is any left.
  const used = b.plant!.used[2]
  b.stock.energy = b.plant!.used[2] = 0
  apprenticeships(b)
  expect(a).toEqual(before)
  // Shifts that used up the last of the power have still trained people.
  expect(used).toBeGreaterThan(0)
  b.plant!.used[2] = used
  apprenticeships(b)
  expect(a.skilled).toBeGreaterThan(before.skilled)
  expect(a.engineers).toBeGreaterThan(before.engineers)
  expect(a.scientists).toBe(before.scientists)
  expect(a.force).toBe(before.force)
  expect(a.skilled + a.engineers + a.scientists).toBeLessThanOrEqual(a.force)
})
it('reduces shortage-driven wage premiums when the employer has persistent losses', () => {
  const b = site()
  const x = b.businesses!.浄水施設
  x.openings = 2 * x.workers!
  // Keep the payroll ceiling above both offers so the test isolates
  // the effect of earnings, even in a city with millions of workers.
  x.turnoverTrend = 3 * x.payroll!
  x.earningsTrend = -0.5 * x.turnoverTrend
  const solvent = structuredClone(b)
  solvent.businesses!.浄水施設.earningsTrend = 0.1 * x.turnoverTrend
  recruit(b, 1)
  recruit(solvent, 1)
  expect(x.wage).toBeLessThan(solvent.businesses!.浄水施設.wage!)
})

it('keeps a small backorder for scarce medicines without rationing breathing oxygen', async () => {
  const { attainable } = await import('./households')
  const b = site(),
    p = b.plant!
  p.stock[28] = p.made[28] = 0
  p.target[28] = 100
  expect(attainable(b, 28)).toBe(0.25)
  p.stock[5] = p.made[5] = 0
  p.target[5] = 100
  expect(attainable(b, 5)).toBe(1)
  p.made[28] = 50
  expect(attainable(b, 28)).toBe(1)
})
