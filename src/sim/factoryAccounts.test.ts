import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { coldWorld } from './index'
import * as reviews from './monthlyReview'

it('工場の売上、製品原価、給与・配当、操業判断を一括精算しても従来決算と一致する', ({
  onTestFinished,
}) => {
  const w = coldWorld(0)
  const check = structuredClone(w)
  const e = marketEngine()
  const { prepareReview } = reviews
  let reference = true
  let sales = 0,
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
        const row = sell(...query)
        if (row) sales++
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
  expect(profit).toBeGreaterThan(0)
  expect(payroll).toBeGreaterThan(0)
  expect(JSON.stringify(w.bases) === JSON.stringify(check.bases)).toBe(true)
  expect(w.hearings).toEqual(check.hearings)
})
