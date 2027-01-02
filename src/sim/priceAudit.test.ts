import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { entryYield } from './entry'
import { consumerIndex, consumerBreakdown } from './cpi'
import { localFreight, open, askPrice, bidPrice } from './portQuotes'
import { cooperative } from './plots'

it('keeps posted quotes in CPI at zero stock and reports quality-adjusted contributions', () => {
  const b = coldWorld(168).bases.b0
  b.plant!.consumerBase = 100
  b.plant!.stock.fill(0)
  const rows = consumerBreakdown(b)!
  expect(rows.every((x) => x.empty)).toBe(true)
  expect(rows.reduce((n, x) => n + x.points, 0)).toBeCloseTo(
    consumerIndex(b),
    9,
  )
})

it('isolates the fixed freight term from scalable entry and market quotes', () => {
  const w = coldWorld(168),
    a = w.bases.b0,
    b = w.bases.b1
  if (!open(a) || !open(b)) throw Error()
  const p = cooperative(15)
  a.plots = { 製鋼所: p }
  p.streak = 36
  const evaluate = (scale: number) => {
    p.book = scale * 100
    p.track = {
      last: 1080,
      months: 0,
      profit: 0,
      turnover: 0,
      units: p.lots[0].units,
      years: Array(3).fill(240 * scale),
    }
    a.businesses = {
      製鋼所: {
        reserves: 110 * scale,
        profit: 20 * scale,
        payroll: 11 * scale,
        revenue: 50 * scale,
        losses: 0,
        reason: '',
        state: '稼働',
        rate: 1,
      },
    }
    a.plant!.price[15] = a.plant!.unitCost![15] = scale * 10
    b.plant!.stock[15] = 0
    b.plant!.price[15] = scale * 12
    const ask = askPrice(a, 15)
    return {
      rate: entryYield(a, '製鋼所', 1080),
      spread: (bidPrice(b, 15) - ask) / scale,
      freight: localFreight(a, b, 15, ask) / scale,
    }
  }
  const normal = evaluate(1),
    large = evaluate(1000)
  expect(large.rate).toBeCloseTo(normal.rate, 10)
  expect(large.spread).toBeCloseTo(normal.spread)
  expect(large.freight).toBeLessThan(normal.freight)
})
