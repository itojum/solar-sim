import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { productionAreas } from './baseIndex'
import { coldWorld } from './index'
import { dome } from './habitat'
import { materialBills } from './invoices'
import * as invoices from './monthlyInvoices'

it('月次の材料費を地域別明細、単独拠点、保守・修繕費の配賦順まで照合する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  for (const sites of productionAreas(w)) {
    for (const b of sites) {
      const m = b.meter!
      for (let i = 0; i < 5; i++) {
        m.inputs[i] = 2.1 + i
        m.made[i] = 4.3 - i
      }
      b.maintenance = { water: 2, metal: 1, energy: 4, food: 0, fuel: 1 }
      b.maintenancePaid = 0.83
      if (b.households) b.households.retiredGoods = 2
    }
  }
  const e = marketEngine()
  const { prepareInvoices } = invoices
  const checked = new Set<boolean>()
  let districts = 0
  const compare = vi.spyOn(invoices, 'prepareInvoices').mockImplementation((...args) => {
    const plan = prepareInvoices(...args)
    const bills = plan.bills
    const district = plan.district
    plan.bills = (b, row) => {
      const lots = b.plant!.inputLots!
      const n = lots.length
      lots.push(1, 2, 0.25)
      expect(bills(b, row)).toBeUndefined()
      lots.length = n
      const actual = bills(b, row)
      expect(actual, b.id).toBeDefined()
      const items = new Float64Array(40)
      const expected = materialBills(b, items)
      expect(Object.entries(actual!), b.id).toEqual(Object.entries(expected))
      expect(row, b.id).toEqual(items)
      checked.add(!!args[1])
      return actual
    }
    plan.district = (sites, row) => {
      const combined = district(sites, row)
      expect(combined).toBeDefined()
      const expected: Record<string, number> = {}
      let used = 0
      const items = new Float64Array(40)
      const local = new Float64Array(40)
      for (const [j, b] of sites.entries()) {
        const book = plan.bills(b, local)!
        for (const name in book)
          if (name !== dome) expected[name] = (expected[name] ?? 0) + book[name]
        for (let i = 5; i < 40; i++) items[i] += local[i]
        expect(combined!.homes[j]).toBe(book[dome] ?? 0)
        used += b.repairs?.used ?? 0
      }
      expect(Object.entries(combined!.bills)).toEqual(Object.entries(expected))
      expect(combined!.used).toBe(used)
      expect(row).toEqual(items)
      districts++
      return combined
    }
    return plan
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    compare.mockRestore()
  })
  productionMonth(w)
  expect(checked).toEqual(new Set([false, true]))
  expect(districts).toBeGreaterThan(0)
  expect(e.production.runs).toBe(1)
})
