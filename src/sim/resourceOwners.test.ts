import { it, expect } from 'vitest'
import { closePlots } from './plots'
import { workshop } from './ownerStock'
import { coldWorld } from './index'
it('keeps food and resource processing on separate ledgers', () => {
  const w = coldWorld(0),
    b = w.bases.b0
  b.factories = ['酸素プラント']
  b.businesses = {}
  for (const name of ['農場', '酸素プラント'])
    b.businesses[name] = {
      state: '稼働',
      reason: '',
      rate: 1,
      capacity: 10,
      profit: 1,
      losses: 0,
      reserves: 1,
    }
  closePlots(w)
  expect(workshop(b, 3)?.item).toBe(3)
  expect(workshop(b, 5)?.item).toBe(5)
  expect(workshop(b, 3)).not.toBe(workshop(b, 5))
})
