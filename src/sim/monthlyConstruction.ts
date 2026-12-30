import type { Contribution } from './monthlyCapital'
import type { engine } from '../wasm/engine'
import type { Base, FactoryProject } from './types'

type Job = NonNullable<Base['construction']> | FactoryProject
const siteWidth = 7
const jobWidth = 11

export function constructionWords(sites: number, jobs: number) {
  return sites * siteWidth + jobs * jobWidth
}

export function jobCount(b: Base) {
  return +!!b.homesite + +!!b.slipway + +!!b.construction + (b.factoryProjects?.length ?? 0)
}

// Work and material requirements do not depend on which project wins the
// loan. Keep quotes keyed by identity: the auction can reorder factories.
export function prepareConstruction(
  sites: Base[],
  monthly: NonNullable<typeof engine>['production'],
) {
  let locations = 0, jobs = 0
  for (const b of sites) {
    const n = jobCount(b)
    if (n) {
      locations++
      jobs += n
    }
  }
  if (!jobs) return
  const work = constructionWords(locations, jobs)
  // Reserve a closing warehouse row for every location, including those
  // which supply material to a neighbour without bidding themselves.
  const data = monthly.allocate(work + sites.length * 4)
  const positions = new Map<Job, number>()
  let cursor = 0
  function order(x: Job) {
    const k = cursor
    const factory = 'progress' in x
    data[k] = x.months
    data[k + 1] = factory ? x.progress : x.spentMonths
    data[k + 2] = x.units ?? NaN
    data[k + 3] = factory ? x.standing ?? 0 : 0
    if (x.units == null) {
      const c = x.cost
      data[k + 4] = c.water
      data[k + 5] = c.metal
      data[k + 6] = c.energy
      data[k + 7] = c.food
      data[k + 8] = c.fuel
    }
    positions.set(x, k + 9)
    cursor += jobWidth
  }
  for (const b of sites) {
    const n = jobCount(b)
    if (!n) continue
    const l = b.labor
    data[cursor++] = n
    data[cursor++] = l?.force ?? 0
    data[cursor++] = l?.unemployment ?? 0
    data[cursor++] = l?.vacancyRate ?? 0
    data[cursor++] = l?.reference ?? 0.15
    data[cursor++] = b.externalCapital ?? 0
    data[cursor++] = b.infrastructure?.coverage ?? 1
    if (b.homesite) order(b.homesite)
    if (b.slipway) order(b.slipway)
    if (b.construction) order(b.construction)
    if (b.factoryProjects) for (const x of b.factoryProjects) order(x)
  }
  return {
    data,
    warehouses: data.subarray(work),
    payment: undefined as ((c: NonNullable<Base['construction']>) => Float64Array | undefined) | undefined,
    order: (x: Job) => positions.get(x)! + 1,
    contribute: undefined as Contribution | undefined,
    quote(x: Job) {
      const index = positions.get(x)
      return index === undefined ? undefined : data.subarray(index, index + 2)
    },
  }
}

export type ConstructionQuotes = ReturnType<typeof prepareConstruction>
