import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import {
  changeGovernor,
  distributeOrbit,
  orbitAccess,
  sellOrbit,
  syndicateOrbit,
} from './orbitalAccess'
import { relationKey, empty } from './core'
import { dispatchDepotShuttle, advanceOrbitalDepots } from './orbitalDepot'
import { retireOrbit } from './orbitalHabitat'

it('settles merchant ownership, dividends and public repurchase at par', () => {
  const { w, d, p, f } = orbitFixture()
  p.businesses = {
    商社: {
      rate: 1,
      profit: 0,
      reserves: 200,
      losses: 0,
      state: '稼働',
      reason: '',
    },
  }
  const shop = p.businesses.商社
  expect(sellOrbit(w, d, `state/${f.id}`, `merchant/${p.id}`, 100)).toBe(true)
  expect(shop.reserves).toBe(100)
  expect(retireOrbit(w, p)).toBe(false)
  const payer = { reserves: 10 }
  distributeOrbit(w, d, 10, payer)
  expect(payer.reserves).toBe(0)
  expect(shop.reserves).toBe(110)
  expect(sellOrbit(w, d, `merchant/${p.id}`, `state/${f.id}`, 100)).toBe(true)
  expect(shop.reserves).toBe(210)
  expect(f.budget!.reserves).toBe(1e6)
})
it('keeps shares and cargo through governance changes and sanctions', () => {
  const { w, d, p, f } = orbitFixture()
  const ally = Object.values(w.factions).find((x) => x !== f)!
  const key = relationKey(f.id, ally.id)
  w.relations[key] = 80
  for (const nation of Object.values(w.factions))
    if (nation !== f && nation !== ally)
      w.relations[relationKey(f.id, nation.id)] = -80
  Object.assign(f.budget!, { trend: 0, finance: { cash: 500 } })
  Object.assign(ally, {
    budget: { trend: 0, finance: { cash: 1000 }, reserves: 100 },
  })
  expect(syndicateOrbit(w, d, 30)).toBe(30)
  expect(f.budget!.finance!.cash).toBe(490)
  expect(ally.budget!.finance!.cash).toBe(980)
  expect(dispatchDepotShuttle(w, p, 'up', { ...empty(), water: 1 })).toBe(true)
  const before = d.stock.water
  changeGovernor(w, d, ally.id, 'members')
  expect(orbitAccess(w, d, f.id)).toBe(true)
  w.relations[key] = -30
  w.day++
  advanceOrbitalDepots(w)
  expect(d.stock.water).toBe(before)
  distributeOrbit(w, d, 100, ally.budget!)
  expect(d.rights!.escrow['state/' + f.id]).toBe(70)
  w.relations[key] = 80
  distributeOrbit(w, d, 0)
  advanceOrbitalDepots(w)
  expect(d.stock.water).toBe(before + 1)
  expect(Object.values(d.rights!.shares).reduce((x, y) => x + y)).toBe(100)
  expect(f.budget!.reserves).toBeGreaterThan(1e6)
  changeGovernor(w, d, ally.id, 'treaty')
  expect(orbitAccess(w, d, f.id)).toBe(false)
})
