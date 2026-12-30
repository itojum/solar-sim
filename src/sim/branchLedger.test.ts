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
  expect(Object.getOwnPropertyDescriptor(shop, 'profit')?.value).toBeUndefined()
  book.record(Array.from({ length: 300 }, (_, i) => branch(i)))
  expect(JSON.stringify(shop)).toBe(original)
  expect(book.migrated).toBe(302)
  book.begin()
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
