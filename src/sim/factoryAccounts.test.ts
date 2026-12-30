import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { factoryLayout } from './factories'
import { hasShipment } from './factoryAccounts'
import { coldWorld } from './index'
import * as reviews from './monthlyReview'
import { consign, deliver, factoryStock } from './sales'

it('工場の売上、製品原価、給与・配当、操業判断を一括精算しても従来決算と一致する', ({
  onTestFinished,
}) => {
  const w = coldWorld(0)
  // Exercise both the legacy arrivals and newly loaded lots at real
  // dispatch ports, including those with no unsold output left on shore.
  for (const b of Object.values(w.bases)) {
    const i = factoryLayout(b).items.find((item) => item >= 6 && item < 24)
    if (i === undefined) continue
    factoryStock(b)
    consign(b, i, 2)
    deliver(b, i, 3, 2.5)
  }
  const check = structuredClone(w)
  const e = marketEngine()
  const { prepareReview } = reviews
  let reference = true
  let sales = 0,
    shipments = 0,
    profit = 0,
    payroll = 0
  const spy = vi
    .spyOn(reviews, 'prepareReview')
    .mockImplementation((...args) => {
      const plan = prepareReview(...args)
      if (!plan) return
      const { sell, profit: quote, settle } = plan.accounts
      plan.accounts.sell = (...query) => {
        if (reference) return
        const i = query[2]
        const cargo =
          query[3]?.some(({ site }) => hasShipment(site, i)) ??
          hasShipment(args[0], i)
        // A manifest may have changed after loading. The sparse link
        // must reject it without discharging this cargo or another port.
        if (cargo && !shipments) {
          const port =
            query[3]?.find(({ site }) => hasShipment(site, i))?.site ?? args[0]
          const ledger = port.enterpriseStock!
          const before = ledger.loaded![i]
          const landed = ledger.landed![i]
          ledger.loaded![i] += 1
          expect(sell(...query)).toBeUndefined()
          expect(ledger.landed![i]).toBe(landed)
          ledger.loaded![i] = before
        }
        const row = sell(...query)
        if (row) {
          sales++
          if (cargo) shipments++
        }
        return row
      }
      plan.accounts.profit = (...query) => {
        if (reference) return
        const amount = quote(...query)
        if (amount !== undefined) profit++
        return amount
      }
      plan.accounts.settle = (...query) => {
        if (reference) return false
        const business = query[2].business
        const opening = business.reserves
        const paid = settle(...query)
        if (paid) payroll++
        else expect(business.reserves).toBe(opening)
        return paid
      }
      return plan
    })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    spy.mockRestore()
  })
  productionMonth(check)
  reference = false
  productionMonth(w)
  expect(e.production.runs).toBe(2)
  expect(sales).toBeGreaterThan(0)
  expect(shipments).toBeGreaterThan(0)
  expect(profit).toBeGreaterThan(0)
  expect(payroll).toBeGreaterThan(0)
  expect(JSON.stringify(w.bases) === JSON.stringify(check.bases)).toBe(true)
  expect(w.hearings).toEqual(check.hearings)
})
