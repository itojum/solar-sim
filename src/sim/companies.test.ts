import { divideCompany } from './companyDivision'
import { enter, managementFee } from './entry'
import { applicantMix, applicantShares } from './employerChoice'
import { trustBook, closeTrust, observeEmployer, workplaceSignal } from './companyTrust'
import { newHouseholds } from './households'
import { syncEmployers, watchEmployerHires } from './servicePlots'
import { supplementWages, shareProfit } from './companySharing'
import { valuesOf } from './companyValues'
import { reviewSuccession, succeed } from './succession'
import { creditMonth, openBank, drawCompany } from './credit'
import { START_DAY, relationKey } from './core'
import { consign, deliver, sellOutput, recordSales } from './sales'
import { priority, reviewContracts } from './companyContracts'
import { recordShipment } from './lines'
import {
  linkedIndustry,
  growCompanies,
  rateCompanies,
  subscribeCompany,
} from './companyGrowth'
import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { fundSettlers } from './siteFixture'
import { layOutWorld } from './shapes'
import { closePlots, splitLot } from './plots'
import { closeCompanies, spinOff } from './companies'
function fixture() {
  const w = coldWorld(0),
    b = w.bases.b0
  fundSettlers(w.factions[b.ownerId], b)
  b.factories = ['製鋼所']
  b.businesses = {
    製鋼所: {
      capacity: 100,
      state: '稼働',
      reason: '',
      rate: 1,
      reserves: 500,
      profit: 20,
      revenue: 70,
      losses: 0,
    },
  }
  b.plant!.made[15] = 7
  for (let n = 0; n < 12; n++) {
    w.day += 30
    closePlots(w)
  }
  return { w, b, x: b.businesses.製鋼所 }
}
it('protects advances and wages and reconciles the cooperative, parent and treasury through exit', () => {
  const { w, b, x } = fixture()
  x.customerFunds = 490
  expect(spinOff(w, b, '製鋼所')).toBeUndefined()
  x.customerFunds = 0
  const cash = () =>
    x.reserves +
    w.factions[b.ownerId].budget!.reserves +
    (w.companies?.co0.cash ?? 0)
  const before = cash()
  const f = spinOff(w, b, '製鋼所')!
  expect(f.cash).toBe(10)
  expect(cash()).toBeCloseTo(before)
  x.profit = -3
  for (let i = 1; i <= 12; i++) {
    w.day += 30
    closePlots(w)
    closeCompanies(w)
    if (i === 6) expect(b.plots!.製鋼所.active).toBe(0.7)
  }
  expect(f.closed).toBe(w.day)
  expect(cash()).toBeCloseTo(before)
  expect(b.plots!.製鋼所.active).toBe(1)
})
it('replays a company settlement once after save and restore', () => {
  const { w, b } = fixture()
  spinOff(w, b, '製鋼所')
  const copy = structuredClone(w)
  layOutWorld(copy)
  for (const v of [w, copy]) {
    v.day += 30
    closePlots(v)
    closeCompanies(v)
  }
  closeCompanies(copy)
  expect(copy.companies).toEqual(w.companies)
  expect(copy.bases.b0.plots).toEqual(b.plots)
})
it('returns excess cash to the founder without bypassing fiscal closing', () => {
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const treasury = w.factions[b.ownerId].budget!.reserves
  f.cash = 200
  const before = x.reserves + f.cash
  w.day += 30
  closePlots(w)
  closeCompanies(w)
  expect(f.cash).toBeCloseTo(80)
  expect(f.distributed).toBeGreaterThan(0)
  expect(x.reserves + f.cash).toBeCloseTo(before)
  expect(w.factions[b.ownerId].budget!.reserves).toBe(treasury)
})
it('defers ratings until three peers have a year, then explains relative profitability', () => {
  const { w, b } = fixture(),
    f = spinOff(w, b, '製鋼所')!
  const group = [f, structuredClone(f), structuredClone(f)]
  group.forEach(
    (x, i) =>
      (x.samples = Array.from({ length: 12 }, () => [i * 0.4, 1, 1, 1])),
  )
  rateCompanies(group.slice(1))
  expect(group[1].score).toBeUndefined()
  rateCompanies(group)
  expect(f.score).toBeLessThan(50)
  expect(group[2].reason).toBe('利益率が同業以上')
  group[1].samples!.pop()
  rateCompanies(group)
  expect(group[2].score).toBeUndefined()
})
it('keeps a minority investment separate from capacity and pays only from distributable income', () => {
  const { w, b } = fixture(),
    f = spinOff(w, b, '製鋼所')!
  const other = { ...structuredClone(f), id: 'co1', cash: 50, lastIncome: 3 }
  w.companies!.co1 = other
  f.cash = 20
  const lots = structuredClone(b.plots)
  expect(subscribeCompany(w, f, other, 4)).toBe(true)
  expect(subscribeCompany(w, f, other, 4)).toBe(false)
  growCompanies(w, [f, other])
  expect(f.cash).toBeCloseTo(16.3)
  expect(f.cash + other.cash).toBeCloseTo(70)
  expect(b.plots).toEqual(lots)
})

it('awards one shortage route, counts real shipments, and revokes missed contracts', () => {
  const { w, b } = fixture(),
    f = spinOff(w, b, '製鋼所')!,
    to = w.bases.b1
  to.ownerId = b.ownerId
  const q = to.plant!
  q.target[15] = 100
  q.stock[15] = 0
  q.used[15] = 20
  f.lastIncome = 2
  const ship = () =>
    recordShipment(w, b, to, 15, 10, 100, undefined, [
      { owner: f.id, units: 4, cost: 2 },
    ])
  ship()
  ship()
  reviewContracts(w)
  expect(w.priority).toBeUndefined()
  w.companyPriority = true
  reviewContracts(w)
  const c = w.priority![to.ownerId]
  expect(priority(w, w.lines![c.key])).toBe(true)
  expect(c.sent).toBe(0)
  ship()
  expect(c.sent).toBe(4)
  w.lines![c.key].misses = 2
  reviewContracts(w)
  expect(f.breaches).toBe(1)
  expect(f.trust?.missed).toBe(1)
  expect(w.priority![to.ownerId]).toBeUndefined()
  ship()
  w.companyPriority = false
  reviewContracts(w)
  expect(w.priority![to.ownerId]).toBeUndefined()
  w.companyPriority = true
  reviewContracts(w)
  for (let i = 0; i < 15; i++) ship()
  w.day += 360
  reviewContracts(w)
  expect(f.fulfilled).toBe(1)
  expect(f.trust?.fulfilled).toBe(1)
})
it('binds cargo at dispatch and charges rejection to its original owner after restore and shutdown', () => {
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const plant = b.plant!
  plant.stock[15] = plant.made[15] = 100
  plant.price[15] = 10
  plant.inputLots = [15, 7, 10]
  plant.price[7] = 5
  plant.used[15] = 0
  if (plant.spoiled) plant.spoiled[15] = 0
  if (plant.unpaid) plant.unpaid[15] = 0
  const sales = sellOutput(b, '製鋼所', [15])
  recordSales(x, sales)
  const p = b.plots!.製鋼所
  expect(p.accounts![f.id].stock).toBeCloseTo(30)
  expect(p.accounts![f.id].inputCost).toBeCloseTo(15)
  expect(b.enterpriseStock!.quantity[15]).toBeCloseTo(70)
  const manifest = consign(b, 15, 40)!
  expect(manifest[0].units).toBeCloseTo(12)
  const restored = structuredClone(w)
  layOutWorld(restored)
  const site = restored.bases[b.id],
    plots = site.plots!.製鋼所
  plots.lots[1].stopped = true
  plots.active = 0.7
  site.plant!.made[15] = 0
  site.plant!.stock[15] = 60
  deliver(site, 15, 40, 20, manifest)
  const next = sellOutput(site, '製鋼所', [15])
  recordSales(site.businesses!.製鋼所, next)
  restored.day += 30
  closePlots(restored)
  expect(plots.lots[1].sales).toBeCloseTo(60)
  expect(plots.lots[1].result).toBeCloseTo(60 - manifest[0].cost)
  expect(plots.accounts![f.id].stock).toBeCloseTo(18)
  expect(plots.accounts![f.id].afloat).toBe(0)
  expect(plots.accounts![f.id].delivered).toBeCloseTo(6)
  expect(plots.accounts![f.id].refused).toBeCloseTo(6)
  expect(next.receipts!.get(site)).toBeCloseTo(140)
  expect(next.revenue).toBeCloseTo(200)
  expect(next.inventory).toBeCloseTo(0.6 * sales.inventory)
})
it('services only the borrower and writes off its shortfall without taking other operators cash', () => {
  const { w, b } = fixture(),
    f = spinOff(w, b, '製鋼所')!
  const country = w.factions[f.country]
  country.bank = { ...openBank(), cash: 1000, equity: 1000 }
  f.lastIncome = 5
  const other = { ...structuredClone(f), id: 'co1' }
  w.companies!.co1 = other
  expect(drawCompany(w, f, 21)).toBe(false)
  expect(drawCompany(w, f, 12)).toBe(true)
  expect(drawCompany(w, f, 1)).toBe(false)
  expect(f.cash + country.bank.cash).toBe(1010)
  const restored = structuredClone(w)
  layOutWorld(restored)
  const borrower = restored.companies!.co0
  restored.day = START_DAY + 450
  creditMonth(restored)
  expect(borrower.debt).toBeCloseTo(11)
  expect(borrower.interest).toBeGreaterThan(0)
  borrower.cash = 0
  for (let i = 1; i <= 4; i++) {
    restored.day += 90
    creditMonth(restored)
    if (i === 1) expect(borrower.overdue).toBeCloseTo(1)
  }
  expect(borrower.defaulted).toBeCloseTo(11)
  expect(borrower.debt).toBe(0)
  expect(restored.companies!.co1.cash).toBe(other.cash)
  const bank = restored.factions[f.country].bank!
  expect(bank.book.some((l) => l.company === f.id)).toBe(false)
  expect(bank.loans).toBeCloseTo(bank.book.reduce((v, l) => v + l.balance, 0))
})

it('recognises direct suppliers and customers without unrelated diversifications', () => {
  expect(linkedIndustry(15, 33)).toBe(true)
  expect(linkedIndustry(33, 15)).toBe(true)
  expect(linkedIndustry(15, 30)).toBe(false)
  expect(linkedIndustry(15, 15)).toBe(false)
})
it('selects equal-return suppliers in live order and respects the first subscription', () => {
  const { w, b } = fixture()
  const a = spinOff(w, b, '製鋼所')!
  a.cash = 100
  a.samples = Array.from({ length: 11 }, () => [0.1, 1, 1, 1])
  const peer = { ...structuredClone(a), id: 'peer' }
  const site = b.plots!.製鋼所
  expect(splitLot(site, '', peer.id, 2)).toBe(true)
  for (const l of site.lots) {
    l.result = 1
    l.sales = 10
  }
  const supplier = (id: string, specialty: string) => ({
    ...structuredClone(a), id, specialty, samples: [], lastIncome: 4,
  })
  const carbon = supplier('carbon', '炭素鉱山')
  const metal = supplier('metal', b.facilities[1].type)
  const unrelated = supplier('other', '食品工場')
  unrelated.lastIncome = 100
  const live = [a, peer, unrelated, carbon, metal]
  w.companies = Object.fromEntries(live.map((f) => [f.id, f]))
  w.day += 360 // no current plots, only minority investments
  growCompanies(w, live)
  expect(carbon.stake?.holder).toBe(a.id)
  expect(metal.stake?.holder).toBe(peer.id)
  expect(unrelated.stake).toBeUndefined()
})

it('checks outstanding shares and picks the first funded domestic buyer without overlapping lots', () => {
  const { w, b } = fixture()
  const target = spinOff(w, b, '製鋼所')!
  const buyer = (id: string) => ({
    ...structuredClone(target), id, cash: 100,
    branches: [{ base: 'b1', name: '食品工場', losses: 0, cost: 8 }],
  })
  const conflict = buyer('conflict')
  expect(splitLot(b.plots!.製鋼所, '', conflict.id, 1)).toBe(true)
  const first = buyer('first')
  const live = [
    { ...buyer('empty'), cash: 0 },
    { ...buyer('foreign'), country: 'foreign' },
    conflict, first, buyer('second'), target,
  ]
  w.companies = Object.fromEntries(live.map((f) => [f.id, f]))
  target.branches[0].losses = 6
  const issuer = buyer('issuer')
  issuer.closed = w.day
  issuer.stake = { holder: target.id, paid: 2, dividends: 0 }
  w.companies.issuer = issuer
  reviewSuccession(w, live)
  expect(target.closed).toBeUndefined()
  delete issuer.stake
  reviewSuccession(w, live)
  expect(target.successor).toBe(first.id)
  expect(first.branches).toHaveLength(2)
})

it('requires a funded successor and leaves the old employer intact with debt', async () => {
  const { testEngine } = await import('../test/wasm')
  const api = testEngine().world!
  const { w, b, x } = fixture(),
    f = spinOff(w, b, '製鋼所')!
  const buyer = {
    ...structuredClone(f),
    id: 'co1',
    branches: [{ base: 'b1', name: '食品工場', losses: 0, cost: 8 }],
    cash: 100,
  }
  w.companies!.co1 = buyer
  const total = () => f.cash + buyer.cash + x.reserves
  const before = total()
  f.branches[0].losses = 6
  f.debt = 2
  const { acquireBusinesses } = await import('./reorganizationWasm')
  const copy = structuredClone(w)
  acquireBusinesses(api, copy, Object.values(copy.companies!))
  expect(copy.companies).toEqual(w.companies)
  copy.companies![f.id].debt = 0
  acquireBusinesses(api, copy, Object.values(copy.companies!))
  expect(succeed(w, f, buyer)).toBe(false)
  f.debt = 0
  expect(succeed(w, f, buyer)).toBe(true)
  expect(copy.companies).toEqual(w.companies)
  expect(copy.bases.b0.plots).toEqual(b.plots)
  expect(copy.bases.b0.businesses).toEqual(b.businesses)
  expect(total()).toBeCloseTo(before)
  expect(f.successor).toBe(buyer.id)
  expect(b.plots!.製鋼所.lots.some((l) => l.owner === buyer.id)).toBe(true)
  expect(succeed(w, f, buyer)).toBe(false)
})

it('uses local demand for only one headquarters per country in the same review', () => {
  const { w, b } = fixture()
  for (let i = 12; i < 36; i++) {
    w.day += 30
    closePlots(w)
  }
  const peer = structuredClone(b)
  peer.id = 'b1'
  w.bases.b1 = peer
  for (const f of Object.values(w.factions)) f.accounts!.gdp = 1e7
  w.factions[b.ownerId].accounts!.gdp = 1e5
  closeCompanies(w)
  expect(Object.values(w.companies ?? {}).map((c) => c.home)).toEqual([b.id])
})

it('caps the founder fee after a collapse in turnover and reconciles net income', () => {
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  f.capital = 1e7
  f.cash = 1e6
  f.interest = 1
  const before = x.reserves + f.cash
  w.day += 30
  closePlots(w)
  closeCompanies(w)
  const [sales, operating, net, , , tax, interest, fee] = f.reports!.flows[0]
  expect(sales).toBeGreaterThan(0)
  expect(fee).toBeCloseTo(sales * 0.01)
  expect(f.fees).toBeCloseTo(fee!)
  expect(x.reserves + f.cash).toBeCloseTo(before)
  expect(interest).toBe(1)
  expect(net).toBeCloseTo(operating - tax! - interest! - fee!)
  x.revenue = x.profit = 0
  w.day += 30
  closePlots(w)
  closeCompanies(w)
  expect(f.reports!.flows.at(-1)![7]).toBe(0)
})

it('offers the second shortage route to a rival and respects restored awards', () => {
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  f.lastIncome = 2
  const rival = { ...structuredClone(f), id: 'co1' }
  w.companies![rival.id] = rival
  expect(splitLot(b.plots!.製鋼所, '', rival.id, 2)).toBe(true)
  const first = w.bases.b1,
    second = w.bases.b2
  first.ownerId = b.ownerId
  second.ownerId = Object.keys(w.factions).find((id) => id !== b.ownerId)!
  w.relations[relationKey(b.ownerId, second.ownerId)] = 80
  for (const to of [first, second]) {
    to.plant!.target[15] = 100
    to.plant!.used[15] = 20
    to.plant!.stock[15] = 0
    for (let i = 0; i < 2; i++) recordShipment(w, b, to, 15, 10, 100)
  }
  w.companyPriority = true
  reviewContracts(w)
  expect(w.priority![first.ownerId].company).toBe(f.id)
  expect(w.priority![second.ownerId].company).toBe(rival.id)
  const copy = structuredClone(w)
  delete copy.priority![second.ownerId]
  reviewContracts(copy)
  expect(copy.priority![second.ownerId].company).toBe(rival.id)
})

it('spins off a second producer only from the remaining cooperative balance', () => {
  const { w, b, x } = fixture()
  const p = b.plots!.製鋼所
  const first = spinOff(w, b, '製鋼所', 2)!
  const coop = p.lots[0]
  expect(spinOff(w, b, '製鋼所', 2)).toBeUndefined()
  coop.employer = { ...x, staffOnDuty: 0, reserves: 0 }
  expect(spinOff(w, b, '製鋼所', 2)).toBeUndefined()
  coop.employer.reserves = 250
  const before = x.reserves + first.cash
  const second = spinOff(w, b, '製鋼所', 2)!
  expect(p.lots.map(l => l.units)).toEqual([6, 2, 2])
  expect(coop.employer.reserves).toBe(240)
  expect(x.reserves + first.cash + second.cash).toBeCloseTo(before)
  expect(spinOff(w, b, '製鋼所', 2)).toBeUndefined()
})

it('adds two stable values to legacy companies without replacing earned traits', () => {
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  f.values!.expansion = 23
  const legacy = JSON.parse(JSON.stringify(f))
  delete legacy.values.sharing
  delete legacy.values.publicGood
  expect(valuesOf(w.seed, legacy)).toEqual(f.values)
})

it('pays only emergency aid from realized, unencumbered earnings', () => {
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const lot = b.plots!.製鋼所.lots.find(l => l.owner === f.id)!
  const shop = lot.employer ?? b.businesses!.製鋼所
  shop.workers = 10
  b.households = newHouseholds()
  const groups = b.households.groups
  for (const g of groups) {
    g.population = 10
    g.savings = 0
  }
  f.cash = 100
  f.lastIncome = 20
  f.branches[0].remitted = 20
  f.reports = { day: w.day, interest: 0, workers: 10, specialtySales: 30, flows: [[30, 15, 11, 0]] }
  f.values!.sharing = f.values!.publicGood = 100
  b.damage = 0.3
  f.overdue = 1
  shareProfit(w, f, 1)
  expect(f.cash).toBe(100)
  f.overdue = 0
  shareProfit(w, f, 1)
  expect(f.relief).toBeCloseTo(0.5)
  expect(f.trust?.relief).toBeCloseTo(1 / 3)
  expect(groups.map(g => g.savings)).toEqual([0.125, 0.125, 0.125, 0.125])
  expect(f.cash + groups.reduce((n, g) => n + g.savings, 0)).toBeCloseTo(100)
  expect(f.lastIncome).toBeCloseTo(19.5)
})

it('adds only the company supplement to payroll and excludes the cooperative', () => {
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const p = b.plots!.製鋼所
  const [coop, lot] = p.lots
  f.values!.sharing = 100
  x.workers = 10
  x.payroll = 100
  b.labor = { payroll: 100 } as NonNullable<typeof b.labor>
  syncEmployers(p, x)
  lot.result = 100
  const households = b.households = newHouseholds()
  supplementWages(w, b)
  syncEmployers(p, x)
  expect(lot.premium).toBeCloseTo(2.4)
  expect(lot.employer!.payroll).toBeCloseTo(32.4)
  expect(coop.employer!.payroll).toBeCloseTo(70)
  expect(x.payroll).toBeCloseTo(102.4)
  expect(b.labor.payroll).toBeCloseTo(102.4)
  expect(b.labor.incomeTax).toBeGreaterThan(0)
  expect(households.groups.every(g => g.savings === 0)).toBe(true)
  x.payroll = b.labor.payroll = 100
  lot.result = -1
  supplementWages(w, b)
  expect(lot.premium).toBeUndefined()
  expect(lot.employer!.payroll).toBeCloseTo(30)
})

it('rewards observed actions only, decays toward neutral and preserves pending evidence', () => {
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const p = b.plots!.製鋼所
  f.values!.publicGood = 100
  closeTrust(f)
  expect(f.trust!.score).toBe(50)
  const lot = p.lots[1]
  const e = lot.employer ?? x
  e.payroll = e.disbursed = 10
  lot.made = lot.sales = 1
  lot.result = -1
  for (let i = 0; i < 12; i++) observeEmployer(f, lot, x, true)
  const saved = JSON.parse(JSON.stringify(f))
  closeTrust(f)
  closeTrust(saved)
  expect(saved.trust).toEqual(f.trust)
  expect(f.trust!.score).toBe(50.65)
  closeTrust(f)
  expect(f.trust!.score).toBe(50.62)
  e.arrears = 1
  observeEmployer(f, lot, x, false)
  closeTrust(f)
  expect(f.trust!.score).toBeLessThan(50)
  trustBook(f).score = 100
  expect(workplaceSignal(w.companies, p)).toBeCloseTo(0.3)
  lot.stopped = true
  expect(workplaceSignal(w.companies, p)).toBe(0)
})

it('applies applicant preferences only to additional staff and replays after saving', () => {
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const p = b.plots!.製鋼所
  const [coop, lot] = p.lots
  b.labor = { payroll: 1000, unemployment: 0.05 } as NonNullable<typeof b.labor>
  x.workers = 100
  x.payroll = 100
  syncEmployers(p, x)
  f.values!.sharing = f.values!.publicGood = f.values!.expansion = 100
  trustBook(f).score = 100
  lot.premium = 2.4
  lot.result = 0
  x.workers = x.payroll = 1000
  const saved = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  const hires: number[][] = []
  watchEmployerHires(w, (_, added) => hires.push(added))
  supplementWages(w, b)
  supplementWages(saved, saved.bases.b0)
  expect(hires).toHaveLength(1)
  expect(hires[0][0]+hires[0][1]).toBe(900)
  expect(hires[0][1]).toBeGreaterThan(270)
  expect(lot.employer!.workers).toBe(30 + hires[0][1])
  expect(coop.employer!.workers! + lot.employer!.workers!).toBe(1000)
  expect(lot.employer!.payroll! + coop.employer!.payroll!).toBeCloseTo(1000)
  expect(saved.bases.b0.plots.製鋼所.lots[1].employer.workers).toBe(lot.employer!.workers)
  expect(lot.premium).toBeUndefined()
  supplementWages(w, b)
  expect(hires).toHaveLength(1)
  lot.stopped = true
  x.workers = 1001
  supplementWages(w, b)
  expect(hires[1]).toEqual([1, 0])
})

it('changes relative applicant counts with local conditions and excludes arrears of three periods', () => {
  const { w, b, x } = fixture()
  spinOff(w, b, '製鋼所')
  const p = b.plots!.製鋼所
  x.workers = x.payroll = 100
  syncEmployers(p, x)
  b.labor = { unemployment: 0.05 } as NonNullable<typeof b.labor>
  b.welfare = 0.8
  const normal = applicantMix(w, b, x)
  expect(normal.slice(1)).toEqual([25, 15, 10, 15])
  b.labor.unemployment = 0.2
  b.labor.vacancyRate = 0.2
  b.welfare = 1
  x.hours = 44
  x.arrears = 1
  const changed = applicantMix(w, b, x)
  for (let i = 0; i < 5; i++) expect(changed[i]).toBeGreaterThan(normal[i])
  const l = p.lots[1]
  l.employer!.delinquent = 3
  expect(applicantShares(w, b, x, p.lots, 100)[1]).toBe(0)
})

it('tries the next qualified plot after collateral vetoes the best candidate', async () => {
  const { testEngine } = await import('../test/wasm')
  const api = testEngine().world!
  const { w, b, x } = fixture()
  for (let i = 12; i < 36; i++) {
    w.day += 30
    closePlots(w)
  }
  const p = b.plots!.製鋼所
  b.plots!.建材工場 = structuredClone(p)
  b.businesses!.建材工場 = structuredClone(x)
  p.pledged = 10
  b.plots!.建材工場.lots[0].result /= 2
  const money = x.reserves
  const { annualReview } = await import('./reorganizationWasm')
  w.factions[b.ownerId].accounts!.gdp = (1000 * 365.2425) / 30
  const copy = structuredClone(w)
  annualReview(api, copy, [], {})
  const f = enter(w, b, 1)!
  expect(copy.companies).toEqual(w.companies)
  expect(copy.bases.b0.plots).toEqual(b.plots)
  expect(f.specialty).toBe('建材工場')
  expect(x.reserves).toBe(money)
  expect(p.lots).toHaveLength(1)
  expect(w.nextCompany).toBe(1)
})

it('prices additional layers continuously and bounds the workforce charge', () => {
  expect(managementFee(1000, 1000, 100000)).toBe(1)
  expect(managementFee(1000, 1000, 200000)).toBe(1.5)
  expect(managementFee(1000, 1000, 1e9)).toBe(5)
  expect(managementFee(1000, -1, 1e9)).toBe(0)
})

it('keeps jobs, inventory and cash through a division and a save round trip', async () => {
  const { testEngine } = await import('../test/wasm')
  const api = testEngine().world!
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const site = structuredClone(b)
  site.id = 'b1'
  w.bases.b1 = site
  w.day += 1800
  const p = site.plots!.製鋼所
  p.streak = 24
  p.last = w.day
  const lot = p.lots[1]
  lot.sales = 5000
  lot.result = 10
  site.businesses!.製鋼所.workers = 2000000
  syncEmployers(p, site.businesses!.製鋼所)
  const staff = lot.employer!.workers
  const r = { ...f.branches[0], base: site.id, working: 12 }
  f.branches.push(r)
  f.invested += r.cost
  f.cash = 80
  f.reports = { day: w.day, interest: 0, specialtySales: 10000, workers: 1200000,
    flows: [[10000, 100, 80, 0, {}, 0, 0, managementFee(f.capital, 10000, 1200000)]] }
  const account = { stock: 2, value: 16, afloat: 1, transit: 0, arrived: 0,
    accepted: 0, cost: 0, sales: 0, margin: 0 }
  p.accounts = { [f.id]: account }
  const counts = { b1: 0 }, taken = new Set<string>()
  const divide = () => divideCompany(w, f, counts, taken)
  expect(divide()).toBeUndefined()
  account.afloat = 0
  taken.add(site.id)
  expect(divide()).toBeUndefined()
  taken.clear()
  const before = f.cash + f.invested
  const { divideBusinesses } = await import('./reorganizationWasm')
  const copy = structuredClone(w)
  const offices = { b1: 0 }
  divideBusinesses(api, copy, [copy.companies![f.id]], offices, new Set([site.id]))
  expect(copy.companies).toEqual(w.companies)
  divideBusinesses(api, copy, [copy.companies![f.id]], offices, new Set())
  const g = divide()!
  expect(offices).toEqual(counts)
  expect(copy.companies).toEqual(w.companies)
  expect(copy.bases.b1.plots).toEqual(site.plots)
  expect(g.parentCompany).toBe(f.id)
  expect(g.cash + g.invested + f.cash + f.invested).toBeCloseTo(before)
  expect(f.branches).toHaveLength(1)
  expect(g.branches[0]).toBe(r)
  expect(lot.owner).toBe(g.id)
  expect(lot.employer!.workers).toBe(staff)
  expect(p.accounts).toEqual({ [g.id]: account })
  expect(counts.b1).toBe(1)
  expect(taken.has(site.id)).toBe(true)
  const saved = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  expect(saved.companies[g.id].parentCompany).toBe(f.id)
  expect(saved.bases.b1.plots.製鋼所.lots[1].owner).toBe(g.id)
})

it('matches company books, branch loans and withdrawal through a Wasm closing', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  w.day += 90
  closePlots(w)
  x.payroll = x.disbursed = 2
  x.workers = 500_000
  f.branches[0].finance = {
    lender: b.ownerId, balance: 8, next: 1, held: 0.25, missed: 0,
  }
  b.plots!.建材工場 = structuredClone(b.plots!.製鋼所)
  b.businesses!.建材工場 = structuredClone(x)
  b.plots!.建材工場.lots.find(l => l.owner === f.id)!.result = -4
  f.branches.push({ base: b.id, name: '建材工場', cost: 10, losses: 11, working: 1 })
  const reference = structuredClone(w)
  closeCompanies(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  closeCompanies(w)
  expect(f.branches).toHaveLength(1)
  expect(w.companies).toEqual(reference.companies)
  expect(b.businesses).toEqual(reference.bases.b0.businesses)
  expect(b.plots).toEqual(reference.bases.b0.plots)
  expect(wasm.world!.counts[184]).toBe(2)
  expect(Array.from(wasm.world!.counts.slice(53, 56))).toEqual([0, 0, 0])
})

it('compares peers across Wasm batches with one common mean', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const group = Array.from({ length: 86 }, (_, i) => {
    const peer = structuredClone(f)
    peer.samples = Array.from({ length: 12 }, () => [i / 100, 0.5, 1, 1])
    return peer
  })
  const reference = structuredClone(group)
  rateCompanies(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  rateCompanies(group)
  expect(group).toEqual(reference)
  expect(wasm.world!.counts[57]).toBe(4)
})

it('batches independent firms but settles a shared shop before its next owner', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b, x } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  w.day += 90
  closePlots(w)
  b.damage = 0.3
  b.households = newHouseholds()
  b.households.groups.forEach((g, i) => { g.population = i })
  const p = b.plots!.製鋼所
  f.cash = 50
  const lot = p.lots.find(l => l.owner === f.id)!
  lot.result = 10
  lot.sales = 25
  const other = structuredClone(f)
  other.id = 'co1'
  other.specialty = other.branches[0].name = '建材工場'
  b.plots!.建材工場 = structuredClone(p)
  b.plots!.建材工場.lots.find(l => l.owner === f.id)!.owner = other.id
  b.businesses!.建材工場 = structuredClone(x)
  w.companies![other.id] = other
  const peer = structuredClone(f)
  peer.id = 'co2'
  w.companies![peer.id] = peer
  expect(splitLot(p, '', peer.id, 1)).toBe(true)
  const branch = p.lots.find(l => l.owner === peer.id)!
  branch.result = 6
  branch.sales = 12
  const reference = structuredClone(w)
  closeCompanies(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  closeCompanies(w)
  expect(wasm.world!.counts[184]).toBe(1)
  expect(Array.from(wasm.world!.counts.slice(53, 56))).toEqual([0, 0, 0])
  expect(f.relief).toBeGreaterThan(0)
  expect(w.companies).toEqual(reference.companies)
  expect(b.plots).toEqual(reference.bases.b0.plots)
  expect(b.businesses).toEqual(reference.bases.b0.businesses)
  expect(b.households).toEqual(reference.bases.b0.households)
})

it('preserves household posting order for separate Wasm relief transfers', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  b.damage = 0.3
  b.households = newHouseholds()
  b.households.groups.forEach((g, i) => { g.population = i })
  f.cash = 100
  f.lastIncome = 20
  f.branches[0].remitted = 20
  f.reports = { day: w.day, interest: 0, workers: 10, specialtySales: 30, flows: [[30, 15, 11, 0]] }
  const reference = structuredClone(w)
  shareProfit(reference, reference.companies![f.id], 1)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  shareProfit(w, f, 1)
  expect(wasm.world!.counts[59]).toBe(1)
  expect(f.relief).toBeGreaterThan(0)
  expect(f).toEqual(reference.companies![f.id])
  expect(b.households).toEqual(reference.bases.b0.households)
})

it('batches priority awards, expiry and missed shipments in buyer order with Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  f.lastIncome = 2
  const rival = { ...structuredClone(f), id: 'co1' }
  w.companies![rival.id] = rival
  splitLot(b.plots!.製鋼所, '', rival.id, 2)
  const first = w.bases.b1, second = w.bases.b2
  first.ownerId = b.ownerId
  second.ownerId = Object.keys(w.factions).find(id => id !== b.ownerId)!
  w.relations[relationKey(b.ownerId, second.ownerId)] = 80
  for (const to of [first, second]) {
    to.plant!.target[15] = 100
    to.plant!.used[15] = 20
    to.plant!.stock[15] = 0
    for (let i = 0; i < 2; i++) recordShipment(w, b, to, 15, 10, 100)
  }
  w.companyPriority = true
  function run(world: typeof w) {
    reviewContracts(world)
    const a = world.priority![first.ownerId]
    a.sent = a.minimum
    world.lines![world.priority![second.ownerId].key].misses = 2
    world.day += 360
    reviewContracts(world)
    return { companies: world.companies, priority: world.priority }
  }
  const expected = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(expected)
  expect(e.world!.counts[190]).toBe(2)
  expect(f.fulfilled).toBe(1)
  expect(rival.breaches).toBe(1)
})

it('continues a captured report through missing titles, orbital resale and an unsold estate', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { orbitFixture } = await import('./orbitalFixture')
  const { w, b } = fixture()
  const seller = spinOff(w, b, '製鋼所')!
  w.day += 90
  closePlots(w)
  const buyer = structuredClone(seller)
  buyer.id = 'co1'
  buyer.cash = 100
  w.companies![buyer.id] = buyer
  b.plots!.製鋼所.lots.find((l) => l.owner === seller.id)!.owner = buyer.id
  seller.branches[0].working = 3
  seller.reports = {
    day: w.day, workers: 25, interest: 0, specialtySales: 12,
    flows: [[12, 8, 8, 0]],
  }
  const { d } = orbitFixture(0)
  d.builderId = b.id
  d.ownerId = d.governorId = b.ownerId
  d.rights = {
    policy: 'open', escrow: {},
    shares: { ['company/' + seller.id]: 10, ['company/' + buyer.id]: 90 },
  }
  const retired = structuredClone(d)
  retired.builderId = 'b1'
  retired.retired = true
  w.orbitalDepots = { b0: d, b1: retired }
  const ref = structuredClone(w)
  closeCompanies(ref)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  closeCompanies(w)
  expect(seller.reports.flows).toHaveLength(1)
  expect(seller.closed).toBe(w.day)
  expect(buyer.orbitPaid).toBe(10)
  expect(retired.rights!.shares['estate/' + seller.id]).toBe(10)
  expect(w.companies).toEqual(ref.companies)
  expect(w.orbitalDepots).toEqual(ref.orbitalDepots)
  expect(b.businesses).toEqual(ref.bases.b0.businesses)
  expect(wasm.world!.counts[185]).toBe(1)
})

it('matches relief, shortage credit and frozen accounts across the eligibility thresholds', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  w.day += 30
  closePlots(w)
  f.cash = 50
  b.households = newHouseholds()
  b.households.groups[0].population = 100
  b.reserves.food = 100
  b.damage = 0
  const p = b.plots!.製鋼所
  p.item = 0
  b.plant!.target[0] = 100
  const lot = p.lots.find(l => l.owner === f.id)!
  lot.made = 1
  lot.sales = 25
  const wasm = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const stock of [24, 25]) {
    for (const result of [-1, 10]) {
      lot.result = result
      b.stock.food = b.plant!.stock[0] = stock
      const ref = structuredClone(w)
      const copy = structuredClone(w)
      setEngine(undefined)
      closeCompanies(ref)
      setEngine(wasm)
      closeCompanies(copy)
      const firm = copy.companies![f.id]
      expect(firm).toEqual(ref.companies![f.id])
      expect(copy.bases.b0.households).toEqual(ref.bases.b0.households)
      expect(!!firm.relief).toBe(stock === 24 && result > 0)
      expect(!!firm.trust?.supplied).toBe(stock === 24 && result < 0)
    }
  }
  b.blockade = b.ownerId
  const ref = structuredClone(w)
  setEngine(undefined)
  closeCompanies(ref)
  setEngine(wasm)
  closeCompanies(w)
  expect(w.companies).toEqual(ref.companies)
  expect(f.lastIncome).toBe(0)
  expect(f.branches[0].losses).toBe(1)
})

it('keeps a viable company in a group and funds its later buyback from free cash', async () => {
  const { groupRoot, reviewGroups } = await import('./companyGroups')
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const buyer = { ...structuredClone(f), id: 'co1', cash: 100,
    branches: [{ base: 'b1', name: '食品工場', losses: 0, cost: 8 }] }
  w.companies!.co1 = buyer
  // The group stake earns 3 per period. A full acquisition would
  // leave less than a further quarter of starting capital in reserve.
  f.branches[0].cost = 20
  buyer.cash = 10 + buyer.capital * 0.3
  const live = [f, buyer]
  const total = () => f.cash + buyer.cash
  const before = total(), book = buyer.invested
  f.branches[0].losses = 6
  f.reports = { day: w.day, workers: 10, specialtySales: 100, interest: 0,
    flows: Array.from({length: 12}, () => [100, 40, 30, 0]) }
  const { testEngine } = await import('../test/wasm')
  const { acquireBusinesses } = await import('./reorganizationWasm')
  const funded = structuredClone(w)
  funded.companies!.co1.cash = 100
  reviewSuccession(funded, Object.values(funded.companies!))
  expect(funded.companies![f.id].successor).toBe(buyer.id)
  const lowYield = structuredClone(w)
  for (const row of lowYield.companies![f.id].reports!.flows) row[2] = 1
  reviewSuccession(lowYield, Object.values(lowYield.companies!))
  expect(lowYield.companies![f.id].successor).toBe(buyer.id)
  const wasm = structuredClone(w)
  const { setEngine } = await import('../wasm/engine')
  const engine = testEngine()
  setEngine(engine)
  try {
    acquireBusinesses(engine.world!, wasm, Object.values(wasm.companies!))
  } finally {
    setEngine(undefined)
  }
  reviewSuccession(w, live)
  expect(wasm.companies).toEqual(w.companies)
  expect(f.closed).toBeUndefined()
  expect(f.branches).toHaveLength(1)
  expect(f.stake?.holder).toBe(buyer.id)
  expect(total()).toBeCloseTo(before)
  expect(groupRoot(w, f)).toBe(buyer)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  expect(groupRoot(copy, copy.companies[f.id])).toBe(copy.companies.co1)
  w.day += 4 * 360
  f.branches[0].losses = 0
  f.cash = 100
  reviewGroups(w, live, true)
  expect(f.stake).toBeDefined()
  w.day += 360
  f.cash = 0
  reviewGroups(w, live, true)
  expect(f.stake).toBeDefined()
  f.cash = 100
  const cash = total()
  reviewGroups(w, live, true)
  expect(total()).toBeCloseTo(cash)
  expect(buyer.invested).toBeCloseTo(book)
  expect(f.stake).toBeUndefined()
  expect(groupRoot(w, f)).toBe(f)
  expect(f.group).toBeNull()
})

it('keeps historical ancestry after leaving a legacy spin-off group', async () => {
  const { groupRoot, reviewGroups } = await import('./companyGroups')
  const { w, b } = fixture()
  const f = spinOff(w, b, '製鋼所')!
  const child = { ...structuredClone(f), id: 'child', parentCompany: f.id, cash: 100 }
  w.companies!.child = child
  child.reports = { day: w.day, workers: 10, specialtySales: 100, interest: 0,
    flows: Array.from({length: 12}, () => [100, 20, 10, 0]) }
  expect(groupRoot(w, child)).toBe(f)
  w.day += 5 * 360
  reviewGroups(w, [f, child], true)
  expect(child.parentCompany).toBe(f.id)
  expect(groupRoot(w, child)).toBe(child)
  const saved = JSON.parse(JSON.stringify(w))
  expect(groupRoot(saved, saved.companies.child)).toBe(saved.companies.child)
})
