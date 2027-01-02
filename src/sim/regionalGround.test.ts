import { expect, it } from 'vitest'
import { coldWorld, relationKey } from './index'
import { groundMarket } from './ground'
import { products } from './products'
import type { Port } from './portQuotes'

const steel = 15
const row = () => Array<number>(products.length).fill(0)

function fixture() {
  const w = coldWorld(2026)
  const { b0: a, b19: b, b1: c, b18: d } = w.bases
  w.relations[relationKey(a.ownerId, c.ownerId)] = 100
  for (const site of Object.values(w.bases)) {
    if (![a, b, c, d].includes(site)) {
      site.blockade = 'test'
      continue
    }
    site.merchants = 1e6
    const p = (site.plant = {
      price: row(),
      target: row(),
      made: row(),
      used: row(),
      stock: row(),
      inputs: row(),
      welfare: 1,
    })
    p.price[steel] = site.ownerId === a.ownerId ? 60 : 180
    p.target[steel] = 100
  }
  a.plant!.stock[steel] = 35
  b.plant!.stock[steel] = 65
  for (const [site, need] of [
    [c, 60],
    [d, 90],
  ] as const) {
    const p = site.plant!
    p.inputs[steel] = p.used[steel] = need
    p.target[steel] = need / 0.22
  }
  return { w, a, b, c, d }
}

it('settles one price level across physical warehouses and splits the net shortage by industrial use', () => {
  const { w, a, b, c, d } = fixture()
  const reversed = structuredClone(w)
  reversed.bases = Object.fromEntries(Object.entries(reversed.bases).reverse())
  for (const world of [w, reversed]) {
    groundMarket(world, [], new Map(), new Map())
    const flows = world.ground!.flows
    expect(flows[a.id].exports[steel]).toBeCloseTo(35)
    expect(flows[b.id].exports[steel]).toBeCloseTo(65)
    // Multiple warehouses in the same accepted offer do not count as
    // falling back to another supplier.
    expect(flows[c.id].alternate[steel] + flows[d.id].alternate[steel]).toBe(0)
    expect(flows[c.id].curtailed[steel]).toBeCloseTo(20)
    expect(flows[d.id].curtailed[steel]).toBeCloseTo(30)
    expect(flows[c.id].unmet[steel] + flows[d.id].unmet[steel]).toBeCloseTo(50)
    expect(flows[c.id].ordered[steel] + flows[d.id].ordered[steel]).toBeCloseTo(
      150,
    )
    expect(
      world.bases[c.id].plant!.stock[steel] +
        world.bases[d.id].plant!.stock[steel],
    ).toBeCloseTo(100)
    expect(world.unposted!.reduce((n, x) => n + x.quantity, 0)).toBeCloseTo(100)
  }
  expect(reversed.unposted).toEqual(w.unposted)
})

it('does not duplicate stock or inbound orders across connected warehouses', () => {
  const { w, c, d } = fixture()
  const ports = new Map<string, Float64Array>()
  const aboard = new Float64Array(products.length)
  ports.set(c.id, aboard)
  c.plant!.target[steel] = d.plant!.target[steel] = 100
  c.plant!.stock[steel] = 180
  aboard[steel] = 20
  const outstanding = groundMarket(w, [], ports, new Map())
  expect(w.unposted?.length ?? 0).toBe(0)
  expect(outstanding.get(d as Port)![steel]).toBe(0)
  expect(w.ground!.flows[d.id].curtailed[steel]).toBe(0)
  c.blockade = 'test'
  groundMarket(w, [], ports, new Map())
  expect(d.plant!.stock[steel]).toBeCloseTo(22)
  expect(c.plant!.stock[steel]).toBe(180)
})

it('competes against processing in another city of the seller without creating a sale to itself', () => {
  const { w, a, b, c, d } = fixture()
  const p = b.plant!
  a.plant!.stock[steel] = 100
  p.stock[steel] = 0
  p.inputs[steel] = 80
  p.made[25] = 20
  p.price[25] = 2000
  p.productionCost = row()
  p.productionCost[25] = 100
  groundMarket(w, [], new Map(), new Map())
  expect(a.plant!.stock[steel]).toBeCloseTo(80)
  expect(w.ground!.flows[b.id].curtailed[steel]).toBe(0)
  expect(c.plant!.stock[steel] + d.plant!.stock[steel]).toBeCloseTo(20)
  for (const leg of w.unposted!) expect(leg.buyer).not.toBe(leg.seller)
})

it('keeps slow and fast destinations separate and never counts cargo in transit as delivered', () => {
  const { w, c, d } = fixture()
  c.damage = 0.8
  groundMarket(w, [], new Map(), new Map())
  expect(d.plant!.stock[steel]).toBeCloseTo(90)
  expect(c.plant!.stock[steel]).toBe(0)
  const loads = w.ground!.transit
  expect(loads).toHaveLength(1)
  expect(loads[0].to).toBe(c.id)
  expect(loads[0].items[0].quantity).toBeCloseTo(10)
  expect(w.unposted!.reduce((n, x) => n + x.quantity, 0)).toBeCloseTo(90)
})

it('keeps a funded port in a joint bid when its first warehouse has no budget', () => {
  const { w, c, d } = fixture()
  c.merchants = -1
  const withShipping = structuredClone(w)
  const visited: string[] = []
  groundMarket(w, [], new Map(), new Map())
  groundMarket(withShipping, [], new Map(), new Map(), new Map(), (to, i) => {
    if (i === steel) visited.push(to.id)
    return 0
  })
  expect(visited).toEqual([c.id, d.id])
  expect(c.plant!.stock[steel]).toBe(0)
  expect(d.plant!.stock[steel]).toBeCloseTo(90)
  expect(withShipping.unposted).toEqual(w.unposted)
  expect(withShipping.ground).toEqual(w.ground)
})

it('compares space bids only for items with a possible flight to this surface', () => {
  const { w } = fixture()
  const local = structuredClone(w)
  groundMarket(local, [], new Map(), new Map())
  const checked: [string, number][] = []
  groundMarket(
    w,
    [],
    new Map(),
    new Map(),
    new Map(),
    () => {
      throw Error('unexpected flight')
    },
    undefined,
    (body, item) => {
      checked.push([body, item])
      return false
    },
  )
  expect(checked).toEqual([['earth', steel]])
  expect(w.unposted).toEqual(local.unposted)
  expect(w.ground).toEqual(local.ground)
})

it('rechecks pooled offers after a competing flight takes stock', () => {
  const { w, a, b, c, d } = fixture()
  groundMarket(w, [], new Map(), new Map(), new Map(), (_, i) => {
    if (i === steel) a.plant!.stock[i] = 0
    return 0
  })
  expect(w.ground!.flows[a.id].exports[steel]).toBe(0)
  expect(w.ground!.flows[b.id].exports[steel]).toBeCloseTo(65)
  expect(c.plant!.stock[steel] + d.plant!.stock[steel]).toBeCloseTo(65)
})

it('accounts for pooled industrial losses without opening an auction for the item', () => {
  const { w, c, d } = fixture()
  const item = steel + 1
  for (const site of [c, d]) {
    const p = site.plant!
    // Stocks exceed the replacement threshold, yet do not cover actual inputs.
    p.target[item] = p.inputs[item] = 100
    p.stock[item] = 75
    p.price[item] = 100
  }
  const incoming = new Float64Array(products.length)
  incoming[item] = 10
  const pending = groundMarket(w, [], new Map([[c.id, incoming]]), new Map())
  for (const site of [c, d]) {
    expect(pending.get(site as Port)![item]).toBe(0)
    expect(w.ground!.flows[site.id].curtailed[item]).toBeCloseTo(20)
    expect(w.ground!.flows[site.id].unmet[item]).toBeCloseTo(20)
  }
  expect(w.unposted!.every(deal => deal.item === steel)).toBe(true)
})

it('leaves orders for space delivery when there is no local supply', () => {
  const { w, a, b, c, d } = fixture()
  a.plant!.stock[steel] = b.plant!.stock[steel] = 0
  const pending = groundMarket(w, [], new Map(), new Map())
  for (const site of [c, d]) {
    const flow = w.ground!.flows[site.id]
    expect(pending.get(site as Port)![steel]).toBeGreaterThan(0)
    expect(flow.unmet[steel]).toBeCloseTo(flow.ordered[steel])
  }
  expect(w.unposted?.length ?? 0).toBe(0)
})

it('does not quote a seller at the surface bid ceiling and still clears a cheaper offer', () => {
  const { w, a, b, c, d } = fixture()
  a.plant!.price[steel] = c.plant!.price[steel]
  const before = a.plant!.stock[steel]
  a.plant!.target[steel] = before
  b.plant!.target[steel] = b.plant!.stock[steel]
  groundMarket(w, [], new Map(), new Map())
  expect(a.plant!.stock[steel]).toBe(before)
  expect(b.plant!.stock[steel]).toBeCloseTo(0)
  expect(c.plant!.stock[steel] + d.plant!.stock[steel]).toBeCloseTo(65)
})
