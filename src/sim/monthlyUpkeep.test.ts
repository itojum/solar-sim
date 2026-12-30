import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { productionAreas } from './baseIndex'
import { repairSites } from './facilities'
import { coldWorld } from './index'
import { prepareInfrastructure } from './infrastructure'
import { material } from './materialId'
import * as upkeep from './monthlyUpkeep'
import { reserveMaterials } from './regionalMaterials'

it('設備納入後の保守費、建設前の荷役需要と修繕後の残高を拠点別に照合する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const groups = productionAreas(w)
  const [a, b] = groups.find((sites) => sites.length > 1)!
  a.damage = 0.76
  a.stock.energy = 0
  a.plant!.stock[material] = 0
  b.plant!.stock[material] = 1e4
  b.dockParts = [11, 7, 0, 5]
  b.meter!.spoiled = 2
  const e = marketEngine()
  const { applyUpkeep } = upkeep
  const compare = vi.spyOn(upkeep, 'applyUpkeep').mockImplementation((data, sites, district) => {
    const owner = w.factions[sites[0].ownerId]
    const ref = district && structuredClone(district)
    const expected = ref?.sites ?? structuredClone(sites)
    if (ref) reserveMaterials(ref, owner)
    for (const [j, site] of expected.entries()) {
      prepareInfrastructure(site)
      repairSites(site, owner, ref?.repairs[j])
    }
    const settle = applyUpkeep(data, sites, district)
    for (const [j, site] of sites.entries()) {
      const before = expected[j]
      expect(site.repairs).toEqual(before.repairs)
      expect(site.infrastructure).toEqual(before.infrastructure)
      expect(site.damage).toBe(before.damage)
      expect(site.plant!.stock[material]).toBe(before.plant!.stock[material])
      expect(site.plant!.used[material]).toBe(before.plant!.used[material])
    }
    expect(district?.homes).toEqual(ref?.homes)
    return settle
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    compare.mockRestore()
  })
  productionMonth(w)
  expect(compare).toHaveBeenCalledTimes(groups.length)
  expect(e.production.runs).toBe(1)
})
