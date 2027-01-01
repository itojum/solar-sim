import { expect, it } from 'vitest'
import { createWorld } from './index'
import { recruit } from './labor'
import {
  networkServices,
  prepareServices,
  reviewServices,
  serviceAccess,
  serviceOutput,
  serviceWork,
  services,
} from './services'

function staffed() {
  const b = createWorld(2026).bases.b0
  b.serviceDemand = b.population * 0.02
  recruit(b, 1)
  return b
}
it('clears all eight non-storable services against real staffing and a household budget', () => {
  const b = staffed()
  expect(services.length).toBe(8)
  b.businesses!.介護.workers = 0
  reviewServices(b)
  expect(b.serviceMarket!.介護.waiting).toBe(b.serviceMarket!.介護.need)
  expect(serviceAccess(b, '介護')).toBe(0)
  expect(serviceAccess(b, '医療')).toBeGreaterThan(0)
  expect(b.serviceSales).toBeLessThanOrEqual(b.serviceDemand!)
  const old = b.serviceMarket!.介護.need,
    nursery = b.serviceMarket!.保育.need
  b.demography!.elder += 0.05
  b.demography!.young -= 0.05
  prepareServices(b)
  expect(b.serviceMarket!.介護.need).toBeGreaterThan(old)
  expect(b.serviceMarket!.保育.need).toBeLessThan(nursery)
  b.serviceDemand = 0
  reviewServices(b)
  expect(b.serviceSales).toBe(0)
  expect(services.every((name) => b.serviceMarket![name].served === 0)).toBe(
    true,
  )
})
it('domestic data services use spare capacity, settle at the provider once, and cannot cross a blockade', () => {
  const from = staffed(),
    to = structuredClone(from)
  to.id = 'additional-site'
  to.bodyId = 'mars'
  from.businesses!.情報通信.workers = from.population
  to.businesses!.情報通信.workers = 0
  to.businesses!.医療.workers = 0
  to.blockade = 'hostile'
  networkServices([from, to])
  expect(to.serviceMarket!.情報通信.served).toBe(0)
  delete to.blockade
  networkServices([from, to])
  reviewServices(from, true)
  reviewServices(to, true)
  const x = from.serviceMarket!.情報通信,
    y = to.serviceMarket!.情報通信
  expect(x.remoteOut).toBeGreaterThan(0)
  expect(x.remoteOut).toBe(y.remoteIn)
  expect(y.served).toBe(y.orders)
  expect(to.serviceMarket!.医療.served).toBe(0)
  expect(to.businesses!.情報通信.revenue).toBe(0)
  expect(serviceOutput(from)).toBeCloseTo(from.serviceSales! + x.remoteIncome)
  expect(serviceOutput(to) + serviceOutput(from)).toBeCloseTo(
    from.serviceSales! + to.serviceSales!,
  )
  expect(serviceOutput(from)).toBeCloseTo(
    services.reduce((n, s) => n + from.businesses![s].revenue!, 0),
  )
})
it('renames existing firms and liabilities only once without duplicating working capital', () => {
  const b = staffed(),
    firms = b.businesses!
  delete b.serviceMarket
  firms['医療・介護'] = firms.医療
  delete firms.医療
  const old = firms['医療・介護']
  old.reserves = 17
  prepareServices(b)
  prepareServices(b)
  expect(firms.医療).toBe(old)
  expect(firms.医療.reserves).toBe(17)
  expect(firms['医療・介護']).toBeUndefined()
})

it('prioritizes essential care with limited cash without exceeding the service budget', () => {
  const b = staffed()
  b.serviceDemand = b.population * 0.006
  prepareServices(b)
  const market = b.serviceMarket!
  const total = services.reduce(
    (n, name) => n + market[name].orders * market[name].price,
    0,
  )
  expect(total / b.serviceDemand).toBeCloseTo(1, 10)
  expect(market.医療.orders / market.医療.need).toBeGreaterThan(
    market.情報通信.orders / market.情報通信.need,
  )
  expect(market.情報通信.orders).toBeGreaterThan(0)
})
it('prices visits from the pay they take, not from the price of goods', () => {
  const settle = (b: ReturnType<typeof staffed>) => {
    for (let i = 0; i < 60; i++) prepareServices(b)
    return b.serviceMarket!.介護.price
  }
  const plain = staffed(),
    cheap = structuredClone(plain),
    raise = structuredClone(plain)
  for (const b of [plain, cheap, raise])
    for (const x of Object.values(b.serviceMarket!)) x.served = x.orders
  cheap.plant!.price = cheap.plant!.price.map((p) => p * 0.5)
  raise.businesses!.介護.wage! *= 1.2
  const price = settle(plain)
  expect(settle(cheap) / price).toBeGreaterThan(0.95)
  expect(settle(raise) / price).toBeGreaterThan(1.1)
  expect(settle(raise) / price).toBeLessThan(1.3)
})
it('covers payroll and supplies at normal staffing', () => {
  const b = staffed()
  for (let i = 0; i < 60; i++) {
    // Full staffing means no outstanding queue or shortage surcharge.
    for (const m of Object.values(b.serviceMarket!)) m.served = m.orders
    prepareServices(b)
  }
  for (const name of services) {
    const x = b.businesses![name],
      m = b.serviceMarket![name]
    const { output } = serviceWork(b, name, b.labor!.reference, x.hours!)
    const margin = 1 - 0.12 - x.wage! / output
    expect(margin, name).toBeGreaterThan(0.02)
    expect(margin, name).toBeLessThan(0.16)
    expect(m.price).toBeGreaterThan(0)
  }
})
it('passes a wage rise on before it falls due, but lowers prices slowly', () => {
  const b = staffed()
  const x = b.businesses!.介護,
    m = b.serviceMarket!.介護
  // Isolate the wage shock from the opening shortage premium. Clear
  // each previous order book before quoting the next price.
  for (let i = 0; i < 60; i++) {
    m.served = m.orders
    prepareServices(b)
  }
  m.served = m.orders
  const before = m.price
  x.wage! *= 1.5
  prepareServices(b)
  const { output } = serviceWork(b, '介護', b.labor!.reference, x.hours!)
  expect(1 - 0.12 - x.wage! / output).toBeGreaterThan(-1e-9)
  const raised = m.price
  expect(raised).toBeGreaterThan(before * 1.2)
  x.wage! /= 1.5
  m.served = m.orders
  prepareServices(b)
  expect(m.price).toBeGreaterThan(before + 0.7 * (raised - before))
})
it('keeps finite prices where nobody is able to work', () => {
  const b = staffed()
  for (const name of services)
    Object.assign(b.businesses![name], { workers: 0, wage: 0, hours: 0 })
  reviewServices(b)
  for (const name of services) {
    const m = b.serviceMarket![name]
    expect(Number.isFinite(m.price) && m.price > 0, name).toBe(true)
    expect(m.capacity).toBe(0)
  }
})
it('charges staff time for specialist work even at a fixed unit price', () => {
  const b = staffed(),
    m = b.serviceMarket!.情報通信
  m.quality = 1
  const plain = serviceWork(b, '情報通信', 1, 40)
  m.quality = 8
  expect(serviceWork(b, '情報通信', 1, 40).output).toBeCloseTo(plain.output / 2)
})

it('matches domestic capacity and provider cash across all eight services in Wasm', async () => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { settleServices } = await import('./serviceReview')
  const { researchLandscape } = await import('./serviceMethods')
  const fields = researchLandscape(2026, services)
  const from = staffed(),
    to = structuredClone(from)
  to.id = 'extra'
  from.businesses!.情報通信.workers = from.population
  to.businesses!.情報通信.workers = 0
  to.businesses!.介護.arrears = 700
  const expected = structuredClone([from, to])
  networkServices(expected)
  for (const b of expected) reviewServices(b, true, fields)
  const e = testEngine()
  setEngine(e)
  try {
    networkServices([from, to])
    settleServices(e.world!, [from, to], fields)
  } finally {
    setEngine(undefined)
  }
  expect(e.world!.counts[168]).toBe(1)
  expect(e.world!.counts[169]).toBe(1)
  expect(from.serviceMarket!.情報通信.remoteOut).toBeGreaterThan(0)
  for (const [i, b] of [from, to].entries()) {
    const ref = expected[i]
    expect(b.serviceMarket).toEqual(ref.serviceMarket)
    expect(b.dividends).toBe(ref.dividends)
    expect(b.labor).toEqual(ref.labor)
    for (const name of services)
      expect(b.businesses![name]).toEqual(ref.businesses![name])
  }
})

it('shares equipment on excess local bookings in both hiring and actual supply', () => {
  const b = staffed()
  const name = '教育・職業訓練'
  const x = b.businesses![name]
  const m = b.serviceMarket![name]
  b.stock.energy = 100
  b.damage = 0
  b.maintenancePaid = 1
  b.equipment![name].tools = 2
  b.equipment![name].procedures = 1
  delete b.plots?.[name]
  Object.assign(x, { hours: 40, state: '稼働', strike: 0, trainedLimit: undefined })
  Object.assign(m, { price: 1, remoteIncome: 0, clients: undefined, served: 100, orders: 150 })
  const plan = () => serviceWork(b, name, b.labor!.reference, 40)
  const normal = plan()
  // 150 ordinary visits and 100 grouped visits need 200 visits of work.
  m.orders = 250
  const grouped = plan()
  expect(grouped.demand).toBe(250)
  expect(grouped.demand / grouped.output).toBeCloseTo(200 / normal.output)
  expect(grouped.wageBudget).toBe(normal.wageBudget)
  m.remoteIncome = 50
  expect(plan().demand / plan().output).toBeCloseTo(250 / normal.output)
  m.remoteIncome = 0
  b.maintenancePaid = 0
  expect(plan().output).toBe(normal.output)
  b.maintenancePaid = 1
  b.stock.energy = 0
  expect(plan().output).toBe(normal.output)
  b.stock.energy = 100
  const capacity = (workers: number) => {
    m.served = 100
    x.workers = workers
    networkServices([b])
    return m.capacity
  }
  expect(capacity(0)).toBe(0)
  expect(capacity(100 / normal.output)).toBeCloseTo(100)
  expect(capacity(200 / normal.output)).toBeCloseTo(250)
  expect(capacity(225 / normal.output)).toBeCloseTo(275)
})

it('keeps individual care appointments independent of queue size', () => {
  const b = staffed()
  for (const name of ['医療', '保育', '介護'] as const) {
    const m = b.serviceMarket![name]
    m.served = m.orders = 100
    const normal = serviceWork(b, name, 1, 40)
    m.orders = 400
    expect(serviceWork(b, name, 1, 40).output).toBe(normal.output)
  }
})
