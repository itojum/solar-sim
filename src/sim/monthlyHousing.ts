import type { engine } from '../wasm/engine'
import { dwelling } from './building'
import { material } from './materialId'
import type { District } from './regionalProduction'
import type { Base } from './types'

// Each region keeps a short row per warehouse, then the paying households.
// The upkeep section already contains the repair quotes and remaining stock.
const width = 5

export function housingWords(areas: number, sites: number, groups: number) {
  return areas + width * sites + 2 * groups
}

function residents(b: Base) {
  return b.kind === 'city' && b.plant && !b.blockade
    ? b.households?.groups
    : undefined
}

export function prepareHousing(
  sites: Base[],
  _d: District | undefined,
  monthly: NonNullable<typeof engine>['production'],
) {
  let count = 0
  for (const b of sites) count += residents(b)?.length ?? 0
  const data = monthly.allocate(housingWords(1, sites.length, count))
  data[0] = dwelling
  let cursor = 1 + width * sites.length
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], at = 1 + width * j
    const groups = residents(b)
    data[at] = groups?.length ?? 0
    data[at + 1] = b.housing?.condition ?? 0
    if (groups) for (const g of groups) {
      data[cursor++] = g.savings
      data[cursor++] = g.spent
    }
  }
  return data
}

function post(data: Float64Array, b: Base, at: number, cursor: number) {
  const p = b.plant!
  if (b.kind === 'city' && b.housing) b.housing.condition = data[at + 1]
  const paid = data[at + 4]
  if (paid > 0) {
    // Equipment and payroll have already posted their own bills.
    if (b.infrastructure)
      b.infrastructure.worksPaid = (b.infrastructure.worksPaid ?? 0) + paid
    p.privateOrders = (p.privateOrders ?? 0) + paid
    const groups = b.households!.groups
    for (let k = 0; k < groups.length; k++)
      groups[k].savings = data[cursor + 2 * k]
  }
}

export function applyHousing(data: Float64Array, sites: Base[]) {
  let cursor = 1 + width * sites.length
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], at = 1 + width * j
    const p = b.plant!
    // A non-paying warehouse may still supply its neighbours.
    p.stock[material] = data[at + 2]
    p.used[material] = data[at + 3]
    post(data, b, at, cursor)
    cursor += 2 * data[at]
  }
}

// Regional material reservations are still open. Consume only the quoted
// amount, so the final settlement includes any intervening construction.
export function applyHomeOrder(data: Float64Array, b: Base, i: number, cursor: number) {
  const at = 1 + width * i, p = b.plant!
  if (p.stock[material] < data[at + 3]) return false
  p.stock[material] -= data[at + 2]
  p.used[material] += data[at + 2]
  post(data, b, at, cursor)
  return true
}

export function firstHousehold(sites: Base[]) {
  return 1 + width * sites.length
}
