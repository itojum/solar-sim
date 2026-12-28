import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import { advanceOrbitalDepots } from './orbitalDepot'
import { startInvestment, orbitUse } from './orbitalInvestment'

it('changes tenants with demand and releases jobs on failure', () => {
  const { w, p, d, f } = orbitFixture()
  f.values.science = f.values.welfare = 0
  const firm = {
    profit: 1e5,
    reserves: 1e5,
    jobs: 1000,
    rate: 1,
    losses: 0,
    state: '稼働' as const,
    reason: '',
  }
  p.businesses = { 商社: { ...firm }, 造船所: { ...firm, profit: 0 } }
  expect(startInvestment(w, p)).toBe(true)
  expect(orbitUse(d)).toBe('有人港・交易')
  expect(p.businesses.商社.reserves).toBe(95000)
  p.businesses.商社.profit = 0
  p.businesses.造船所.profit = 1e5
  w.day += 30
  advanceOrbitalDepots(w)
  expect(orbitUse(d)).toBe('有人港・造船支援')
  expect(d.investment!.conversions).toBe(1)
  p.businesses.造船所.state = '閉鎖'
  for (let i = 0; i < 2; i++) {
    w.day += 30
    advanceOrbitalDepots(w)
  }
  expect(d.investment!.defaults).toBe(1)
  expect(orbitUse(d)).toBe('無人集積所')
})
it('requires public need in addition to policy preference', () => {
  const { w, p, d, f } = orbitFixture()
  f.values.welfare = 95
  p.businesses = {}
  p.capacity = p.population * 2
  startInvestment(w, p)
  expect(d.habitat).toBeUndefined()
  p.capacity = p.population
  w.day += 30
  advanceOrbitalDepots(w)
  expect(d.investment!.payer).toBe('public')
  expect(d.investment!.receipts).toBe(0)
})
