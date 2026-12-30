import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { productionAreas } from './baseIndex'
import { openBank } from './credit'
import { firmBranches } from './firmBranches'
import { coldWorld } from './index'
import * as inventory from './inventoryPayroll'
import * as basics from './monthlyBasics'

it('基礎施設の売上・保守費・損益を当期の伝票と照合し、補助金と在庫を二重計上しない', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  for (const f of Object.values(w.factions)) f.bank ??= openBank()
  for (const sites of productionAreas(w)) {
    for (const b of sites) {
      for (let i = 0; i < 5; i++) {
        b.meter!.inputs[i] = 2.1 + i
        b.meter!.made[i] = 4.3 - i
      }
      b.maintenance = { water: 2, metal: 1, energy: 4, food: 0, fuel: 1 }
      b.maintenancePaid = 0.83
    }
  }
  const expected = structuredClone(w)
  const e = marketEngine()
  const { prepareBasics } = basics
  let checked = false, quoted = 0, posted = 0, linked = 0
  let loans: number[] | Float64Array = []
  const { inventoryPayroll } = inventory
  const payroll = vi.spyOn(inventory, 'inventoryPayroll').mockImplementation((...args) => {
    const plan = inventoryPayroll(...args)
    if (args[2]) loans = plan.rows
    return plan
  })
  const sold = new Set<boolean>()
  const spy = vi.spyOn(basics, 'prepareBasics').mockImplementation((...args) => {
    prepareBasics(...args)
    const plan = args[2]?.basics
    if (!plan) return
    const { quote, sell, post } = plan
    plan.quote = (market, units) => {
      expect(quote(market, units + 1)).toBeUndefined()
      const cost = quote(market, units)
      if (cost !== undefined) quoted++
      return cost
    }
    plan.sell = (market, slot, name, shop, reuse) => {
      const group = firmBranches(market, name)
      if (!checked && slot < 5 && group && group.length > 1) {
        // A late change at the final seller invalidates every branch.
        const first = structuredClone(group[0].site.enterpriseStock)
        const last = group.at(-1)!.site.plant!
        const used = last.used[slot]
        last.used[slot] = -1
        expect(sell(market, slot, name, shop, reuse)).toBeUndefined()
        expect(group[0].site.enterpriseStock).toEqual(first)
        last.used[slot] = used
        checked = true
      }
      const sale = sell(market, slot, name, shop, reuse)
      if (sale) sold.add(!!group)
      return sale
    }
    plan.post = (market, slot, shop, bill, cost, sale) => {
      if (!posted) {
        const before = structuredClone(shop)
        expect(post(market, slot, shop, bill + 1, cost, sale)).toBe(false)
        expect(shop).toEqual(before)
      }
      const ok = post(market, slot, shop, bill, cost, sale)
      if (ok) posted++
      // The same bank row is read by the payroll forecast after aid
      // allocation. It must contain this close, not the previous result.
      const k = args[5].get(shop)
      if (ok && k !== undefined) {
        expect(loans[k + 2]).toBe(shop.stockChange)
        expect(loans[k + 3]).toBe(shop.profit)
        expect(loans[k + 5]).toBe(shop.revenue)
        expect(loans[k + 6]).toBe(shop.cost)
        linked++
      }
      return ok
    }
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    spy.mockRestore()
    payroll.mockRestore()
  })
  productionMonth(w)
  expect(e.production.runs).toBe(1)
  expect(checked).toBe(true)
  expect(sold).toEqual(new Set([false, true]))
  expect(quoted).toBeGreaterThan(0)
  expect(posted).toBeGreaterThan(0)
  expect(linked).toBeGreaterThan(0)
  // Leave the rest of the batch enabled and use the ordinary TS close
  // for these accounts alone, including the national grant allocation.
  spy.mockImplementation((b, sites, _invoices, positions, data, wages) => {
    prepareBasics(b, sites, undefined, positions, data, wages)
  })
  productionMonth(expected)
  for (const sites of productionAreas(w)) {
    for (const b of sites) {
      const before = expected.bases[b.id]
      expect(b.businesses, b.id).toEqual(before.businesses)
      expect(b.enterpriseStock, b.id).toEqual(before.enterpriseStock)
      expect(b.plant?.ownSales, b.id).toBe(before.plant?.ownSales)
      expect(b.subsidy, b.id).toBe(before.subsidy)
    }
  }
  for (const f of Object.values(w.factions))
    expect(f.bank, f.id).toEqual(expected.factions[f.id].bank)
})
