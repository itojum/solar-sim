import { expect, it } from 'vitest'
import { GroundIndex, screenSellers } from './groundIndex'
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
      order: { left: 10 },
      offer: { left: 10 },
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
    order.left = 0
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
  screenSellers(
    offers,
    [{ bid: 3 }, { bid: 10 + (freight + 10 * 0.008) }] as Request[],
    freight,
  )
  expect(offers).toHaveLength(3)
  expect(offers[0]).toBe(first)
  expect(offers[1]).toBe(second)
  expect(offers[2].ask).toBe(7)
})
