import { expect, it } from 'vitest'
import { alternative, createWorld, receipts, pay } from '../../scripts/probe216'
import { relationKey } from './core'
import type { Agreement } from './agreements'
import type { Budget } from './budget'
import type { Deal } from './accounts'
it('uses an alternate proven supplier, charges dues, reimburses real receipts and exits after three misses', () => {
  const w = createWorld(0, 'trial')
  const [a, b, c] = Object.values(w.factions)
  const x = w.bases[a.capitalId],
    y = w.bases[b.capitalId]
  a.bilateral = { [b.id]: 100, [c.id]: 500 }
  w.relations[relationKey(a.id, b.id)] = 5
  for (const f of [a, b])
    f.budget = { revenue: 1200, reserves: 500, spending: 120 } as Budget
  w.agreements = {
    only: {
      buyer: a.id,
      seller: b.id,
      from: y.id,
      to: x.id,
      item: 1,
      delivered: 10,
      state: '有効',
      expires: w.day + 100,
    } as Agreement,
  }
  y.blockade = 'f9'
  expect(alternative(w, a, c.id)).toBe(false)
  y.blockade = undefined
  expect(alternative(w, a, c.id)).toBe(true)
  expect(w.supportStudy![a.id].source).toBe(b.id)
  w.unposted = [
    { buyer: a.id, seller: b.id, quantity: 1, item: 1, value: 10 } as Deal,
  ]
  receipts(w)
  expect(a.budget!.reserves).toBeCloseTo(500.49)
  expect(a.budget!.reserves + b.budget!.reserves).toBeCloseTo(1000)
  w.unposted = []
  for (let i = 0; i < 3; i++) receipts(w)
  expect(w.supportStudy![a.id]).toBeUndefined()
  b.budget!.reserves = 10
  expect(pay(b, a, 0.01)).toBe(false)
})
