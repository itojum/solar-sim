import { expect, it } from 'vitest'
import { close } from './business'
import { START_DAY } from './core'
import { outsideCapital, payFunds, payOwners } from './equity'
import { closeIncomeAccounts } from './incomeAssets'
import { localCapital } from './recoveryCapital'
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
