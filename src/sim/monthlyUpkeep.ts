import type { engine } from '../wasm/engine'
import { efficiencyGrade } from '../data/efficiency'
import { dwelling } from './building'
import { YEAR } from './core'
import { factoryLayout, factorySites, firstPlant } from './factories'
import { infrastructurePrice } from './infrastructure'
import { material } from './materialId'
import { installedTech } from './methods'
import { addedLines } from './pitLines'
import { products } from './products'
import { settleMaterials } from './regionalMaterials'
import type { District } from './regionalProduction'
import type { Base, Business, Faction } from './types'
import { currentWorkplaces } from './workplaces'

// Header, warehouse, Site, home estimate, Detail and four dock losses.
// The two asset lists follow these contiguous site columns (monthlyUpkeep.zig).
const header = 46
const siteWidth = 40
const detailWidth = 8
const perSite = 4 + siteWidth + 1 + detailWidth + 4
export function upkeepWords(areas: number, sites: number, factories: number, facilities: number) {
  return areas * header + sites * perSite + factories * 4 + facilities * 3
}

function built(day: number, asset?: { units: number; built: number }) {
  return asset?.units ? asset.built : day
}

let masses: Float64Array | undefined

export function prepareUpkeep(
  b: Base,
  f: Faction,
  sites: Base[],
  d: District | undefined,
  dockLosses: number[],
  expansion: (shop: Business) => number,
  monthly: NonNullable<typeof engine>['production'],
): Float64Array {
  const n = sites.length
  let factories = 0, facilities = 0
  for (const site of sites) {
    factories += site.factories?.length ?? 0
    facilities += site.facilities.length
  }
  const data = monthly.allocate(upkeepWords(1, n, factories, facilities))
  const warrant = b.plant!.warrant
  data[0] = YEAR
  data[1] = infrastructurePrice
  data.set((masses ??= Float64Array.from(products, (p) => p.mass)), 2)
  data[42] = dwelling
  data[43] = warrant?.works ?? 0
  data[44] = n
  data[45] = d?.worksTotal ?? 0
  const rows = header + 4 * n
  const details = rows + (siteWidth + 1) * n
  const docks = details + detailWidth * n
  for (let i = 0; i < 4 * n; i++) data[docks + i] = dockLosses[i]
  let cursor = docks + 4 * n
  for (let j = 0; j < n; j++) {
    const site = sites[j], p = site.plant!, labor = site.labor
    const v = site.vintage, day = v?.day ?? 0
    const k = rows + j * siteWidth, at = details + j * detailWidth
    const claim = p.warrant?.owner === site.ownerId ? p.warrant : undefined
    data[header + j * 4 + 2] = d?.works[j] ?? 0
    // The market owns the other stock, sales and write-off columns until
    // it closes. Daily spoilage stays on the site's five basic meters.
    data[at] = +(!!site.households && !site.blockade)
    data[at + 1] = +!!site.openingContracts
    data[at + 2] = claim && claim.owner === warrant?.owner ? claim.works : -1
    for (let i = 0; i < 5; i++) data[at + 3 + i] = p.spoiled?.[i] ?? 0
    data[k + 4] = site.damage
    data[k + 5] = site.infrastructure?.capital ?? -1
    data[k + 10] = +(site.kind === 'city')
    data[k + 11] = +(site.status === 'abandoned')
    data[k + 12] = 1
    data[k + 13] = +!!site.blockade
    data[k + 14] = site.population
    data[k + 15] = efficiencyGrade(installedTech(site, 1, f).automation ?? 1)
    data[k + 16] = site.reserves.metal
    data[k + 19] = site.maintenancePaid ?? 1
    data[k + 20] = site.maintenancePaid ?? 0
    data[k + 21] = site.maintenance?.energy ?? 0
    data[k + 22] = site.maintenance?.fuel ?? 0
    data[k + 23] = labor?.force ?? 0
    data[k + 24] = labor?.employed ?? 0
    data[k + 25] = labor?.reference ?? 0
    data[k + 26] = site.standbyIndustry ?? 0
    data[k + 27] = claim?.civil ?? 0
    data[k + 29] = +!!site.unmanned
    data[k + 30] = site.industryProjects ?? 0
    data[k + 31] = site.industry ?? -1
    data[k + 32] = site.habitat?.level ?? 0
    data[k + 33] = site.capacity
    data[k + 34] = day
    data[k + 35] = built(day, v?.industry)
    data[k + 36] = built(day, v?.dome)
    data[k + 37] = built(day, v?.housing)
    const layout = factoryLayout(site)
    data[k + 38] = layout.names.length
    data[k + 39] = site.facilities.length
    const roster = currentWorkplaces(site.businesses)
    const plants = roster && factorySites(roster)
    for (let i = 0; i < layout.names.length; i++) {
      const item = layout.items[i]
      const shop = plants && item >= firstPlant
        ? plants[item]?.shop : site.businesses?.[layout.names[i]]
      const link = shop ? expansion(shop) : -1
      data[cursor++] = layout.sizes[i]
      data[cursor++] = link < 0 ? addedLines(site, shop) : 0
      data[cursor++] = link
      data[cursor++] = shop?.rate ?? 1
    }
    for (let i = 0; i < site.facilities.length; i++) {
      const facility = site.facilities[i]
      const name = i === 5 ? '造船所' : facility?.type
      data[cursor++] = facility?.level ?? 0
      data[cursor++] = built(day, v?.facilities[i])
      data[cursor++] = site.businesses?.[name]?.rate ?? 1
    }
  }
  return data
}

export function applyUpkeep(data: Float64Array, sites: Base[], d?: District): ((warehouses?: Float64Array) => void) | undefined {
  const rows = header + 4 * sites.length
  const homes = rows + siteWidth * sites.length
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], p = b.plant!, k = rows + j * siteWidth
    const due = data[k + 1]
    if (d) {
      d.repairs[j] = due
      d.homes[j] = data[homes + j]
    }
    b.repairs = due > 0 ? { due, used: data[k + 3] } : undefined
    b.damage = data[k + 4]
    p.stock[material] = data[k]
    p.used[material] = data[k + 2]
    if (!data[k + 8]) continue
    b.infrastructure = {
      settled: false,
      capital: data[k + 5],
      capacity: data[k + 6],
      demand: data[k + 7],
      investment: data[k + 9],
      price: data[k + 8],
      publicUnits: 0,
      privateUnits: 0,
      publicCost: 0,
      privateCost: 0,
      coverage: b.infrastructure?.coverage ?? 1,
      worksPaid: undefined,
    }
  }
  if (d && data[45]) return settleMaterials(sites, data.subarray(header, rows))
}
