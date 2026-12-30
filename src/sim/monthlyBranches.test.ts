import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { productionAreas } from './baseIndex'
import { splitPayroll } from './goodsPayroll'
import { coldWorld } from './index'
import { installed } from './industry'
import * as branches from './monthlyBranches'

it('地域企業の支店ごとの売上・給与・利益は、個別決算と同じ残高を残す', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const expected = structuredClone(w)
  const e = marketEngine()
  const { prepareBranches } = branches
  let opened = 0, posted = 0, checked = false
  const spy = vi.spyOn(branches, 'prepareBranches').mockImplementation((...args) => {
    const plan = prepareBranches(...args)
    if (!plan) return
    // The only branch input is an offset. All other columns are the
    // twelve independent outputs per actual dispatch port.
    expect(plan.data.length).toBe(1 + 12 * args[2]!.claims)
    expect(plan.data[0]).toBe(args[2]!.start)
    const { open, post } = plan
    plan.open = (row, pooled) => {
      if (!open(row, pooled)) return false
      if (!opened) {
        const last = row.branches!.at(-1)!.shop
        const initial = last.reserves
        const total = pooled.reserves
        last.reserves = -1
        expect(open(row, pooled)).toBe(false)
        expect(pooled.reserves).toBe(total)
        last.reserves = initial
      }
      let reserves = 0, scale = 0
      for (const { site, shop } of row.branches!) {
        reserves += shop.reserves
        scale += installed(site)
      }
      expect(pooled.reserves).toBe(reserves)
      expect(row.scale).toBe(scale)
      expect(row.split).toBe(splitPayroll(row.branches!, row.name))
      opened++
      return true
    }
    plan.post = (item, pooled, list) => {
      if (!checked && list.length > 1) {
        // A different sale at the last branch must invalidate the whole
        // posting before a single earlier workplace is touched.
        const last = list.at(-1)!.shop
        const revenue = last.revenue
        const first = structuredClone(list[0].shop)
        last.revenue = -1
        expect(post(item, pooled, list)).toBe(false)
        expect(list[0].shop).toEqual(first)
        last.revenue = revenue
        checked = true
      }
      if (!post(item, pooled, list)) return false
      posted++
      return true
    }
    return plan
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    spy.mockRestore()
  })
  productionMonth(w)
  expect(e.production.runs).toBe(1)
  expect(opened).toBeGreaterThan(0)
  expect(posted).toBeGreaterThan(0)
  expect(checked).toBe(true)
  spy.mockImplementation(() => undefined)
  productionMonth(expected)
  for (const sites of productionAreas(w)) {
    if (sites.length < 2) continue
    for (const b of sites) {
      const before = expected.bases[b.id]
      expect(b.businesses, b.id).toEqual(before.businesses)
      expect(b.labor, b.id).toEqual(before.labor)
      expect(b.subsidy, b.id).toBe(before.subsidy)
    }
  }
})
