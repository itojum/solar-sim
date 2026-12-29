import { it, expect } from 'vitest'
import { createWorld, relationKey } from './index'
import { launch, transfer, arrivals } from './logistics'
import { updateMarkets, tradeQuote } from './market'
import { empty } from './core'
import { checkVoyages } from './voyage'
import { found } from './economy'
import { lineKey, recordShipment, reviewLines } from './lines'
import { offerSlots, loadSlot, settleSlot } from './freightSlots'
import { cancelOrders } from './recall'
import { layOutWorld } from './shapes'
import type { Ship, World } from './types'
import type { Contract } from './commerce'

function market(seed = 168, item = 21) {
  const w = createWorld(seed)
  const a = Object.values(w.bases).find((x) => x.parked?.length === 2)!
  const b = found(w, w.factions.f1, 'colony', 'moon', '月面都市', 50000)
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  a.merchants = b.merchants = 1000
  b.plant!.used[item] = 50
  a.stock.fuel = a.reserves.fuel + 100
  const key = lineKey(a, b, item)
  for (let i = 0; i < 2; i++) recordShipment(w, a, b, item, 20, 100, 50)
  const l = w.lines![key]
  const s = {
    freighter: a.parked!.pop(),
    cost: { fuel: 10 },
    returnRoute: { arrive: w.day + 51 },
  } as unknown as Ship
  const offer = (room = 2) => offerSlots(w, key, l, a, b, s, room, 2)
  const c = { buyer: b.ownerId, item, quantity: 10 } as Contract
  return { w, a, b, key, s, l, offer, c }
}
it('reserves only operable hulls with a spare, round-trip fuel and room for spot traffic', () => {
  const { w, a, b, s, key, offer, l } = market()
  const spare = a.parked!.pop()!
  offer()
  a.parked!.push(spare)
  offer(1)
  a.stock.fuel = 1
  offer()
  expect(w.slots).toBeUndefined()
  a.stock.fuel = a.reserves.fuel + 100
  offer()
  expect(w.slots?.routes[key]).toMatchObject({ count: 3, interval: 60, fee: 5 })
  offerSlots(w, 'other', l, a, b, s, 10, 10)
  expect(w.slots?.orders).toBe(3)
  expect(b.merchants).toBe(985)
})
it.each([168, 2026])(
  'balances payment, partial acceptance, loss and recall on seed %i',
  (seed) => {
    const { w, a, b, key, offer, c } = market(seed)
    offer()
    loadSlot(w, key, c, a, b, 21)
    expect(c.ticket).toBeUndefined()
    w.day += 60
    expect(reviewLines(w)).toContain(w.lines![key])
    loadSlot(w, key, c, a, b, 21)
    expect(c.ticket?.fee).toBe(2.5)
    const saved = JSON.parse(JSON.stringify(w)) as World
    layOutWorld(saved)
    settleSlot(saved, structuredClone(c), 5)
    settleSlot(w, c, 5)
    settleSlot(w, c, 5)
    expect(saved.slots).toEqual(w.slots)
    expect(w.slots?.earned).toBe(1.25)
    w.day += 60
    loadSlot(w, key, c, a, b, 21)
    settleSlot(w, c, 0)
    w.day += 60
    loadSlot(w, key, c, a, b, 21)
    cancelOrders(w, { contract: c } as Ship, a)
    expect(w.slots).toMatchObject({
      failed: 2,
      arrived: 1,
      returned: 13.75,
      inTransit: 0,
      hulls: {},
      partners: {},
      routes: {},
    })
    expect(a.merchants! + b.merchants!).toBeCloseTo(2000)
  },
)
it('lets a sister port use spare capacity after the agreed date', () => {
  const { w, a, b, offer, c } = market()
  const other = found(w, w.factions.f1, 'colony', 'moon', '共同港', 50000)
  other.merchants = 100
  offer()
  w.day += 61
  loadSlot(w, lineKey(a, other, 21), c, a, other, 21)
  expect(c.ticket?.to).toBe(other.id)
  expect(w.slots?.shared).toBe(1)
  settleSlot(w, c, 10)
  expect(other.merchants).toBe(97.5)
  expect(b.merchants).toBe(990)
})
it.each(['war', 'default', 'demand', 'missed'])(
  'clears outstanding bookings after %s',
  (reason) => {
    const { w, a, b, offer } = market()
    offer()
    if (reason === 'war') b.blockade = 'f0'
    else if (reason === 'default') a.merchants = -1
    else if (reason === 'missed') w.day += 91
    else b.plant!.used[21] = 0
    reviewLines(w)
    expect(w.slots?.cancelled).toBe(3)
    expect(b.merchants).toBe(
      1000 + (reason === 'missed' ? 1.5 : reason === 'demand' ? -1.5 : 0),
    )
  },
)

it('keeps life support ahead of commercial bookings and advances the due review', () => {
  const { w, a, b, l, offer } = market()
  offer()
  l.next = w.day + 120
  b.plant!.used[4] = 50
  b.plant!.used[22] = 50
  recordShipment(w, a, b, 4, 20, 50, 5)
  recordShipment(w, a, b, 22, 20, 1000, 5)
  w.day += 60
  expect(reviewLines(w).map((x) => x.item)).toEqual([4, 21, 22])
})

it('honours a reservation on another ship and refunds the lost fuel cargo once', () => {
  const { w, a, b, key, offer } = market(168, 4)
  offer()
  w.day += 60
  const f = w.factions[a.ownerId]
  updateMarkets(w)
  const route = transfer(w, a.bodyId, b.bodyId, f)!
  const cost = empty()
  const ship = launch(w, 'cargo', f, a, route, b.id, cost)
  ship.trade = true
  ship.cargo.fuel = 20
  const q = tradeQuote(w, a, route, 'fuel', 20, cost)
  q.buyer = b.ownerId
  ship.quote = q
  loadSlot(w, key, q, a, b, 4)
  expect(w.slots?.inTransit).toBe(5)
  w.day = route.arrive
  ship.checkedLeg = route.from + '/' + route.to + '/' + route.depart
  ship.failureDay = w.day
  checkVoyages(w)
  arrivals(w)
  expect(w.slots).toMatchObject({
    failed: 1,
    inTransit: 0,
    earned: 0,
    returned: 5,
  })
})

it('rejects a second reservation against the same handling capacity or fuel', () => {
  const { w, a, b, l, offer, s } = market()
  offer()
  const second = { ...s, freighter: { ...s.freighter!, hullId: 'alternative' } }
  offerSlots(w, 'additional', l, a, b, second, 3, 2)
  a.stock.fuel = 0.9 * a.reserves.fuel + 19
  offerSlots(w, 'additional', l, a, b, second, 3, 3)
  expect(w.slots?.orders).toBe(3)
  expect(w.slots?.ports[a.id]).toEqual({ reserved: 1, fuel: 10 })
})

it('returns an unused slot and debits the responsible desk in one Wasm closing', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, a, b, offer, key } = market()
  offer()
  w.day = w.slots!.routes[key].next + 31
  function run(world: World) {
    return {
      due: reviewLines(world),
      slots: world.slots,
      lines: world.lines,
      money: [world.bases[a.id].merchants, world.bases[b.id].merchants],
    }
  }
  const expected = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(expected)
  expect(w.slots!.penalties).toBeGreaterThan(0)
  expect(e.world!.counts[191]).toBe(1)
})
