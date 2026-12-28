import { expect, it } from 'vitest'
import { bookSale, withDealFeed } from './accounts'
import { createWorld, relationKey } from './index'

it('keeps the last 80 cross-border receipts even when a clearing is interrupted', () => {
  const w = createWorld(2026)
  const from = w.bases.b0,
    to = w.bases.b1
  w.unposted = []
  w.relations[relationKey(from.ownerId, to.ownerId)] = 95
  const sale = (n: number) => bookSale(w, from, to, 5, 1, n, 1)
  sale(1)
  expect(() =>
    withDealFeed(w, () => {
      for (let i = 2; i <= 190; i++) sale(i)
      throw new Error('interrupted')
    }),
  ).toThrow('interrupted')
  expect(w.deals).toEqual(w.unposted.slice(-80))
  sale(191)
  expect(w.unposted).toHaveLength(191)
  expect(w.deals).toEqual(w.unposted.slice(-80))
})
