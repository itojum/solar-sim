import * as jobFields from './workplaceColumns'
import { efficiencyGrade } from '../data/efficiency'
import { YEAR } from './core'
import { plantSize } from './factories'
import { infrastructurePrice } from './infrastructure'
import { material } from './materialId'
import { installedTech } from './methods'
import { products } from './products'
import type { Base, World } from './types'

export function writeAssets(rows: number[], b: Base) {
  const v = b.vintage
  const built = (x?: { units: number; built: number }) =>
    x?.units ? x.built : (v?.day ?? 0)
  rows.push(
    +!!b.unmanned,
    b.industryProjects ?? 0,
    b.industry ?? -1,
    b.habitat?.level ?? 0,
    b.capacity,
    v?.day ?? 0,
    built(v?.industry),
    built(v?.dome),
    built(v?.housing),
    b.factories?.length ?? 0,
    b.facilities.length,
  )
}
export function writeEquipment(rows: number[], b: Base) {
  const v = b.vintage
  const built = (x?: { units: number; built: number }) =>
    x?.units ? x.built : (v?.day ?? 0)
  for (const name of b.factories ?? []) {
    const x = b.businesses?.[name]
    rows.push(
      plantSize(name),
      x?.expansion ?? 0,
      x?.pit && !x.pit.pooled ? x.pit.units : 0,
      x?.rate ?? 1,
    )
  }
  for (const [i, e] of b.facilities.entries()) {
    const name = i === 5 ? '造船所' : (e?.type ?? '')
    rows.push(
      e?.level ?? 0,
      built(v?.facilities[i]),
      b.businesses?.[name]?.rate ?? 1,
    )
  }
}

type Position = { held: number; due: number }
export function siteUpkeep(w: World, sites: Base[]) {
  const rows: number[] = []
  const positions = new Map<Base, Position>()
  if (sites.length) {
    rows.push(YEAR, infrastructurePrice)
    for (const item of products) rows.push(item.mass)
  }
  for (const b of sites) {
    const p = b.plant,
      l = b.labor
    const held = rows.length
    positions.set(b, { held, due: held + 1 })
    // Material has its own slot. The district may change it between the
    // repair quote and the opening infrastructure inventory.
    rows.push(
      p?.stock[material] ?? 0,
      0,
      p?.used[material] ?? 0,
      0,
      b.damage,
      b.infrastructure?.capital ?? -1,
      0,
      0,
      0,
      0,
      +(b.kind === 'city'),
      +(b.status === 'abandoned'),
      +!!p,
      +!!b.blockade,
      b.population,
      efficiencyGrade(
        jobFields.automation(installedTech(b, 1, w.factions[b.ownerId])) ?? 1,
      ),
      b.reserves.metal,
      b.stock.energy,
      b.stock.fuel,
      b.maintenancePaid ?? 1,
      b.maintenancePaid ?? 0,
      b.maintenance?.energy ?? 0,
      b.maintenance?.fuel ?? 0,
      l?.force ?? 0,
      l?.employed ?? 0,
      l?.reference ?? 0,
      b.standbyIndustry ?? 0,
      p?.warrant?.owner === b.ownerId ? (p.warrant.civil ?? 0) : 0,
      p?.spoiled?.[material] ?? 0,
    )
    writeAssets(rows, b)
    writeEquipment(rows, b)
    if (p && !b.unmanned && b.status !== 'abandoned')
      for (let i = 0; i < products.length; i++) {
        if (i === 2 || i === material) continue
        rows.push(p.used[i], p.spoiled?.[i] ?? 0, p.stock[i])
      }
  }
  function post(out: Float64Array) {
    for (const [b, { held: k }] of positions) {
      const p = b.plant
      b.repairs =
        p && out[k + 1] > 0 ? { due: out[k + 1], used: out[k + 3] } : undefined
      b.damage = out[k + 4]
      if (!p) continue
      p.stock[material] = out[k]
      p.used[material] = out[k + 2]
      if (!out[k + 8]) continue
      b.infrastructure = {
        settled: false,
        capital: out[k + 5],
        capacity: out[k + 6],
        demand: out[k + 7],
        investment: out[k + 9],
        price: out[k + 8],
        publicUnits: 0,
        privateUnits: 0,
        publicCost: 0,
        privateCost: 0,
        coverage: b.infrastructure?.coverage ?? 1,
        worksPaid: undefined,
      }
    }
  }
  return { rows, positions, post }
}
