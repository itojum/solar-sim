import { expect, it } from 'vitest'
import { close } from './business'
import { investor } from './investment'
import { recruiters } from './fareShares'
import { START_DAY } from './core'
import { forwardDividends, outsideCapital, payFunds, payOwners, withDividendClearing } from './equity'
import { closeIncomeAccounts } from './incomeAssets'
import { localCapital } from './recoveryCapital'
import { withWorkplaces, workplaces, currentWorkplaces, invalidateWorkplaces } from './workplaces'
import { prepareRegionalFirms } from './regionalFirms'
import type { Base, Business, World } from './types'

function firm(reserves: number): Business {
  return {
    state: '稼働',
    rate: 1,
    capacity: 20,
    profit: 1,
    reserves,
    losses: 0,
    reason: '',
  }
}
function site(id: string, businesses: Record<string, Business>) {
  const group = {
    population: 1,
    savings: 200,
    spent: 20,
    reserveTarget: 100,
    wages: 0,
    support: 0,
    benefits: 0,
    dividends: 0,
  }
  return {
    id,
    ownerId: 'f0',
    bodyId: 'earth',
    population: 1,
    businesses,
    households: { groups: [group] },
  } as Base
}
function setup() {
  const x = firm(0)
  const a = site('a', {
    農場: x,
    製材: firm(11),
    機械: firm(11),
    商社: firm(100),
    食品: { ...firm(100), arrears: 20 },
  })
  const b = site('b', { 農場: firm(80), 製材: firm(29) })
  const c = site('c', { 製材: firm(500) })
  c.ownerId = 'f1'
  const w = {
    bases: { a, b, c },
    day: START_DAY + 30,
    chronicle: [],
    factions: {},
  } as unknown as World
  return { w, a, b, c, x }
}
it('quotes local surplus first and commits only once, without spending protected cash', () => {
  const { w, a, b, c, x } = setup()
  const before = JSON.stringify(w)
  expect(localCapital(w, a, '農場', 1000).paid).toBeCloseTo(12)
  const quote = localCapital(w, a, '農場', 3)
  expect(JSON.stringify(w)).toBe(before)
  expect(quote.paid).toBe(3)
  quote.commit(x)
  quote.commit(x)
  expect(x.recoveryShares).toHaveLength(3)
  expect(a.households!.groups[0].savings).toBe(199)
  expect(a.businesses!.製材.reserves).toBe(10)
  expect(a.businesses!.機械.reserves).toBe(10)
  expect(outsideCapital(x)).toBe(3)
  expect(b.businesses!.製材.reserves).toBe(29)
  expect(c.businesses!.製材.reserves).toBe(500)
})
it('pays co-investors at their actual sites after restore and writes off principal at closure', () => {
  const { w, a, x } = setup()
  const q = localCapital(w, a, '農場', 12)
  q.commit(x)
  x.reserves += q.paid
  x.outside = { f0: 5 }
  expect(outsideCapital(x)).toBe(17)
  const saved = JSON.parse(JSON.stringify(w)) as World
  const { a: issuer, b: remote } = saved.bases
  const shop = issuer.businesses!.農場
  const g = remote.households!.groups[0]
  expect(g.savings).toBe(198)
  closeIncomeAccounts(saved)
  expect(g.incomeRecord!.stakes).toBe(2)
  expect(g.incomeRecord!.disposable).toBe(0)
  payOwners(issuer, shop, 30)
  expect(issuer.fundDividends!.f0).toBeCloseTo(5)
  expect(issuer.dividends).toBeCloseTo(13)
  payFunds(saved, issuer)
  payFunds(saved, issuer)
  expect(remote.businesses!.製材.reserves).toBeCloseTo(29)
  expect(issuer.businesses!.製材.reserves).toBeCloseTo(11)
  expect(g.savings).toBeCloseTo(200)
  closeIncomeAccounts(saved)
  expect(g.incomeRecord!.disposable).toBeCloseTo(2)
  close(saved, issuer, '農場', shop)
  closeIncomeAccounts(saved)
  expect(shop.recoveryShares).toBeUndefined()
  expect(g.incomeRecord!.stakes).toBe(0)
  expect(g.savings).toBeCloseTo(200)
})
it('pools dividends without relocating the issuer register to a sibling branch', () => {
  const { w, a, b, x } = setup()
  localCapital(w, a, '農場', 9).commit(x)
  const market = site('market', {})
  prepareRegionalFirms(market, [a, b])
  expect(outsideCapital(market.businesses!.農場)).toBeCloseTo(9)
  expect(b.businesses!.農場.recoveryShares).toBeUndefined()
  close(w, a, '農場', x)
  prepareRegionalFirms(market, [a, b])
  expect(outsideCapital(market.businesses!.農場)).toBe(0)
})


it('preserves queued city and regional payments through payout, reuse and reload', () => {
  const { w, a, b, x } = setup()
  const market = site('market', {})
  x.capacity = 0
  x.recoveryShares = [{ site: b.id, owner: 0, amount: 2 }]
  const queue = () => {
    payOwners(a, x, 3)
    payOwners(market, x, 5)
    forwardDividends(market, a)
    payOwners(a, x, 7)
    expect(a.recoveryDividends?.map(r => r.amount)).toEqual([3, 5, 7])
    expect(market.recoveryDividends).toBeUndefined()
  }
  queue()
  payFunds(w, a)
  expect(b.households!.groups[0].savings).toBe(215)
  x.recoveryShares = [{ site: b.id, owner: '製材', amount: 1 }]
  queue()
  const loaded = JSON.parse(JSON.stringify(w)) as World
  payFunds(w, a)
  payFunds(loaded, loaded.bases.a)
  expect(b.businesses!.製材.reserves).toBe(44)
  expect(loaded.bases.b.businesses!.製材.reserves).toBe(44)
  expect(b.households!.groups[0].savings).toBe(215)
  expect(x.recoveryShares[0].amount).toBe(1)
})

it('settles batched dividends in the same order as individual receipts', () => {
  function settle(batch: boolean) {
    const { w, a, b, x } = setup()
    const market = site('market', {})
    x.outside = { f0: 0.7 }
    x.recoveryShares = [
      { site: b.id, owner: 0, amount: 0.3 },
      { site: b.id, owner: '製材', amount: 1.1 },
      { site: a.id, owner: '機械', amount: 2.2 },
    ]
    // An earlier payment survives a save and precedes this closing.
    payOwners(a, x, 2)
    const closeBooks = () => {
      payOwners(a, x, 3)
      payOwners(market, x, 5)
      forwardDividends(market, a)
      payFunds(w, market)
      payOwners(a, x, 7)
      if (batch) expect(a.recoveryDividends).toHaveLength(3)
      // The register at declaration and the recipients at payout matter.
      x.recoveryShares = undefined
      b.businesses!.製材.state = '閉鎖'
      payFunds(w, a)
      payFunds(w, a)
    }
    if (batch) withDividendClearing(closeBooks)
    else closeBooks()
    return { w, market }
  }
  expect(settle(true)).toEqual(settle(false))
})

it('restores individual receipts in order when a closing is interrupted', () => {
  const { w, a, b, x } = setup()
  const market = site('market', {})
  x.capacity = 0
  x.recoveryShares = [{ site: b.id, owner: 0, amount: 1 }]
  payOwners(market, x, 5)
  expect(() => withDividendClearing(() => {
    payOwners(a, x, 3)
    payOwners(market, x, 7)
    forwardDividends(market, a)
    throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(a.recoveryDividends?.map(d => d.amount)).toEqual([3, 5, 7])
  const loaded = JSON.parse(JSON.stringify(w)) as World
  payFunds(loaded, loaded.bases.a)
  expect(loaded.bases.b.households!.groups[0].savings).toBe(215)
})

it('follows principal increases, new household claims and replacement registers', () => {
  const { w, a, b, x } = setup()
  x.recoveryShares = Array.from({ length: 24 }, (_, i) => ({
    site: a.id, owner: 'shop' + i, amount: i,
  }))
  const claim = { site: b.id, owner: 0, amount: 2 }
  x.recoveryShares.push(claim)
  const group = b.households!.groups[0]
  closeIncomeAccounts(w)
  expect(group.incomeRecord!.stakes).toBe(2)
  claim.amount += 5
  x.recoveryShares.push({ site: a.id, owner: 0, amount: 4 })
  closeIncomeAccounts(w)
  expect(group.incomeRecord!.stakes).toBe(7)
  expect(a.households!.groups[0].incomeRecord!.stakes).toBe(4)
  x.recoveryShares = x.recoveryShares.slice(0, 24)
  closeIncomeAccounts(w)
  expect(group.incomeRecord!.stakes).toBe(0)
})

it('keeps the first claim per site and distinguishes households from named firms in a large rescue', () => {
  const { w, a, x } = setup()
  a.businesses!['0'] = firm(11)
  for (let i = 0; i < 20; i++) a.businesses!['新工場' + i] = firm(11)
  x.recoveryShares = [
    { site: a.id, owner: 0, amount: 2 },
    { site: a.id, owner: '0', amount: 5 },
    { site: a.id, owner: '0', amount: 7 },
  ]
  localCapital(w, a, '農場', 1000).commit(x)
  expect(x.recoveryShares.slice(0, 3)).toEqual([
    { site: a.id, owner: 0, amount: 4 },
    { site: a.id, owner: '0', amount: 7 },
    { site: a.id, owner: '0', amount: 7 },
  ])
  expect(x.recoveryShares[3].owner).toBe('製材')
})

it('rechecks dividend recipients when a shop is replaced, closes or loses its site', () => {
  const { w, a, b, x } = setup()
  const books = b.businesses!
  x.capacity = 0
  x.recoveryShares = [
    { site: b.id, owner: '製材', amount: 3 },
    { site: b.id, owner: 0, amount: 1 },
  ]
  const settle = () => {
    payOwners(a, x, 4)
    payFunds(w, a)
  }
  const old = books.製材
  withWorkplaces(() => {
    workplaces(books)
    settle()
    expect(currentWorkplaces(books)?.find(row => row.name === '製材')?.shop).toBe(old)
    expect(old.reserves).toBe(32)
    books.製材 = firm(10)
    invalidateWorkplaces(books)
    expect(currentWorkplaces(books)).toBeUndefined()
    workplaces(books)
    settle()
    expect(books.製材.reserves).toBe(13)
    expect(old.reserves).toBe(32)
    books.製材.state = '閉鎖'
    settle()
    expect(b.dividends).toBe(3)
    expect(b.households!.groups[0].savings).toBe(203)
    b.status = 'abandoned'
    settle()
    expect(a.dividends).toBe(4)
  })
  expect(currentWorkplaces(books)).toBeUndefined()
})

it('keeps first investor priority and recalculates recruiting funds after each payment', () => {
  const a = firm(80)
  const b = firm(80)
  const base = site('a', { A: a, B: b })
  withWorkplaces(() => {
    expect(investor(base, 20, '')?.x).toBe(a)
    expect(recruiters(base).cash).toBe(160)
    a.reserves -= 60
    expect(investor(base, 20, '')?.x).toBe(b)
    expect(recruiters(base).cash).toBe(100)
    a.state = '閉鎖'
    expect(recruiters(base).shops).toEqual([b])
    expect(investor(base, 20, 'B')).toBeUndefined()
  })
})
