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
import { reserveMaterials, settleMaterials } from './regionalMaterials'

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

it('最後の工事だけが減額されても全倉庫の供出量を実残高から精算する', () => {
  const w = coldWorld(2026)
  const sites = productionAreas(w).find(group => group.length > 1)!.slice(0, 2)
  const a = sites[0].plant!, b = sites[1].plant!
  const lots = new Float64Array([8, 3, 3, 0, 1, 2, 6, 0])
  const settle = settleMaterials(sites, lots)
  const projected = new Float64Array([6, 5, 3, 3, 0, 3, 6, 3])
  a.stock[material] = 3
  b.stock[material] = 3
  settle(projected)
  expect([a.stock[material], a.used[material], b.stock[material], b.used[material]]).toEqual([6, 5, 0, 3])
  a.stock[material] = 3
  b.stock[material] = 5
  settle(projected)
  expect([a.stock[material], a.used[material], b.stock[material], b.used[material]]).toEqual([8, 3, 0, 3])
  expect(Array.from(lots)).toEqual([8, 3, 3, 0, 1, 2, 6, 0])
})
