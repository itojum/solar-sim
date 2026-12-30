import { expect, it } from 'vitest'
import { setEngine } from '../wasm/engine'
import { testEngine } from '../test/wasm'
import { coldWorld, relationKey } from './index'
import { closeAccounts } from './accounts'
import { closeBudget } from './budget'
import { found } from './economy'
import { transfer } from './logistics'
import { beginOverhaul, requestFreighter, type IncomingHulls } from './shipyard'
import type { Base, World } from './types'

const size = { mass: 350, volume: 500 }
function isolate(w: World, ...ports: Base[]) {
  for (const b of Object.values(w.bases))
    if (!ports.includes(b)) b.blockade = 'f2'
}
function book(b: Base) {
  return {
    orders: b.shipOrders,
    parked: b.parked,
    stock: b.stock,
    used: b.plant?.used,
    items: b.plant?.stock,
    dock: b.dockParts,
    wait: b.dispatchHold,
    hails: b.hails,
    activity: b.yardActivity,
  }
}

it('compares requested margin, slips and components before charging a build', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  delete b.parked
  isolate(w, b)
  const route = transfer(w, 'earth', 'moon', f)!
  function run(world: World) {
    const port = world.bases.b0
    expect(requestFreighter(world, port, size, route, 1e-6)).toBe(false)
    expect(port.shipOrders).toBeUndefined()
    world.day++
    expect(requestFreighter(world, port, size, route, 1e9)).toBe(true)
    world.day++
    expect(requestFreighter(world, port, size, route, 1e9)).toBe(false)
    expect(port.dispatchHold?.reason).toBe('建造待ち')
    return book(port)
  }
  const ref = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(ref)
  expect(e.world!.counts[226]).toBe(3)
  expect(e.world!.counts[228]).toBe(2)
})

it('charges an engine overhaul once without clearing past fatigue', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026),
    b = w.bases.b0
  Object.assign(b.parked![0].usage!, { wear: 0.8, dv: 60, days: 480 })
  w.factions[b.ownerId].tech.propulsion = 3
  if (b.equipment?.造船所) b.equipment.造船所.levels.propulsion = 3
  function run(world: World) {
    const port = world.bases.b0
    expect(beginOverhaul(world, port, size, 12, 0.08)).toBe(true)
    expect(beginOverhaul(world, port, size, 12, 0.08)).toBe(false)
    return book(port)
  }
  const ref = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(ref)
  expect(e.world!.counts[226]).toBe(1)
})

it('selects a foreign hull, pays both sides and counts the pending delivery on the next request', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026),
    yard = w.bases.b0,
    seller = w.factions.f0,
    buyer = w.factions.f1
  const target = found(w, buyer, 'colony', 'moon', '船舶引渡港', 0)
  isolate(w, yard, target)
  w.relations[relationKey(seller.id, buyer.id)] = 95
  closeAccounts(w)
  closeBudget(w)
  function run(world: World) {
    const a = world.bases.b0,
      b = world.bases[target.id],
      f = world.factions.f1,
      g = world.factions.f0
    const due: IncomingHulls = new Map()
    f.budget!.reserves = 0
    expect(requestFreighter(world, b, size, undefined, undefined, due)).toBe(
      false,
    )
    expect(a.parked).toHaveLength(2)
    f.budget!.reserves = 1000
    world.day++
    expect(requestFreighter(world, b, size, undefined, undefined, due)).toBe(
      true,
    )
    expect(due.get(b.id)).toBeDefined()
    world.day++
    expect(requestFreighter(world, b, size, undefined, undefined, due)).toBe(
      false,
    )
    expect(b.dispatchHold?.reason).toBe('配備船の到着待ち')
    const s = Object.values(world.ships)[0]
    return {
      yard: book(a),
      target: book(b),
      buyer: f.budget!.reserves,
      seller: g.budget!.reserves,
      bill: f.settlementBill,
      receipts: g.yardReceipts,
      delivery: s.delivery,
      cost: s.cost,
      dv: s.dvLeft,
    }
  }
  const ref = run(structuredClone(w))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w)).toEqual(ref)
  expect(e.world!.counts[227]).toBe(2)
  expect(e.world!.counts[229]).toBe(2)
})

it('retains only a feasible unmet order at a closed yard', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026),
    b = w.bases.b0
  isolate(w, b)
  b.kind = 'colony'
  delete b.parked
  b.businesses = {
    造船所: {
      state: '閉鎖',
      reason: '',
      losses: 30,
      reserves: 0,
      profit: 0,
      rate: 0,
    },
  }
  const ref = structuredClone(w)
  expect(requestFreighter(ref, ref.bases.b0, size)).toBe(false)
  expect(ref.bases.b0.yardActivity?.prospect?.asset).toBeGreaterThan(0)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(requestFreighter(w, b, size)).toBe(false)
  expect(book(b)).toEqual(book(ref.bases.b0))
  expect(e.world!.counts[228]).toBe(1)
})
