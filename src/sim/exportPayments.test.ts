import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { settleMerchants } from './invoices'
import { dropUnpaidExports } from './migrate'
import { sellOutput } from './sales'

const steel = 15
function port() {
  const w = createWorld(2026)
  for (let i = 0; i < 31; i++) step(w)
  const b = w.bases.b0,
    p = b.plant!
  p.used.fill(0)
  p.made.fill(0)
  p.spoiled?.fill(0)
  p.unpaid?.fill(0)
  p.salePrice![steel] = 10
  p.ownSales = b.merchants = b.dividends = 0
  b.enterpriseStock!.shipped.fill(0)
  b.enterpriseStock!.quantity.fill(0)
  b.enterpriseStock!.value.fill(0)
  return { w, b, p, ledger: b.enterpriseStock! }
}
it('pays the merchants once for exports that no local firm makes', () => {
  const { w, b, ledger } = port()
  const f = w.factions[b.ownerId]
  ledger.shipped[steel] = 100
  settleMerchants(b, f)
  expect(b.dividends).toBe(1000)
  settleMerchants(b, f)
  expect(b.dividends).toBe(1000)
  // The proceeds first repay what the merchants advanced for imports.
  b.merchants = -400
  ledger.shipped[steel] = 100
  settleMerchants(b, f)
  expect(b.dividends).toBe(1600)
  expect(b.merchants).toBe(0)
})
it('splits an export between the maker and the merchants by what each owned', () => {
  const { w, b, p, ledger } = port()
  const f = w.factions[b.ownerId]
  ledger.quantity[steel] = 30
  ledger.value[steel] = 150
  ledger.shipped[steel] = 100
  p.used[steel] = 5
  p.stock[steel] = 1000
  const revenue = sellOutput(b, '製鋼所', [steel]).revenue
  settleMerchants(b, f)
  expect(revenue).toBe(300)
  // 100 shipped and 5 used at 10 each, 30 of them the maker's.
  expect(revenue + b.dividends!).toBe(1050)
})
it('drops the backlog of an older save once', () => {
  const { w, b, ledger } = port()
  delete w.exportsPaid
  delete b.businesses!.製鋼所
  ledger.shipped[steel] = 1e9
  dropUnpaidExports(w)
  expect(ledger.shipped[steel]).toBe(0)
  ledger.shipped[steel] = 5
  dropUnpaidExports(w)
  expect(ledger.shipped[steel]).toBe(5)
})

it('includes paid cargo without a new loading and clears sparse entries after settlement', () => {
  const { w, b, p, ledger } = port()
  const f = w.factions[b.ownerId]
  ledger.loaded = Array(40).fill(0)
  ledger.landed = Array(40).fill(0)
  ledger.paid = Array(40).fill(0)
  ledger.shipped[steel] = 1
  ledger.shipped[39] = 3
  ledger.paid![39] = 5
  p.salePrice![39] = 4
  settleMerchants(b, f)
  expect(b.dividends).toBe(42)
  expect(ledger.shipped[39]).toBe(0)
  expect(ledger.paid![39]).toBe(0)
  settleMerchants(b, f)
  expect(b.dividends).toBe(42)
})
