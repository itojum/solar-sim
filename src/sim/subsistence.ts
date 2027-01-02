import { resources } from '../data/economy.json'
import { pantry } from './spoilage'
import type { Base } from './types'

// Rain-fed plots use no purchased inputs. A full-time grower feeds 1.5
// residents at standard consumption. Commercial farms have first use of land.
const yieldPerWorker = (1.5 * resources.food.demand) / 1000
function spare(b: Base, commercial: number) {
  if (
    b.unmanned ||
    b.kind !== 'city' ||
    b.bodyId !== 'earth' ||
    b.status === 'abandoned'
  )
    return 0
  return Math.max(0, (b.localLimits?.food ?? 0) - Math.max(0, commercial))
}

// Hand collection covers only immediate domestic use. Reserve the catchment
// already used by the waterworks, including industrial demand in the balance.
export function collectedWater(b: Base, shortage: number, need: number) {
  if (b.kind !== 'city' || b.bodyId !== 'earth' || b.unmanned ||
      b.status === 'abandoned' || !b.localLimits) return 0
  const pumped = Math.max(0, b.balance.water + need + (b.industrialInputs?.water ?? 0))
  const catchment = Math.max(0, b.localLimits.water - pumped)
  const share = 0.25 + 0.25 * b.weather.precipitation
  return Math.min(shortage, need * share, catchment * share)
}

// Release plots before hiring. These workers can accept paid offers without
// a dismissal or the matching delay applied to a broken employment contract.
export function releasePlots(b: Base) {
  const l = b.labor
  if (!l?.growers) return
  l.employed -= l.growers
  l.growers = 0
  l.unemployed = l.force - l.employed
  l.unemployment = l.force ? l.unemployed / l.force : 0
}

export function assignPlots(b: Base) {
  releasePlots(b)
  const l = b.labor
  if (!l?.unemployed) return
  const shortfall = Math.max(
    0,
    -b.balance.food - (b.stock.food + pantry(b)) / 30,
  )
  // Households able to cover essentials have no reason to leave the
  // market. Unfilled needs and time spent looking for work raise take-up.
  const gap = Math.max(0, 1 - (b.households?.realized ?? 1))
  const duration = b.households?.duration ?? 0
  const distress = Math.floor(l.unemployed * gap * Math.min(1, duration / 6))
  const n = Math.min(
    l.unemployed,
    Math.max(distress, Math.ceil(shortfall / yieldPerWorker)),
    Math.floor(spare(b, b.normalFood) / yieldPerWorker),
  )
  if (!n) return
  l.growers = n
  l.employed += n
  l.unemployed -= n
  l.searching = Math.min(l.searching ?? 0, l.unemployed)
  l.unemployment = l.unemployed / l.force
}

export function harvest(b: Base, need: number) {
  const n = b.labor?.growers
  if (!n || !b.meter) return 0
  const units = Math.min(
    need,
    n * yieldPerWorker * (b.stock.water > 0 ? 1 : 0.5 + 0.5 * b.weather.precipitation),
    spare(b, b.normalFood + b.foodDelta),
  )
  b.meter.homeFood = (b.meter.homeFood ?? 0) + units
  return units
}
