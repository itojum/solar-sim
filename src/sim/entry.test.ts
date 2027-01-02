import { expect, it } from 'vitest'
import { cooperative } from './plots'
import { trackEntry, entryYield, sustainedSales } from './entry'
import { coldWorld } from './index'
it('rejects a one-period windfall, protects six payrolls and resets after a gap', () => {
  const b = coldWorld(0).bases.b0,
    p = cooperative(15)
  b.plots = { 製鋼所: p }
  b.businesses = {
    製鋼所: {
      reserves: 90,
      profit: 20,
      capacity: 100,
      payroll: 11,
      revenue: 50,
      losses: 0,
      reason: '',
      state: '稼働',
      rate: 1,
    },
  }
  p.book = 100
  p.lots[0].result = 20
  for (let i = 1; i <= 36; i++) {
    p.streak = i
    trackEntry(p, i * 30)
    expect(entryYield(b, '製鋼所', i * 30)).toBe(0)
  }
  b.businesses.製鋼所.reserves = 110
  expect(entryYield(b, '製鋼所', 1080)).toBeGreaterThan(0)
  trackEntry(p, 1140)
  expect(entryYield(b, '製鋼所', 1140)).toBe(0)
})

it('requires sustained turnover across all three completed blocks', () => {
  const p = cooperative(15)
  for (let i = 1; i <= 48; i++) {
    p.streak = i
    p.lots[0].sales = i <= 12 ? 8 : 100
    trackEntry(p, i * 30)
    if (i === 24) expect(sustainedSales(p, 8)).toBe(true)
    if (i === 36) expect(sustainedSales(p, 9)).toBe(false)
  }
  expect(sustainedSales(p, 100)).toBe(true)
  p.lots[0].sales = 5
  expect(sustainedSales(p, 9)).toBe(false)
  trackEntry(p, 1500)
  expect(sustainedSales(p, 1)).toBe(false)
})
