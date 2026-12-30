import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import * as households from './households'
import { coldWorld } from './index'
import { rentalRow, type ResidentPlan } from './monthlyResidents'
import * as regional from './regionalHouseholds'
import { settleHousing } from './housing'
import type { Base } from './types'

// Keep the plant's vectors read-only. Cloning a view of the resident
// inventory would also clone the entire shared Wasm memory.
function copySite(b: Base): Base {
  return {
    ...b,
    plant: { ...b.plant! },
    households: structuredClone(b.households),
    housing: structuredClone(b.housing),
    labor: structuredClone(b.labor),
    insurance: structuredClone(b.insurance),
    businesses: structuredClone(b.businesses),
  }
}

it('家計は納品後の預金・賃金・サービス実績で精算し、地域配分と家賃をTSに合わせる', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const e = marketEngine()
  const { settleHouseholds } = households
  const { settleRegionalHouseholds } = regional
  const checked = new Set<boolean>()
  function compare(plan: ResidentPlan) {
    const pooled = plan.sites.length > 1
    if (checked.has(pooled)) return
    checked.add(pooled)
    for (const service of [0, 1, 0.5, 0.25]) {
      const sites = plan.sites.map(copySite)
      const market = pooled ? copySite(plan.market) : sites[0]
      const copy = { ...plan, market, sites }
      for (const b of sites) {
        b.serviceSales = (b.insurance?.payouts ?? 0) + (b.serviceDemand ?? 0) * service
        b.households!.groups[0].savings = 0.001
        b.dividends = 7
        if (service === 0.5) b.labor!.payroll += 123
      }
      if (service === 0.25) market.plant!.essentialPaid! += 1
      const other = { market: copySite(market), sites: sites.map(copySite) }
      if (!pooled) other.market = other.sites[0]
      if (pooled) {
        settleRegionalHouseholds(other.market, other.sites)
        settleRegionalHouseholds(market, sites, copy)
      } else {
        settleHouseholds(other.market)
        settleHouseholds(market, undefined, undefined, copy)
      }
      expect(copy.accepted).toBe(service !== 0.25)
      expect(market.households).toStrictEqual(other.market.households)
      expect(market.plant!.household).toBe(other.market.plant!.household)
      for (const [i, b] of sites.entries()) {
        const expected = other.sites[i]
        expect(b.households).toStrictEqual(expected.households)
        expect(b.insurance).toStrictEqual(expected.insurance)
        const owner = w.factions[b.ownerId]
        settleHousing(b, owner, true, copy)
        settleHousing(expected, owner, true)
        expect(b.housing).toStrictEqual(expected.housing)
        expect(b.households).toStrictEqual(expected.households)
      }
    }
    const b = copySite(plan.sites[0])
    const local = { ...plan, sites: [b] }
    b.capacity += 2
    expect(rentalRow(local, b, w.factions[b.ownerId], true)).toBeUndefined()
  }
  const one = vi.spyOn(households, 'settleHouseholds').mockImplementation((...args) => {
    if (args[3] && !args[2]) compare(args[3])
    return settleHouseholds(...args)
  })
  const many = vi.spyOn(regional, 'settleRegionalHouseholds').mockImplementation((...args) => {
    if (args[2]) compare(args[2])
    return settleRegionalHouseholds(...args)
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    one.mockRestore()
    many.mockRestore()
  })
  productionMonth(w)
  expect(checked).toEqual(new Set([false, true]))
  expect(e.production.runs).toBe(1)
})
