import { FirmDecisions } from './firmDecisions'
import { it, expect } from 'vitest'
import { openDistrict } from './regionalProduction'
import { prepareRegionalFirms } from './regionalFirms'
import { coldWorld } from './index'
import { found } from './economy'
import { allocateSubsidies } from './subsidies'
import { settleBasics } from './basicFacilities'
import { utilityBid } from './utilityService'
import { layOutWorld, layOutBusiness } from './shapes'

function fixture() {
  const w = coldWorld(168),
    f = w.factions.f0
  f.budget = {
    ...f.budget,
    reserves: 1e6,
    trend: 1e8,
    revenue: 1e7,
    stress: 0,
    debt: 0,
  } as NonNullable<typeof f.budget>
  const b = found(w, f, 'colony', 'moon', '新都', 100000)
  const p = b.plant!
  const x = layOutBusiness({
    workers: 10,
    wage: 0.5,
    profit: -10,
    payroll: 6,
    revenue: 5,
    rate: 0.2,
    state: '減産',
    reason: '赤字',
    losses: 8,
    reserves: 0,
  })
  b.businesses = { [b.facilities[0].type]: x }
  b.stock.water = 0
  p.price[0] = 10
  p.made[0] = 2
  p.used[0] = 100
  return { w, b, p, f, x }
}

it('funds one actual obligation without creating sales or inventory, then reopens bidding', () => {
  const { w, b, p, f, x } = fixture()
  const before = p.stock[0]
  allocateSubsidies(w, [b])
  expect(x.utility).toMatchObject({
    kind: '最低購入保証',
    paid: 10,
    until: w.day + 180,
  })
  expect(b.subsidy).toBe(10)
  expect(f.subsidyBudget!.paid).toBeCloseTo(10)
  settleBasics(b, f, false)
  expect(x.revenue).toBe(5)
  expect(x.reason).toContain('最低購入保証')
  expect(p.stock[0]).toBe(before)
  const saved = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  expect(saved.bases[b.id].businesses[b.facilities[0].type].utility).toEqual(
    x.utility,
  )
  x.losses = 6
  w.day += 180
  expect(utilityBid({ world: w }, b, f, x, 0)).toBeUndefined()
  w.day += 360
  expect(utilityBid({ world: w }, b, f, x, 0)).toBeTruthy()
})
it('compares imminent imports, standby and emergency operation', () => {
  const { w, b, p, f, x } = fixture()
  p.made[0] = 0.2
  allocateSubsidies(w, [b])
  expect(x.utility?.kind).toBe('臨時公営')
  settleBasics(b, f, false)
  expect(x.rate).toBe(1)
  const need = x.utility!.requirement
  b.stock.water = 0.6 * need
  b.reserves.water = 10 * need
  const row = { day: w.day + 14, quantity: need }
  const book = { world: w, inbound: new Map([[b.id, [row]]]) }
  expect(utilityBid(book, b, f, x, 0)).toBeUndefined()
  row.day += 10
  expect(utilityBid(book, b, f, x, 0)?.contract).toMatchObject({
    kind: '待機',
    request: 3,
  })
})
it('refuses to underwrite a plant without resources, employees, cash or equipment', () => {
  const { w, b, p, f, x } = fixture()
  const bid = () => utilityBid({ world: w }, b, f, x, 0)
  expect(bid()).toBeTruthy()
  p.made[0] = 0
  expect(bid()).toBeUndefined()
  p.made[0] = 2
  x.workers = 0
  expect(bid()).toBeUndefined()
  x.workers = 1
  f.budget!.stress = 1
  expect(bid()).toBeUndefined()
  f.budget!.stress = 0
  b.facilities[0].level = 0
  expect(bid()).toBeUndefined()
})

it('does not commission unfunded shifts, duplicate the grant or extend the initial deadline', () => {
  const { w, b, f, x } = fixture()
  const first = w.day
  f.budget!.revenue = 1
  allocateSubsidies(w, [b])
  expect(x.utility!.paid).toBeGreaterThan(0)
  expect(x.utility!.paid).toBeLessThan(x.utility!.request)
  expect(x.utility!.paid).toBe(b.subsidy)
  settleBasics(b, f, false)
  expect(x.reason).not.toContain('期限付き')
  w.day += 30
  f.budget!.revenue = 1e7
  x.state = '減産'
  x.workers = 10
  x.profit = -10
  x.arrears = 0
  allocateSubsidies(w, [b])
  expect(x.utility!.until).toBe(first + 180)
  expect(x.utility!.day).toBe(w.day)
  expect(x.utility!.paid).toBe(10)
  w.day += 30
  x.profit = 1
  allocateSubsidies(w, [b])
  expect(x.subsidy).toBe(0)
  expect(x.grant).toBeUndefined()
})

it('procures the minimum city shifts before a third loss cuts output', () => {
  const { w, b, x, f, p } = fixture()
  b.kind = 'city'
  x.losses = 2
  const need = utilityBid({ world: w }, b, f, x, 0)!.contract.requirement
  b.stock.water = 3 * need
  b.reserves.water = 6 * need
  p.made[0] = 0.2 * need
  allocateSubsidies(w, [b])
  expect(x.utility?.minimumRate).toBeCloseTo(4 / 6)
  settleBasics(b, f, false)
  expect(x.rate).toBeCloseTo(4 / 6)
  expect(b.stock.water).toBe(3 * need)
})

it('keeps a standby crew when a colony is consuming its landing stock', () => {
  const { w, b, x, f } = fixture()
  const bid = () => utilityBid({ world: w }, b, f, x, 0)
  const need = bid()!.contract.requirement
  b.stock.water = 22 * need
  b.reserves.water = 30 * need
  b.balance.water = 1
  expect(bid()).toBeUndefined()
  b.balance.water = -1
  expect(bid()?.contract.kind).toBe('待機')
  b.stock.water = b.reserves.water
  expect(bid()).toBeUndefined()
  b.stock.water = 0
  w.utilityControl = true
  expect(bid()).toBeUndefined()
})

it('limits combined public service commitments to the national cash share', () => {
  const { w, b, x, f, p } = fixture()
  f.budget!.reserves = 1000
  const power = layOutBusiness({ ...x })
  b.businesses![b.facilities[2].type] = power
  b.stock.energy = 0
  p.made[2] = 100
  p.price[2] = 10
  allocateSubsidies(w, [b])
  expect(x.utility?.paid).toBe(5)
  expect(power.utility?.paid).toBe(5)
  expect(b.subsidy).toBe(10)
  settleBasics(b, f, false)
  expect(x.reason).not.toContain('期限付き')
})

it('pays a regional operator once and retains its term in the branch books', () => {
  const { w, b, f, x } = fixture()
  const a = found(w, f, 'colony', 'moon', '隣町', 100000)
  const name = b.facilities[0].type
  const y = layOutBusiness({ ...x })
  a.businesses = { [name]: y }
  a.stock.water = 0
  const { market } = openDistrict([b, a])
  prepareRegionalFirms(market, [b, a])
  market.plant!.made[0] = 10
  market.plant!.price[0] = 10
  allocateSubsidies(w, [market])
  expect(x.utility!.paid + y.utility!.paid).toBeCloseTo(20)
  expect(f.subsidyBudget!.paid).toBeCloseTo(20)
  w.day += 180
  prepareRegionalFirms(market, [b, a])
  expect(
    utilityBid({ world: w }, market, f, market.businesses![name], 0),
  ).toBeUndefined()
})

it.each([0, 7])(
  'distinguishes standby from an unpaid payroll with reserves %s',
  (reserves) => {
    const { w, b, f, x } = fixture()
    // Standby pays 3 against a loss of 10. The operator must fund the rest.
    x.reserves = reserves
    x.rate = 0.7
    const need = utilityBid({ world: w }, b, f, x, 0)!.contract.requirement
    b.stock.water = 22 * need
    b.reserves.water = 30 * need
    b.balance.water = -1
    allocateSubsidies(w, [b])
    expect(x.grant?.reason).toBe('待機')
    settleBasics(b, f, false)
    expect(x.grant?.paid).toBe(3)
    expect(x.arrears ?? 0).toBe(reserves ? 0 : 6)
    expect(x.rate).toBeCloseTo(reserves ? 0.7 : 0.55)
  },
)

it('bridges one remote supply journey without postponing expiry or double-paying', () => {
  const { w, b, f, x, p } = fixture()
  const start = w.day
  b.distance = 721
  const need = utilityBid({ world: w }, b, f, x, 0)!.contract.requirement
  b.stock.water = 22 * need
  b.reserves.water = 30 * need
  b.balance.water = -1
  p.made[0] = need * 0.25
  allocateSubsidies(w, [b])
  expect(x.utility).toMatchObject({
    kind: '最低購入保証',
    until: start + 750,
  })
  expect(x.utility?.minimumRate).toBeCloseTo(0.8)
  settleBasics(b, f, false)
  expect(x.rate).toBeCloseTo(0.8)
  w.day += 210
  x.profit = -2
  x.reserves = 10
  allocateSubsidies(w, [b])
  expect(x.utility).toMatchObject({ until: start + 750, paid: 2, day: w.day })
  expect(b.subsidy).toBe(2)
  w.day = start + 750
  x.losses = 3
  x.reserves = 0
  expect(utilityBid({ world: w }, b, f, x, 0)).toBeUndefined()
  w.day += 360
  b.distance = 4000
  expect(utilityBid({ world: w }, b, f, x, 0)?.contract.until).toBe(w.day + 960)
})

it('prices regional standby pay and minimum production from the decision row', () => {
  const { w, b, p, f, x } = fixture()
  const name = b.facilities[0].type
  const decisions = new FirmDecisions([name], b.businesses!)
  const account = decisions.account(0)
  account.state = x.state
  const a = decisions.columns
  a.profit[0] = -10
  a.losses[0] = 8
  a.workers[0] = 10
  a.payroll[0] = 6
  a.rate[0] = 0.35
  b.labor = undefined
  const contract = utilityBid({ world: w }, b, f, account, 0)!.contract
  expect(contract.minimumRate).toBeGreaterThan(0)
  const need = contract.requirement
  b.stock.water = 0.6 * need
  b.reserves.water = 10 * need
  p.made[0] = 0.2
  const supply = { day: w.day + 24, quantity: need }
  const book = { world: w, inbound: new Map([[b.id, [supply]]]) }
  expect(utilityBid(book, b, f, account, 0)?.contract).toMatchObject({
    kind: '待機',
    request: 3,
    minimumRate: 0.35,
  })
})
