import { expect, it } from 'vitest'
import { START_DAY } from './core'
import { createWorld, step } from './index'
import { consumedFrom, traceOrigins } from './origins'
import type { World } from './types'

const item = 21
function trio() {
  const w = createWorld(2026),
    [a, b, c] = Object.values(w.bases).filter(
      (x, i, all) => all.findIndex((y) => y.ownerId === x.ownerId) === i,
    )
  for (const x of Object.values(w.bases)) {
    delete x.plant!.origins
    x.plant!.stock[item] = x.plant!.made[item] = x.plant!.used[item] = 0
  }
  w.unposted = []
  traceOrigins(w)
  return { w, a, b, c }
}
const sale = (w: World, from: string, to: string, quantity: number) => {
  const deal = {
    from,
    to,
    item,
    quantity,
    seller: w.bases[from].ownerId,
    buyer: w.bases[to].ownerId,
  }
  w.unposted!.push(deal as NonNullable<World['unposted']>[number])
}
const split = (w: World, id: string) => {
  const { rows, unknown } = consumedFrom(w, [w.bases[id]], item)
  return { of: rows.map((r) => [r.f.id, Number(r.share.toFixed(3))]), unknown }
}

it('splits consumption by the country that made the goods, not the one that sold them', () => {
  const { w, a, b, c } = trio()
  // A makes the goods and B buys them.
  a.plant!.made[item] = 100
  b.plant!.stock[item] = 60
  sale(w, a.id, b.id, 60)
  traceOrigins(w)
  // B adds 20 of its own to the 60 and sells to C, which makes 20 itself.
  w.unposted = []
  a.plant!.made[item] = 0
  b.plant!.made[item] = 20
  c.plant!.made[item] = 20
  c.plant!.used[item] = 50
  sale(w, b.id, c.id, 60)
  traceOrigins(w)
  expect(split(w, c.id)).toEqual({
    of: [
      [a.ownerId, 0.563],
      [c.ownerId, 0.25],
      [b.ownerId, 0.188],
    ],
    unknown: 0,
  })
  const via = () =>
    consumedFrom(w, [w.bases[c.id]], item).rows.map((r) =>
      r.via.map((v) => [v.f.id, Number(v.qty.toFixed(1))]),
    )
  // All of A's goods came through B. B's own and C's own did not.
  expect(via()).toEqual([[[b.ownerId, 28.1]], [], []])
  // C sells some of them back to A, which sees its own goods through C.
  w.unposted = []
  b.plant!.made[item] = c.plant!.made[item] = 0
  a.plant!.used[item] = 10
  sale(w, c.id, a.id, 40)
  traceOrigins(w)
  const own = consumedFrom(w, [w.bases[a.id]], item).rows.find(
    (r) => r.f.id === a.ownerId,
  )!
  expect(own.via.map((v) => v.f.id)).toEqual([c.ownerId])
  // After a merger the successor is shown as the producer.
  w.factions[a.ownerId].mergedInto = c.ownerId
  expect(split(w, c.id).of[0]).toEqual([c.ownerId, 0.813])
})

it('keeps outbound origins separate from same-period arrivals at an empty store', () => {
  const { w, a, b, c } = trio()
  c.ownerId = b.ownerId
  a.plant!.made[item] = 10
  b.plant!.origins!.mix[item] = { [c.ownerId]: 1 }
  sale(w, a.id, b.id, 10)
  sale(w, b.id, c.id, 5)
  traceOrigins(w)
  const received = { [a.ownerId]: 1 }
  expect(b.plant!.origins!.mix[item]).toEqual(received)
  expect(c.plant!.origins!.mix[item]).toEqual({ [b.ownerId]: 1 })

  // With stock on hand, an outbound domestic shipment must also see a snapshot.
  w.unposted = []
  b.plant!.made[item] = 5
  sale(w, a.id, b.id, 10)
  sale(w, b.id, c.id, 5)
  traceOrigins(w)
  expect(b.plant!.origins!.mix[item]).toEqual({
    [b.ownerId]: 0.3333,
    [a.ownerId]: 0.6667,
  })
  expect(c.plant!.origins!.mix[item]).toEqual({ [b.ownerId]: 1 })
})

it('reports stock from before the record as unknown', () => {
  const { w, a } = trio()
  delete a.plant!.origins
  a.plant!.stock[item] = 90
  a.plant!.used[item] = 40
  a.plant!.made[item] = 30
  traceOrigins(w)
  const { total, unknown, rows } = consumedFrom(w, [a], item)
  expect(total).toBe(40)
  expect(rows[0].f.id).toBe(a.ownerId)
  expect(rows[0].qty + unknown).toBeCloseTo(40)
  expect(unknown / total).toBeCloseTo(100 / 130, 3)
})

it('keeps the record through a save, resumes without one and leaves history alone', () => {
  const w = createWorld(77)
  for (let d = 0; d < 65; d++) step(w)
  const loaded = JSON.parse(JSON.stringify(w)) as World
  const old = JSON.parse(JSON.stringify(w)) as World
  for (const b of Object.values(old.bases)) delete b.plant?.origins
  for (let d = 0; d < 60; d++) for (const x of [w, loaded, old]) step(x)
  expect(JSON.parse(JSON.stringify(loaded))).toEqual(
    JSON.parse(JSON.stringify(w)),
  )
  expect(Object.values(old.bases).some((b) => b.plant?.origins)).toBe(true)
  // A legacy save cannot reconstruct the origin mix of opening stock.
  // Newly loaded cargo carries that same statistical uncertainty.
  for (const x of [w, old]) {
    for (const b of Object.values(x.bases)) delete b.plant?.origins
    for (const ship of Object.values(x.ships)) delete ship.contract?.origins
  }
  expect(JSON.parse(JSON.stringify(old))).toEqual(JSON.parse(JSON.stringify(w)))
})

it('drops tiny shares only after combining lots and leaves the opening record intact', () => {
  const { w, a, b, c } = trio()
  const record = a.plant!.origins!
  record.stock[item] = 9992
  record.mix[item] = { [a.ownerId]: 1 }
  b.plant!.made[item] = 5
  c.plant!.made[item] = 3
  sale(w, c.id, a.id, 3)
  sale(w, b.id, a.id, 2)
  sale(w, b.id, a.id, 3)
  traceOrigins(w)
  expect(a.plant!.origins!.mix[item]).toEqual({
    [a.ownerId]: 0.9992,
    [b.ownerId]: 0.0005,
  })
  expect(record.mix[item]).toEqual({ [a.ownerId]: 1 })
})

it('combines lots from different intermediaries at the last border', () => {
  const { w, a, b, c } = trio()
  sale(w, b.id, c.id, 40)
  const shipment = {
    [a.ownerId]: 0.2,
    [a.ownerId + '>' + c.ownerId]: 0.5,
    [b.ownerId + '>' + a.ownerId]: 0.3,
  }
  w.unposted![0].origins = shipment
  c.plant!.made[item] = 10
  traceOrigins(w)
  expect(c.plant!.origins!.mix[item]).toEqual({
    [c.ownerId]: 0.2,
    [a.ownerId + '>' + b.ownerId]: 0.56,
    [b.ownerId]: 0.24,
  })
  expect(shipment[a.ownerId]).toBe(0.2)
})

it('discards the receiving copy on the next closing without changing saved lots', () => {
  const { w, a, b, c } = trio()
  const p = a.plant!
  p.origins!.stock[item] = p.stock[item] = 10
  p.origins!.mix[item] = { [a.ownerId]: 1 }
  b.plant!.made[item] = c.plant!.made[item] = 10
  sale(w, b.id, a.id, 10)
  sale(w, c.id, a.id, 20)
  traceOrigins(w)
  const first = p.origins!.mix[item]
  expect(first).toEqual({
    [a.ownerId]: 0.25,
    [b.ownerId]: 0.25,
    [c.ownerId]: 0.5,
  })
  w.unposted = []
  p.made[item] = 10
  traceOrigins(w)
  expect(p.origins!.mix[item]).toEqual({
    [a.ownerId]: 0.625,
    [b.ownerId]: 0.125,
    [c.ownerId]: 0.25,
  })
  expect(first[a.ownerId]).toBe(0.25)
})

it('keeps exact rounded prefixes and drops tiny origins even without shipments', () => {
  const { w, a, b, c } = trio()
  const p = a.plant!
  p.origins!.stock[item] = p.stock[item] = 10000
  const prior = {
    [a.ownerId]: 0.5,
    [b.ownerId]: 0.4999,
    [c.ownerId]: 0.0001,
  }
  p.origins!.mix[item] = prior
  traceOrigins(w)
  expect(p.origins!.mix[item]).toEqual({
    [a.ownerId]: 0.5,
    [b.ownerId]: 0.4999,
  })
  expect(prior[c.ownerId]).toBe(0.0001)
  const stable = { [a.ownerId]: 0.5, [b.ownerId]: 0.5 }
  p.origins!.mix[item] = stable
  traceOrigins(w)
  expect(p.origins!.mix[item]).toBe(stable)
  p.made[item] = 10000
  traceOrigins(w)
  expect(p.origins!.mix[item]).toEqual({ [a.ownerId]: 0.75, [b.ownerId]: 0.25 })
  expect(stable[a.ownerId]).toBe(0.5)
})

it('updates a share of the ports per closing and weighs the month as the whole interval', () => {
  const { w, a, b } = trio()
  const serial = Number(b.id.slice(1))
  const month = () => Math.round((w.day - START_DAY) / 30)
  while ((month() + serial) % 3 !== 1) w.day += 30
  a.plant!.origins!.mix[item] = { [a.ownerId]: 1 }
  b.plant!.origins!.stock[item] = 30
  b.plant!.origins!.mix[item] = { [b.ownerId]: 1 }
  const before = b.plant!.origins
  sale(w, a.id, b.id, 10)
  for (let i = 0; i < 2; i++) {
    traceOrigins(w, 3)
    expect(b.plant!.origins).toBe(before)
    w.day += 30
  }
  traceOrigins(w, 3)
  // 30 on hand from B and three months of 10 from A.
  expect(b.plant!.origins!.mix[item]).toEqual({
    [b.ownerId]: 0.5,
    [a.ownerId]: 0.5,
  })
  // A new port does not wait for its turn.
  w.day += 30
  delete b.plant!.origins
  traceOrigins(w, 3)
  expect(b.plant!.origins).toBeDefined()
})
