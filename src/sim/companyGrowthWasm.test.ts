import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { coldWorld } from './index'
import { spinOff, withdraw, buyPlots } from './companies'
import { growCompanies, subscribeCompany } from './companyGrowth'
import { splitLot, closePlots } from './plots'
import { START_DAY } from './core'
import { openBank } from './credit'
import { material } from './materialId'
import { fundSettlers } from './siteFixture'

function opening() {
  const w = coldWorld(0),
    b = w.bases.b0,
    owner = w.factions[b.ownerId]
  fundSettlers(owner, b)
  owner.bank = { ...openBank(), cash: 1000, equity: 1000 }
  b.industry = 1000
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
  const p = b.plant!
  p.made[15] = 100
  p.target[15] = 200
  p.price[15] = 10
  p.stock[15] = 0
  p.productionCost = Array(40).fill(1)
  p.price[material] = 1
  p.stock[material] = 50
  for (let j = 0; j < 12; j++) {
    w.day += 30
    closePlots(w)
  }
  return w
}

it('matches Wasm founding, repeat purchases, minority investment and cooperative balances', ({
  onTestFinished,
}) => {
  const w = opening()
  function execute(w: ReturnType<typeof opening>) {
    const b = w.bases.b0,
      x = b.businesses!.製鋼所
    x.customerFunds = 490
    expect(spinOff(w, b, '製鋼所')).toBeUndefined()
    x.customerFunds = 0
    const f = spinOff(w, b, '製鋼所')!
    f.cash = 100
    expect(buyPlots(w, f, b, '製鋼所', 1)).toBe(true)
    expect(buyPlots(w, f, b, '製鋼所', 6)).toBe(false)
    const other = { ...structuredClone(f), id: 'peer' }
    w.companies!.peer = other
    expect(subscribeCompany(w, f, other, 6)).toBe(true)
    expect(subscribeCompany(w, other, f, 6)).toBe(false)
    return {
      companies: w.companies,
      plot: b.plots!.製鋼所,
      x,
      events: w.chronicle,
    }
  }
  const expected = execute(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(execute(w)).toEqual(expected)
  expect(e.world!.counts[178]).toBe(4)
  expect(e.world!.counts[180]).toBe(1)
})

for (const stock of [18, 50])
  it(`matches Wasm annual management, expansion, debt and withdrawal with ${stock} units in stock`, ({
    onTestFinished,
  }) => {
    const w = opening(),
      b = w.bases.b0
    const f = spinOff(w, b, '製鋼所')!
    splitLot(b.plots!.製鋼所, '', 'peer', 2)
    w.day = START_DAY + 720
    closePlots(w)
    b.plant!.stock[material] = stock
    f.cash = 30
    f.samples = Array.from({ length: 11 }, () => [0.2, 1, 1, 1])
    f.branches[0].remitted = 3
    f.management = { generation: 1, since: w.day - 360, losses: 0, sales: 480 }
    f.reports = {
      day: w.day,
      interest: 0,
      workers: 0,
      specialtySales: 0,
      flows: Array.from({ length: 12 }, () => [50, 20, 10, 0]),
    }
    function advance(world: typeof w) {
      const firm = world.companies![f.id],
        site = world.bases.b0,
        p = site.plots!.製鋼所
      growCompanies(world, [firm])
      const snapshot = structuredClone({
        firm,
        site,
        bank: world.factions[site.ownerId].bank,
      })
      expect(!!firm.branches[0].finance).toBe(stock === 50)
      withdraw(world, firm, 0, site, p, p.lots[1], 4)
      return {
        snapshot,
        firm,
        site,
        bank: world.factions[site.ownerId].bank,
        events: world.chronicle,
      }
    }
    const expected = advance(structuredClone(w))
    const e = testEngine()
    setEngine(e)
    onTestFinished(() => setEngine(undefined))
    expect(advance(w)).toEqual(expected)
    expect(e.world!.counts[177]).toBe(1)
    expect(e.world!.counts[179]).toBe(1)
  })
