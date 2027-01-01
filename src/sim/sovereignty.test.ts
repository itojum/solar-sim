import { groundArrivals } from './ground'
import { baseIndex } from './baseIndex'
import { axisKeys } from '../data/values'
import { expect, it } from 'vitest'
import {
  canMerge,
  dependency,
  dissolveStates,
  reviewSovereignty,
  updateBilateralTrade,
} from './sovereignty'
import { coldWorld, intervene, step, relationKey } from './index'
import { closeAccounts, bookSale } from './accounts'
import { closeBudget } from './budget'
import { abandon } from './stability'
import { declareWar, conflicts } from './politics'
import { arrivals } from './logistics'
import { tariff } from './tariff'
import { empty, YEAR } from './core'
function pair() {
  const w = coldWorld(2026),
    a = w.factions.f1,
    b = w.factions.f0
  const key = relationKey(a.id, b.id)
  w.relations[key] = 95
  a.values = { ...b.values, autonomy: 15 }
  b.values = { ...a.values }
  a.accounts!.gdp = 1e6
  b.accounts!.gdp = 1e8
  return {
    w,
    a,
    b,
    key,
    request: () =>
      intervene(w, { kind: 'vassalize', target: a.id, other: b.id }),
  }
}
function concentrate() {
  const s = pair()
  const { w, a, b } = s
  bookSale(w, w.bases[b.capitalId], w.bases[a.capitalId], 14, 30000, 2, 10000)
  updateBilateralTrade(w)
  return s
}
it('bases a demand on real closed trade, accepts consent and prevents war in either direction', () => {
  const { w, a, b, request } = pair()
  expect(dependency(w, a.id, b.id).canRequest).toBe(false)
  request()
  expect(w.commands).toHaveLength(0)
  bookSale(w, w.bases[b.capitalId], w.bases[a.capitalId], 0, 30000, 2, 10000)
  bookSale(w, w.bases[b.capitalId], w.bases[a.capitalId], 0, 0, 2, 10000)
  updateBilateralTrade(w)
  expect(dependency(w, a.id, b.id)).toMatchObject({
    share: 100,
    economic: 100,
    exposure: 6,
    canRequest: true,
  })
  request()
  expect(a.overlordId).toBe(b.id)
  expect(a.subjectSince).toBe(w.day)
  expect(w.chronicle.at(-1)?.byPlayer).toBe(true)
  w.relations[relationKey(a.id, b.id)] = -5
  expect(tariff(w, a.id, b.id, 34)).toBe(0)
  expect(tariff(w, b.id, a.id, 34)).toBe(0)
  declareWar(w, b, [w.bases.b0], w.bases.b1, '対立')
  declareWar(w, a, [w.bases.b1], w.bases.b0, '対立')
  expect(w.wars).toHaveLength(0)
  intervene(w, { kind: 'liberate', target: a.id, other: b.id })
  expect(a.overlordId).toBeUndefined()
  expect(a.subjectSince).toBeUndefined()
})
it('allows rejection based on local values and records the intervention without changing sovereignty', () => {
  const { w, a, b, key, request } = concentrate()
  w.relations[key] = 0
  for (const k of axisKeys) {
    a.values[k] = 100
    b.values[k] = 0
  }
  const score = dependency(w, a.id, b.id)
  expect(score.canRequest).toBe(true)
  expect(score.acceptance).toBeLessThan(60)
  request()
  expect(a.overlordId).toBeUndefined()
  expect(w.commands.at(-1)?.kind).toBe('vassalize')
  expect(w.chronicle.at(-1)?.text).toContain('拒否')
})
it('makes an unequal peace after conquest of a capital without requiring prior trade', () => {
  const { w, a, b } = pair()
  declareWar(w, b, [w.bases.b0], w.bases.b1, '対立')
  expect(w.wars).toHaveLength(1)
  const war = w.wars[0],
    s = w.ships[war.shipId]
  w.day = s.route!.arrive
  arrivals(w)
  war.siege = 99
  s.strength = 1e4
  conflicts(w)
  expect(w.wars).toHaveLength(0)
  expect(a.overlordId).toBe(b.id)
  expect(w.bases.b1.ownerId).toBe(a.id)
  expect(w.chronicle.at(-1)?.text).toContain('首都攻略')
  expect(w.commands).toHaveLength(0)
})
it('settles trucks still in transit when either trading nation merges', () => {
  const { w, a, b, request } = concentrate()
  request()
  w.day += Math.ceil(10 * YEAR)
  const other = w.factions.f2
  w.ground = {
    day: w.day, flows: {},
    transit: [[a, other], [other, a]].map(([seller, buyer]) => ({
      from: seller.capitalId, to: buyer.capitalId, seller: seller.id, buyer: buyer.id,
      depart: w.day, arrive: w.day + 1,
      items: [{ item: 21, quantity: 1, invoice: 12, price: 10, shipping: 1,
        cost: 6, quality: 1, upstream: 0, goods: 5 }],
    })),
  }
  intervene(w, { kind: 'merge', target: a.id, other: b.id })
  expect(w.ground.transit.map(t => [t.seller, t.buyer])).toEqual([
    [b.id, other.id], [other.id, b.id],
  ])
  w.day++
  groundArrivals(w)
  expect(w.unposted!.slice(-2).map(d => [d.seller, d.buyer])).toEqual([
    [b.id, other.id], [other.id, b.id],
  ])
  closeAccounts(w)
  expect(a.accounts).toBeUndefined()
  expect(w.unposted).toEqual([])
})

it('transfers assets, liabilities, crews and open commitments once and retains historical ownership after merger', () => {
  const { w, a, b, request, key } = concentrate()
  request()
  const merge = () => intervene(w, { kind: 'merge', target: a.id, other: b.id })
  expect(canMerge(w, a.id, b.id)).toBe(false)
  merge()
  expect(a.mergedInto).toBeUndefined()
  w.day += Math.ceil(10 * YEAR)
  w.relations[key] = 35
  expect(canMerge(w, a.id, b.id)).toBe(false)
  w.relations[key] = 95
  expect(canMerge(w, a.id, b.id)).toBe(true)
  closeBudget(w)
  a.budget!.debt = 122
  b.budget!.debt = 23
  a.budget!.reserves = 402
  b.budget!.reserves = 111
  const people = w.activePeople.filter((id) => w.people[id].factionId === a.id)
  const home = w.bases[a.capitalId],
    hull = home.parked!.pop()!
  home.shipOrders = [
    {
      targetId: home.id,
      started: w.day,
      days: 10,
      progress: 0,
      cost: empty(),
      parts: [1, 2, 3, 4],
      hull: structuredClone(hull),
      buyer: a.id,
      priceCr: 10,
    },
  ]
  w.ships.x = {
    id: 'x',
    ownerId: a.id,
    name: '航行中',
    kind: 'cargo',
    bodyId: 'earth',
    cargo: empty(),
    passengers: 0,
    dvLeft: 1,
    strength: 0,
    delivery: { hull, buyer: a.id, priceCr: 100 },
  }
  w.lastMile = [
    {
      ownerId: a.id,
      contract: {
        seller: a.id,
        buyer: b.id,
        item: 21,
        quantity: 1,
        unitPrice: 10,
        cost: 4,
        relay: {
          owner: a.id,
          hub: home.id,
          arrival: w.day + 2,
          kind: '船→地上',
        },
      },
    },
  ]
  const oldDeal = w.deals!.at(-1)!
  const prior = a.accounts!.gdp + b.accounts!.gdp
  expect(baseIndex(w).byOwner.get(a.id)).toContain(home)
  merge()
  expect(w.factions[a.id].mergedInto).toBe(b.id)
  expect(w.lastMile[0]).toMatchObject({
    ownerId: b.id,
    contract: { seller: b.id, buyer: b.id, relay: { owner: b.id } },
  })
  expect(baseIndex(w).byOwner.has(a.id)).toBe(false)
  expect(baseIndex(w).byOwner.get(b.id)).toContain(home)
  expect(a.accounts).toBeUndefined()
  expect(a.budget).toBeUndefined()
  expect(b.budget!.debt).toBe(145)
  expect(b.budget!.reserves).toBe(513)
  expect(b.accounts!.gdp).toBe(prior)
  expect(home.ownerId).toBe(b.id)
  expect(home.parked![0].ownerId).toBe(b.id)
  expect(home.shipOrders[0].hull.ownerId).toBe(b.id)
  expect(home.shipOrders[0].buyer).toBe(b.id)
  expect(w.ships.x.ownerId).toBe(b.id)
  expect(w.ships.x.delivery!.buyer).toBe(b.id)
  expect(hull.ownerId).toBe(b.id)
  expect(people.length).toBeGreaterThan(0)
  expect(people.every((id) => w.people[id].factionId === b.id)).toBe(true)
  expect(oldDeal.buyer).toBe(a.id)
  expect(w.unposted!.at(-1)?.buyer).toBe(b.id)
  merge()
  expect(w.commands).toHaveLength(2)
  expect(b.budget!.debt).toBe(145)
  closeAccounts(w)
  closeBudget(w)
  expect(a.budget).toBeUndefined()
  expect(a.accounts).toBeUndefined()
})
it('selects voluntary subjects and can integrate them after sustained alignment', () => {
  const { w, a, b } = concentrate()
  w.day += 360
  reviewSovereignty(w)
  expect(a.overlordId).toBe(b.id)
  w.day += 3960
  reviewSovereignty(w)
  expect(a.mergedInto).toBe(b.id)
  const clone = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 65; i++) {
    step(w)
    step(clone)
  }
  expect(JSON.parse(JSON.stringify(w))).toEqual(
    JSON.parse(JSON.stringify(clone)),
  )
  expect(w.commands).toHaveLength(0)
})

it('ends a country without residents and passes all it owned and owed to one heir', () => {
  const w = coldWorld(2026),
    a = w.factions.f1,
    b = w.factions.f0
  closeAccounts(w)
  closeBudget(w)
  a.parentId = b.id
  const base = w.bases[a.capitalId]
  dissolveStates(w)
  expect(a.mergedInto).toBeUndefined()
  abandon(w, base, '試験')
  dissolveStates(w)
  expect(a.extinct).toBeUndefined()
  for (const site of Object.values(w.bases))
    if (site.ownerId === a.id && site !== base) abandon(w, site, '試験')
  const money = () =>
    Object.values(w.factions).reduce(
      (n, f) => n + (f.budget?.reserves ?? 0) + (f.budget?.finance?.cash ?? 0),
      0,
    )
  const debt = () =>
    Object.values(w.factions).reduce((n, f) => n + (f.budget?.debt ?? 0), 0)
  const before = [money(), debt()]
  // Citizens still under way keep the state alive.
  w.ships.s = { ownerId: a.id, passengers: 5, route: {} } as never
  dissolveStates(w)
  expect(a.extinct).toBeUndefined()
  // A party that can no longer leave port does not. The heir takes it over.
  delete w.ships.s.route
  dissolveStates(w)
  expect(a).toMatchObject({ extinct: true, mergedInto: b.id })
  expect(w.ships.s.ownerId).toBe(b.id)
  delete w.ships.s
  expect(base.ownerId).toBe(b.id)
  expect(money()).toBeCloseTo(before[0], 3)
  expect(debt()).toBeCloseTo(before[1], 3)
  const n = w.chronicle.length
  dissolveStates(w)
  expect(w.chronicle).toHaveLength(n)
  // The dead state no longer reports.
  closeAccounts(w)
  closeBudget(w)
  expect(a.budget).toBeUndefined()
  expect(a.accounts).toBeUndefined()
})

it('does not automatically absorb an autonomous subject or one with diversified trade', () => {
  const { w, a, b, request } = concentrate()
  request()
  w.day += 3960
  a.values.autonomy = 45
  expect(canMerge(w, a.id, b.id)).toBe(true)
  reviewSovereignty(w)
  expect(a.mergedInto).toBeUndefined()
  a.values.autonomy = 15
  a.bilateral!.f2 = a.bilateral![b.id]
  w.day += 360
  expect(dependency(w, a.id, b.id).acceptance).toBeGreaterThanOrEqual(75)
  reviewSovereignty(w)
  expect(a.mergedInto).toBeUndefined()
})

it('matches Wasm annual dependency review and ten-year absorption', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, a, b } = concentrate()
  const reference = structuredClone(w)
  reference.day += 360
  reviewSovereignty(reference)
  reference.day += 3960
  reviewSovereignty(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  w.day += 360
  reviewSovereignty(w)
  expect(a.overlordId).toBe(b.id)
  w.day += 3960
  reviewSovereignty(w)
  expect(a.mergedInto).toBe(b.id)
  expect(wasm.world!.counts[108]).toBeGreaterThanOrEqual(2)
  expect(w.relations).toEqual(reference.relations)
  expect(w.factions).toEqual(reference.factions)
  expect(w.chronicle).toEqual(reference.chronicle)
})

it('matches Wasm succession through a dissolved parent and ignores citizens still en route', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = coldWorld(2026)
  w.factions.f1.parentId = 'f0'
  w.factions.f2.parentId = 'f1'
  for (const b of Object.values(w.bases))
    if (['f1', 'f2', 'f3'].includes(b.ownerId)) b.population = 0
  w.ships.s = { ownerId: 'f3', passengers: 5, route: {} } as never
  const reference = structuredClone(w)
  dissolveStates(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  dissolveStates(w)
  expect(wasm.world!.counts[109]).toBe(1)
  expect(wasm.world!.counts[110]).toBe(1)
  expect(w.factions.f2.mergedInto).toBe('f0')
  expect(w.factions.f3.mergedInto).toBeUndefined()
  expect(w.factions).toEqual(reference.factions)
  expect(w.chronicle).toEqual(reference.chronicle)
  expect(Object.values(w.bases).map(b => b.ownerId)).toEqual(
    Object.values(reference.bases).map(b => b.ownerId),
  )
})
