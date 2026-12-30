import type { engine } from '../wasm/engine'
import { accountWords, hasShipment, prepareAccounts } from './factoryAccounts'
import { factoryLayout, firstPlant, firstFactory } from './factories'
import { regionalBranches, type Branch } from './firmBranches'
import { installed } from './industry'
import type { prepareRenewal } from './monthlyRenewal'
import { plantLines } from './pitLines'
import {
  normal,
  processRecipe,
  products,
  siteRestriction,
  type ProductionLine,
} from './products'
import type { District } from './regionalProduction'
import type { Base, Business, Faction } from './types'
import type { Workplace } from './workplaces'

const header = 2
const width = 21
const maxInputs = 8

export function reviewWords(
  areas: number,
  factories: number,
  shops = factories,
) {
  return (
    areas * header +
    factories * (width + 2 * maxInputs) +
    accountWords(factories, shops + factories)
  )
}

function allowed(
  b: Base,
  f: Faction,
  item: number,
  branches?: Branch[],
  workplace?: Workplace,
) {
  if (!branches) return !siteRestriction(b, f, item, workplace?.gear?.levels)
  for (let k = 0; k < branches.length; k++)
    if (!siteRestriction(branches[k].site, f, item)) return true
  return false
}

function construction(site: Base) {
  return !!(site.factoryProjects?.length || site.construction || site.homesite)
}

// The offer to restart uses the actual installed method, which can differ
// from the market's capacity-weighted power recipe. Supply only exceptions
// to the recipe already present in the production batch.
export function prepareReview(
  b: Base,
  f: Faction,
  d: District | undefined,
  lines: ProductionLine[],
  renewal: ReturnType<typeof prepareRenewal>,
  monthly: NonNullable<typeof engine>['production'],
  enabled?: ArrayLike<number>,
) {
  const layout = factoryLayout(b)
  const n = layout.items.length
  if (!n) return
  const register = regionalBranches(b)
  const building = d ? d.sites.some(construction) : construction(b)
  const recipes: ProductionLine['recipe'][] = []
  let pairs = 0,
    branches = 0,
    shipments = 0
  for (let k = 0; k < n; k++) {
    const i = layout.items[k]
    if (i < firstPlant) continue
    const group = register?.[layout.names[k]]
    branches += group?.length ?? 1
    if (group) {
      for (let j = 0; j < group.length; j++)
        if (hasShipment(group[j].site, i)) shipments++
    } else if (hasShipment(b, i)) shipments++
    const line = lines[i]
    const recipe = processRecipe(b, i, line.workplace)
    if (recipe.length > maxInputs) continue
    // A positive operating rate does not guarantee a staffed line. A
    // disabled plant has no entry in the production recipe stream.
    if (
      recipe !== line.recipe ||
      (enabled ? !enabled[i] : !line.shop?.rate || (d && !d.capacity[i]))
    ) {
      recipes[k] = recipe
      pairs += recipe.length
    }
  }
  let cursor = header + n * width
  const start = cursor + 2 * pairs
  const data = monthly.allocate(start + accountWords(n, branches, shipments))
  data[0] = n
  data[1] = b.damage
  const size = installed(b)
  for (let k = 0, at = header; k < n; k++, at += width) {
    const i = layout.items[k]
    if (i < firstPlant) {
      data[at + 19] = -1
      continue
    }
    const line = lines[i],
      shop = line.shop
    const branches = register?.[layout.names[k]]
    const link = shop ? renewal.expansion(shop) : -1
    data[at] = size
    data[at + 1] = normal[i]
    data[at + 2] = products[i].price
    data[at + 3] = link < 0 ? plantLines(b, shop) : 0
    data[at + 4] = shop?.rate ?? 1
    data[at + 5] = +allowed(b, f, i, branches, line.workplace)
    data[at + 12] = recipes[k]?.length ?? 0
    data[at + 19] = i
    data[at + 20] = link
    const recipe = recipes[k]
    if (recipe)
      for (let j = 0; j < recipe.length; j++) {
        data[cursor++] = recipe[j][0]
        data[cursor++] = recipe[j][1]
      }
  }

  // The host settles one line immediately, then reuses this view for the
  // next line. No state from it is retained by the deferred payroll close.
  const result = {
    allowed: false,
    critical: false,
    fixed: 0,
    materials: 0,
    batch: 0,
    wanted: false,
    opportunity: false,
    overhead: 0,
  }
  return {
    data,
    accounts: prepareAccounts(
      b,
      d,
      layout,
      register,
      renewal,
      data,
      start,
      header,
      width,
    ),
    report(
      k: number,
      i: number,
      scale: number,
      shop: Business | undefined,
      workplace: Workplace | undefined,
      branches: Branch[] | undefined,
    ) {
      if (k >= n || i < firstPlant) return
      const at = header + k * width
      const p = b.plant!
      // Construction, repairs or a purchase can intervene between
      // production and this review. Requote only the affected shop.
      if (
        data[at + 19] !== i ||
        data[at] !== scale ||
        data[at + 3] !== plantLines(b, shop) ||
        data[at + 4] !== (shop?.rate ?? 1) ||
        data[at + 6] !== p.target[i] ||
        data[at + 7] !== p.stock[i] ||
        data[at + 8] !== p.price[i] ||
        data[at + 9] !== (p.available?.[i] ?? 0) ||
        data[at + 10] !== p.made[i]
      )
        return
      const permit = !!data[at + 5]
      if (
        (building || i < firstFactory || lines[i].workplace !== workplace) &&
        permit !== allowed(b, f, i, branches, workplace)
      )
        return
      if (permit && (p.target[i] > p.stock[i] || p.made[i] > 0)) {
        const recipe = recipes[k] ?? lines[i].recipe
        if (recipe !== processRecipe(b, i, workplace)) return
        if (!data[at + 4] && p.target[i] > p.stock[i]) {
          let ready = b.stock.energy > 0 && b.damage < 0.65
          for (let j = 0; ready && j < recipe.length; j++)
            ready = p.stock[recipe[j][0]] > 0
          if (ready !== !!data[at + 17]) return
        }
      }
      result.allowed = permit
      result.critical = !!data[at + 11]
      result.fixed = data[at + 13]
      result.materials = data[at + 14]
      result.batch = data[at + 15]
      result.wanted = !!data[at + 16]
      result.opportunity = !!data[at + 17]
      result.overhead = data[at + 18]
      return result
    },
  }
}
