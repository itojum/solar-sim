import { rations } from './materialId'
import { it, expect } from 'vitest'
import { coldWorld, createWorld, step, resources, bodyNames } from './index'
import { readyDay } from './missionYard'
import { partsAtHand } from './dockParts'
import { shipParts } from './industry'
import { products } from './products'
import { arrivals, transfer, launch } from './logistics'
import { fundExpedition, successProbability } from './colonization'
import { material } from './materialId'

it('charges a finite national budget and lowers odds when less food can be sent', () => {
  const w = coldWorld(2026),
    f = w.factions.f1,
    origin = w.bases[f.capitalId]
  // The treasury opens with the first monthly budget.
  for (let i = 0; i < 30; i++) step(w)
  origin.plant!.stock[material] = 1000
  const nextWindow = () =>
    transfer({ day: readyDay(w, origin, f, 'colony')! }, 'earth', 'moon', f)!
  const route = nextWindow()
  const before = structuredClone(origin.stock)
  const parts = products.map((_, i) => partsAtHand(origin, i))
  expect(
    fundExpedition(w, f, origin, transfer(w, 'earth', 'moon', f)!, 10000),
  ).toBeNull()
  expect(origin.stock).toEqual(before)
  const treasury = f.budget!.reserves
  f.budget!.reserves = 1
  expect(fundExpedition(w, f, origin, route, 10000)).toBeNull()
  expect(origin.stock).toEqual(before)
  f.budget!.reserves = treasury
  const expedition = fundExpedition(w, f, origin, route, 10000)!
  expect(expedition.kit).toBeGreaterThan(0)
  expect(1000 - origin.plant!.stock[material]).toBeCloseTo(expedition.kit)
  expect(treasury - f.budget!.reserves).toBeCloseTo(f.settlementBill!, 4)
  expect(f.settlementBill).toBeGreaterThan(0)
  for (const i of shipParts)
    expect(partsAtHand(origin, i)).toBeLessThan(parts[i])
  for (const r of resources) {
    expect(origin.stock[r]).toBeLessThan(before[r])
    expect(expedition.cargo[r]).toBeGreaterThan(0)
  }
  w.day = origin.buildUntil!
  for (const site of Object.values(w.bases)) {
    if (site.ownerId !== f.id) continue
    site.stock.food = site === origin ? 5000 : 0
    site.plant!.stock[rations] = 0
  }
  const limited = fundExpedition(w, f, origin, nextWindow(), 10000)!
  expect(limited.cargo.food).toBeLessThan(expedition.cargo.food)
  expect(limited.colonyChance).toBeLessThan(expedition.colonyChance)
  w.day = origin.buildUntil!
  origin.stock.food = 0
  const left = structuredClone(origin.stock)
  const remaining = origin.plant!.stock.slice()
  expect(fundExpedition(w, f, origin, nextWindow(), 10000)).toBeNull()
  expect(origin.plant!.stock).toEqual(remaining)
  expect(origin.stock).toEqual(left)
  const hazard = successProbability(f, origin, { ...route, to: 'pluto' }, 840)
  expect(hazard).toBeLessThan(expedition.colonyChance)
  f.tech.life = 4
  expect(
    successProbability(f, origin, { ...route, to: 'pluto' }, 840),
  ).toBeGreaterThan(hazard)
})

it('releases failed claims, records incidents, and only unloads on successful arrival', () => {
  const w = coldWorld(2026)
  // Use a funded mission rather than relying on the date of an AI launch.
  const f = w.factions.f1,
    origin = w.bases[f.capitalId]
  for (let i = 0; i < 30; i++) step(w)
  const r = transfer(
    { day: readyDay(w, origin, f, 'colony')! },
    'earth',
    'moon',
    f,
  )!
  const stock = origin.plant!.stock
  stock[20] = origin.plant!.target[20] + 5
  const before = stock[20]
  const expedition = fundExpedition(w, f, origin, r, 10000)!
  expect(before - stock[20]).toBeCloseTo(5)
  const s = launch(w, 'colony', f, origin, r, undefined, expedition.cost)
  s.readyDay = origin.buildUntil
  s.passengers = 10000
  s.cargo = expedition.cargo
  s.kit = expedition.kit
  s.nutrientCargo = expedition.nutrientCargo
  s.colonyChance = expedition.colonyChance
  origin.population -= s.passengers
  expect(s.colonyChance).toBeGreaterThan(0)
  expect(s.colonyChance).toBeLessThan(1)
  const start = Object.keys(w.bases).length
  w.day = r.arrive
  // Exercise both branches from an identical mission state.
  const fail = structuredClone(w)
  fail.ships[s.id].colonyChance = 0
  arrivals(fail)
  expect(fail.ships[s.id]).toBeUndefined()
  expect(Object.keys(fail.bases)).toHaveLength(start)
  const e = fail.chronicle.findLast(
    (e) => e.actors.includes(s.id) && e.kind === 'crisis',
  )!
  expect(e.text).toContain(w.factions[s.ownerId].name)
  expect(e.text).toContain(bodyNames[r.to])
  expect(e.bodyId).toBe(r.to)
  const old = structuredClone(w)
  delete old.ships[s.id].nutrientCargo
  delete old.ships[s.id].colonyChance
  arrivals(old)
  expect(Object.keys(old.bases)).toHaveLength(start + 1)
  s.colonyChance = 1
  arrivals(w)
  const base = w.bases['b' + start]
  expect(base.population).toBe(s.passengers)
  expect(base.kit).toBe(s.kit)
  expect(
    base.plant!.stock[20] - old.bases[base.id].plant!.stock[20],
  ).toBeCloseTo(5)
  // A month of the food is served fresh, the rest is preserved.
  const kept = base.plant!.stock[rations]
  expect(kept).toBeGreaterThan(0)
  expect({ ...base.stock, food: base.stock.food + kept }).toEqual({
    ...s.cargo,
    food: expect.closeTo(s.cargo.food, 6),
  })
})

// 早期に再出航する例と開拓候補の確保に時間を要する例を確認する。
it.each([0, 7])(
  'the same faction automatically launches another colony mission after a failed landing (seed %i)',
  (seed) => {
    const w = createWorld(seed)
    let first = '',
      owner = '',
      lost = false,
      retry = ''
    // The AI chooses, funds and builds both missions. Inject only the first
    // landing failure, so a run of successful landings cannot mask the case.
    // The AI must revisit the decision in the next quarter. Construction
    // can then wait for solvent yards, skilled crews and an orbital window.
    let reviewDue = 0
    // How soon anyone first sails depends on the history of the seed. This
    // only bounds the search; the case itself starts with the lost landing.
    let deadline = w.day + 40 * 365.25
    while (w.day < deadline) {
      const count = w.chronicle.length
      step(w)
      for (let j = count; j < w.chronicle.length; j++) {
        const e = w.chronicle[j]
        if (
          first &&
          e.kind === 'crisis' &&
          e.actors.includes(first) &&
          e.text.includes('開拓が失敗')
        ) {
          expect(w.ships[first]).toBeUndefined()
          lost = true
          reviewDue = w.day + 90
          expect(w.factions[owner].landingReview).toBe(reviewDue)
          // The inquiry limit changes the history of seed 7. Its next
          // mission is ordered after 29,276 days and sails 214 days later.
          // Keep the 90-day review and actual departure checks independent.
          deadline = w.day + (seed === 7 ? 90 : 50) * 365.25
        }
        if (e.kind !== 'launch') continue
        const ship = w.ships[e.actors[1]]
        if (ship?.kind !== 'colony') continue
        if (!first) {
          first = ship.id
          owner = ship.ownerId
          ship.colonyChance = 0
        } else if (lost && ship.ownerId === owner && !retry) retry = ship.id
      }
      if (reviewDue && w.day >= reviewDue + 30) {
        expect(w.factions[owner].landingReview).toBeUndefined()
        reviewDue = 0
      }
      const s = w.ships[retry]
      if (s?.route && w.day >= s.route.depart) {
        expect(s.id).not.toBe(first)
        expect(s.cost!.fuel).toBeGreaterThan(0)
        return
      }
    }
    throw new Error(
      'Expected the affected faction to launch another colony mission',
    )
  },
  360000,
)

it('records a natural settlement loss and a later launch without intervention', () => {
  // Exercise a real loss and retry. The exact faction and date depend on
  // the economy and launch windows, so assert the event sequence only.
  // With decisions taken in turns, f1 loses an expedition on day 1283 in
  // seed 2026 and launches a new colony ship on day 1380. Seeds 0 and 1
  // also retry within forty years, while seed 168 no longer does.
  const w = createWorld(2026)
  const failed = new Set<string>()
  for (let day = 0; day < 14610; day++) {
    const before = w.chronicle.length
    step(w)
    for (let i = before; i < w.chronicle.length; i++) {
      const e = w.chronicle[i]
      if (e.kind === 'crisis' && e.text.includes('開拓が失敗'))
        failed.add(e.actors[0])
      if (
        e.kind === 'launch' &&
        failed.has(e.actors[0]) &&
        w.ships[e.actors[1]]?.kind === 'colony'
      )
        return
    }
  }
  throw Error('No natural settlement retry')
}, 180000)
