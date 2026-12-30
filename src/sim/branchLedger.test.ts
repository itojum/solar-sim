import { expect, it } from 'vitest'
import { BranchLedger } from './branchLedger'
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
  expect(Object.getOwnPropertyDescriptor(shop, 'profit')?.value).toBeUndefined()
  expect(book.migrated).toBe(302)
  expect(book.record(list)).toBe(group)
  shop.profit = 8
  expect(book.table.columns.profit[group.ids[0]]).toBe(8)
  expect(group.changed).toBe(book.generation)
  expect(structuredClone(shop).profit).toBe(8)
  book.begin()
  const moved = book.record([list[1]])
  book.begin()
  expect(book.migrated).toBe(302)
  expect(Object.getOwnPropertyDescriptor(shop, 'profit')?.value).toBe(8)
  const next = branch(42)
  const replacement = book.record([next])
  expect(replacement.ids[0]).toBe(group.ids[0])
  expect(shop.profit).toBe(8)
  list[1].shop.profit = 9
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
  expect(JSON.stringify(books)).toBe(saved)
  expect(ledger.table.columns.profit[group.ids[0]]).toBe(42)
  books.mill.profit++
  expect(ledger.table.columns.profit[group.ids[0]]).toBe(43)
  expect(group.changed).toBe(ledger.generation)
})
