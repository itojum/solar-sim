import { lot } from './groundRows.fixture'
import { openBank } from './credit'
import type { Faction } from './types'
import { expect, it } from 'vitest'
import { GroundIndex, deliveredFloor, noSpotFunds, screenSellers, SpotFunding, invalidateFunds } from './groundIndex'
import type { Agreement } from './agreements'
import type { Depot, Request, Supply } from './ground'

function entry(from: string, to: string, start: number, item = 1) {
  return {
    agreement: { from, to, start, item } as Agreement,
    groundId: undefined as number | undefined,
  }
}
function market(names: string[]) {
  const nodes = new Map<string, Depot>()
  for (const name of names)
    nodes.set(name, {
      b: { id: name, bodyId: 'earth' },
      order: lot(10),
      offer: lot(10),
    } as Depot)
  return nodes
}

it('retains item precedence through growth, late additions and recycled IDs', () => {
  const index = new GroundIndex(3)
  const rows = Array.from({ length: 133 }, (_, j) =>
    entry('s' + j, 'b', j % 4, 1 + (j % 2)),
  )
  const nodes = market(['b', ...rows.map((r) => r.agreement.from)])
  const check = (due: ReturnType<typeof entry>[]) => {
    index.begin()
    due.forEach((r, i) => index.mark(r, i))
    const ports = index.resolve(nodes)
    for (const item of [0, 1, 2]) {
      const seen: Agreement[] = []
      index.visit(item, ports, (_, a) => seen.push(a))
      const expected = due
        .map((r) => r.agreement)
        .filter((a) => a.item === item)
      expected.sort(
        (a, b) =>
          a.start - b.start || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0),
      )
      expect(seen).toEqual(expected)
    }
  }
  check(rows)
  const id = rows[0].groundId
  index.retire(rows.shift()!)
  check(rows.slice(0, 50))
  const early = entry('s0', 'b', -1, 2)
  check([...rows, early])
  expect(early.groundId).toBe(id)
  expect(early.agreement).not.toHaveProperty('groundId')
  check([])
})

it('resolves live depots once and observes order exhaustion and delayed deliveries', () => {
  const index = new GroundIndex(2)
  const rows = [entry('s', 'b2', 0), entry('s', 'b10', 0), entry('s2', 'b2', 0)]
  index.begin()
  rows.forEach((r, i) => index.mark(r, i))
  const nodes = market(['s', 's2', 'b2', 'b10'])
  const ports = index.resolve(nodes)
  const filled: string[] = []
  index.visit(1, ports, (_, a, _source, order) => {
    filled.push(a.to)
    order.columns.left[order.id] = 0
  })
  expect(filled).toEqual(['b10', 'b2'])
  index.begin()
  index.mark(rows[1], 0)
  const next = market(['s', 'b2', 'b10'])
  const seen: Agreement[] = []
  index.visit(1, index.resolve(next), (_, a) => seen.push(a))
  expect(seen).toEqual([rows[1].agreement])
  next.delete('s')
  index.visit(1, index.resolve(next), (_, a) => seen.push(a))
  expect(seen).toHaveLength(1)
})

it('screens spot sellers at the exact freight boundary without reordering equal asks', () => {
  const first = { ask: 1 } as Supply
  const second = { ask: 1 } as Supply
  const offers = [
    { ask: 10 },
    first,
    { ask: 11 },
    second,
    { ask: 7 },
  ] as Supply[]
  const freight = 0.4
  for (const offer of offers) offer.floor = deliveredFloor(offer.ask, freight)
  screenSellers(
    offers,
    [{ bid: 3 }, { bid: 10 + (freight + 10 * 0.008) }] as Request[],
  )
  expect(offers).toHaveLength(3)
  expect(offers[0]).toBe(first)
  expect(offers[1]).toBe(second)
  expect(offers[2].ask).toBe(7)
})

it('skips only nonpositive-budget spot lots covered by the current funding quote', () => {
  const order = {
    depot: { closed: false },
    ...lot(8, 0, 10, 3),
  } as Request
  const supply = lot(5) as Supply
  expect(noSpotFunds(order, supply, 2, 3)).toBe(true)
  expect(noSpotFunds(order, supply, 2, 4)).toBe(false)
  expect(noSpotFunds(order, supply, 2.01, 3)).toBe(false)
  // Ordinary spending is clamped at zero. A quote that has expired
  // or leaves room for supplemental credit still needs settlement.
  order.columns.budget[order.id] = -Number.EPSILON
  expect(noSpotFunds(order, supply, 2, 3)).toBe(true)
  expect(noSpotFunds(order, supply, 2, 4)).toBe(false)
  expect(noSpotFunds(order, supply, 2.01, 3)).toBe(false)
  order.columns.left[order.id] = 2
  expect(noSpotFunds(order, supply, 4, 3)).toBe(true)
  order.columns.budget[order.id] = 1
  expect(noSpotFunds(order, supply, 4, 3)).toBe(false)
  order.columns.budget[order.id] = 0
  order.depot.closed = true
  expect(noSpotFunds(order, supply, 4, 3)).toBe(false)
})

it('keeps unrelated spot quotes but expires both desks and all ports sharing their banks', () => {
  const clearing = new SpotFunding()
  const bank = openBank()
  const buyer = clearing.forOwner({ bank } as Faction)
  const otherOwner = clearing.forOwner({ bank } as Faction)
  const seller = clearing.forOwner({ bank: openBank() } as Faction)
  const independent = clearing.forOwner({ bank: openBank() } as Faction)
  const order = {
    depot: { closed: false }, ...lot(5, 0, 10, 0),
  } as Request
  const supply = lot(5) as Supply
  const covered = (revision: number) => noSpotFunds(order, supply, 2, revision)
  expect(covered(buyer.revision)).toBe(true)
  invalidateFunds(buyer, seller)
  expect(covered(otherOwner.revision)).toBe(false)
  expect(covered(seller.revision)).toBe(false)
  expect(covered(independent.revision)).toBe(true)
  invalidateFunds(otherOwner, buyer)
  expect(buyer.revision).toBe(2)
  expect(new SpotFunding().forOwner({ bank } as Faction).revision).toBe(0)
})

it('keeps cash-only owners separate and rejects recycled orders', () => {
  const clearing = new SpotFunding()
  const owner = {} as Faction
  const first = clearing.forOwner(owner)
  const second = clearing.forOwner({} as Faction)
  invalidateFunds(first, first)
  expect(clearing.forOwner(owner).revision).toBe(1)
  expect(second.revision).toBe(0)
  const order = {
    depot: { closed: false }, ...lot(5, 0, 10),
  } as Request
  expect(noSpotFunds(order, lot(5) as Supply, 2, second.revision)).toBe(false)
})

it('keeps contractual precedence in a sparse round and ignores retired and repeated IDs', () => {
  const index = new GroundIndex(2)
  const rows = Array.from({ length: 64 }, (_, i) => entry('s' + i, 'b', i % 2))
  const nodes = market(['b', ...rows.map(r => r.agreement.from)])
  index.begin()
  rows.forEach((r, i) => index.mark(r, i))
  index.resolve(nodes)
  index.begin()
  for (const i of [7, 4, 2, 6, 4, 1]) index.mark(rows[i], i)
  index.retire(rows[2])
  const seen: string[] = []
  index.visit(1, index.resolve(nodes), (_, a) => seen.push(a.from))
  expect(seen).toEqual(['s4', 's6', 's1', 's7'])
  index.begin()
  const replacement = entry('new', 'b', 0)
  nodes.set('new', market(['new']).get('new')!)
  index.mark(replacement, 65)
  index.visit(1, index.resolve(nodes), (_, a) => seen.push(a.from))
  expect(seen.at(-1)).toBe('new')
  expect(seen).toHaveLength(5)
})

it('merges active buyers in contract order across mask words and recycled IDs', () => {
  const index = new GroundIndex(2)
  const rows = Array.from({ length: 97 }, (_, i) => entry('s', 'b' + (i % 3), i))
  const nodes = market(['s', 'b0', 'b1', 'b2'])
  const visit = (active: string[]) => {
    index.begin()
    rows.forEach((r, i) => index.mark(r, i))
    const open = new Map(nodes)
    for (const name of nodes.keys()) if (name !== 's' && !active.includes(name)) open.delete(name)
    const seen: number[] = []
    index.visit(1, index.resolve(open), (_, a) => seen.push(a.start))
    expect(seen).toEqual(rows.filter(r => active.includes(r.agreement.to))
      .map(r => r.agreement.start).sort((a, b) => a - b))
  }
  visit(['b0', 'b1'])
  visit([])
  visit(['b2'])
  rows.push(entry('s', 'b0', 98))
  visit(['b0'])
  index.retire(rows.splice(31, 1)[0])
  visit(['b0', 'b2'])
  rows.push(entry('s', 'b2', -1))
  visit(['b1', 'b2'])
})
