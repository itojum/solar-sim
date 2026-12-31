import { expect, it } from 'vitest'
import { lotRows, priceRows } from './groundRows'

it('retains live balances and quoted prices across table growth and ranking', () => {
  const nextLot = lotRows()
  const nextPrice = priceRows()
  const first = nextLot()
  first.columns.budget[first.id] = -1
  const rows = Array.from({ length: 100 }, (_, i) => {
    const lot = nextLot()
    const price = nextPrice()
    lot.columns.left[lot.id] = i
    price.columns.unit[price.id] = 2 * i
    return { lot, price }
  }).reverse()
  expect(first.columns.budget[first.id]).toBe(-1)
  for (const { lot, price } of rows) {
    expect(lot.columns).toBe(first.columns)
    expect(price.columns.unit[price.id]).toBe(2 * lot.columns.left[lot.id])
  }
})
