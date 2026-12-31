import { layOutBusiness } from './shapes'
import * as branchFacts from './branchFacts'
import { expect, it } from 'vitest'
import { BranchLedger, branchRow, exportShop } from './branchLedger'
import type { Branch } from './firmBranches'
import type { Business } from './types'

function branch(profit: number) {
  return {
    shop: { profit, losses: 0, revenue: undefined } as Business,
  } as Branch
}

it('keeps one copy as the table grows, moves branches and reuses retired rows', () => {
  const book = new BranchLedger()
  const list = [branch(5), branch(-2)]
  const group = book.record(list)
  const shop = list[0].shop
  const original = JSON.stringify(shop)

  book.record(Array.from({ length: 300 }, (_, i) => branch(i)))
  expect(JSON.stringify(shop)).toBe(original)
  book.begin()
  expect(Object.getOwnPropertyDescriptor(shop, 'profit')).toMatchObject({
    value: undefined,
    writable: true,
  })
  expect(book.migrated).toBe(302)
  expect(book.record(list)).toBe(group)
  branchFacts.setProfit(shop, 8)
  expect(book.table.columns.profit[group.ids[0]]).toBe(8)
  expect(group.changed).toBe(book.generation)
  const output = exportShop(shop)
  expect(branchRow(output)).toBeUndefined()
  expect(structuredClone(output).profit).toBe(8)
  book.begin()
  const moved = book.record([list[1]])
  book.begin()
  expect(book.migrated).toBe(302)
  expect(Object.getOwnPropertyDescriptor(shop, 'profit')?.value).toBe(8)
  const next = branch(42)
  const replacement = book.record([next])
  expect(replacement.ids[0]).toBe(group.ids[0])
  expect(shop.profit).toBe(8)
  branchFacts.setProfit(list[1].shop, 9)
  expect(book.table.columns.profit[moved.ids[0]]).toBe(9)
  expect(moved.changed).toBe(book.generation)
})

it('installs one view in both the site and the register after final payments', () => {
  const ledger = new BranchLedger()
  const part = branch(1)
  const books = { mill: part.shop }
  Object.assign(part, { name: 'mill', site: { businesses: books } })
  const list = [part]
  const group = ledger.record(list)
  books.mill.profit = 42
  const saved = JSON.stringify(books)
  ledger.begin()
  expect(part.shop).toBe(books.mill)
  expect(JSON.stringify({ mill: exportShop(books.mill) })).toBe(saved)
  expect(ledger.table.columns.profit[group.ids[0]]).toBe(42)
  branchFacts.setProfit(books.mill, branchFacts.profit(books.mill) + 1)
  expect(ledger.table.columns.profit[group.ids[0]]).toBe(43)
  expect(group.changed).toBe(ledger.generation)
})

it('preserves the ordinary workplace layout through structured clone', () => {
  const shop = layOutBusiness()
  expect(structuredClone(shop)).toStrictEqual(shop)
  expect(JSON.stringify(shop)).not.toContain('regionalRow')
})

it('reads canonical columns without carrying absent fields between shops', () => {
  const book = new BranchLedger()
  const a = branch(4),
    b = branch(-2)
  Object.assign(a.shop, {
    revenue: 0,
    cost: 1,
    capacity: 20,
    earningsTrend: 0,
    turnoverTrend: 5,
  })
  expect(branchFacts.revenue(a.shop)).toBe(0)
  book.record([a, b])
  book.begin()
  const first = branchRow(a.shop)!
  const second = branchRow(b.shop)!
  expect(first.columns).toBe(second.columns)
  expect(branchFacts.revenueAt(first)).toBe(0)
  expect(branchFacts.costAt(first)).toBe(1)
  expect(branchFacts.capacityAt(first)).toBe(20)
  expect(branchFacts.earningsTrendAt(first)).toBe(0)
  expect(branchFacts.turnoverTrendAt(first)).toBe(5)
  expect(second.columns.profit[second.id]).toBe(-2)
  expect(branchFacts.revenueAt(second)).toBeUndefined()
  expect(branchFacts.costAt(second)).toBeUndefined()
  expect(branchFacts.capacityAt(second)).toBeUndefined()
  expect(branchFacts.earningsTrendAt(second)).toBeUndefined()
  expect(branchFacts.turnoverTrendAt(second)).toBeUndefined()
})

it('posts grouped changes to the canonical row, invalidating only changed results', () => {
  const book = new BranchLedger()
  const a = branch(12)
  Object.assign(a.shop, { capacity: 5, revenue: 0, earningsTrend: 0 })
  const plain = { ...a.shop }
  const group = book.record([a])
  book.begin()
  const before = group.changed
  expect(branchFacts.postRevenue(a.shop, 0)).toBe(5)
  expect(group.changed).toBe(before)
  for (const shop of [a.shop, plain]) {
    expect(branchFacts.chargeClient(shop, 2, true)).toBe(12)
    expect(branchFacts.updateTrends(shop)).toBe(10)
  }
  expect(group.changed).toBe(book.generation)
  expect(exportShop(a.shop)).toEqual(plain)
  expect(plain).toMatchObject({
    profit: 10,
    cost: 2,
    turnoverTrend: 0,
    earningsTrend: -0.3 * 0.85 + 10 * 0.15,
  })
  expect(a.shop.cost).toBeUndefined()
})

it('keeps a firm across a rebuilt register only for identical ordered workplaces', () => {
  const book = new BranchLedger()
  const a = branch(1), b = branch(2)
  const old = [a, b]
  const group = book.record(old)
  book.begin()
  expect(book.previous([a])).toBeUndefined()
  expect(book.previous([b, a])).toBeUndefined()
  expect(book.previous([a, branch(2)])).toBeUndefined()
  expect(book.previous([a, { ...b, site: {} as Branch['site'] }])).toBeUndefined()
  const next = [{ ...a }, { ...b }]
  expect(book.previous(next)).toBe(group)
  expect(book.record(next)).toBe(group)
  book.begin()
  expect(book.migrated).toBe(2)
  book.begin()
  expect(branchRow(a.shop)).toBeUndefined()
  expect(branchRow(b.shop)).toBeUndefined()
})

it('invalidates billed groups once and keeps missing and zero facts distinct', () => {
  const ledger = new BranchLedger()
  const first = branch(9)
  const second = branch(2)
  Object.assign(first.shop, { cost: 0, capacity: 8, revenue: 0, earningsTrend: 4 })
  const clean = ledger.record([first])
  const missing = ledger.record([second])
  ledger.begin()
  expect(branchFacts.profit(first.shop)).toBe(9)
  expect(branchFacts.revenue(first.shop)).toBe(0)
  expect(branchFacts.capacity(first.shop)).toBe(8)
  expect(branchFacts.profit(second.shop)).toBe(2)
  expect(branchFacts.revenue(second.shop)).toBeUndefined()
  expect(branchFacts.capacity(second.shop)).toBeUndefined()
  branchFacts.chargeClient(first.shop, 0, true)
  expect(clean.changed).not.toBe(ledger.generation)
  branchFacts.chargeClient(second.shop, 0, false)
  expect(missing.changed).toBe(ledger.generation)
  expect(branchFacts.cost(second.shop)).toBe(0)
  for (const amount of [1, 2]) branchFacts.chargeClient(first.shop, amount, true)
  expect(clean.changed).toBe(ledger.generation)
  expect(branchFacts.profit(first.shop)).toBe(6)
  expect(branchFacts.cost(first.shop)).toBe(3)
  expect(branchFacts.earningsTrend(first.shop)).toBeCloseTo(3.55)
})

it('retargets bound and pending rows together when a live ledger grows', () => {
  const book = new BranchLedger()
  const first = [branch(3)]
  book.record(first)
  const original = book.begin()
  book.record(first)
  const added = Array.from({ length: 512 }, (_, i) => branch(i))
  book.record(added)
  branchFacts.setProfit(first[0].shop, 7)
  const grown = book.begin()
  expect(grown.buffer).not.toBe(original.buffer)
  for (const entry of [first[0], added[0], added[511]])
    expect(branchRow(entry.shop)!.columns.profit.buffer).toBe(grown.buffer)
  expect(exportShop(first[0].shop).profit).toBe(7)
  expect(exportShop(added[511].shop).profit).toBe(511)
})

it('retires missing groups even when another group is recorded twice', () => {
  const ledger = new BranchLedger()
  const kept = [branch(2)]
  const retired = [branch(1)]
  ledger.record(kept)
  ledger.record(retired)
  ledger.begin()
  const rebuilt = [{ ...kept[0] }]
  expect(ledger.previous(rebuilt)).toBeDefined()
  ledger.record(rebuilt)
  ledger.record(rebuilt)
  ledger.begin()
  expect(branchRow(kept[0].shop)).toBeDefined()
  expect(branchRow(retired[0].shop)).toBeUndefined()
  expect(retired[0].shop.profit).toBe(1)
})

it('invalidates both trends together only on a change, including absent to zero', () => {
  const ledger = new BranchLedger()
  const shop = branch(0).shop
  const list = [{ shop } as Branch]
  const group = ledger.record(list)
  ledger.begin()
  branchFacts.updateTrends(shop)
  expect(group.changed).toBe(ledger.generation)
  expect(branchFacts.earningsTrend(shop)).toBe(0)
  expect(branchFacts.turnoverTrend(shop)).toBe(0)
  ledger.record(list)
  branchFacts.setRevenue(shop, 10)
  ledger.begin()
  branchFacts.updateTrends(shop)
  expect(group.changed).toBe(ledger.generation)
  expect(branchFacts.turnoverTrend(shop)).toBe(1.5)
  ledger.record(list)
  branchFacts.setRevenue(shop, 0)
  branchFacts.setTurnoverTrend(shop, 0)
  ledger.begin()
  branchFacts.updateTrends(shop)
  expect(group.changed).not.toBe(ledger.generation)
})
