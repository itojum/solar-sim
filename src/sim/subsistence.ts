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
    b.status === 'abandoned' ||
    b.stock.water <= 0
  )
    return 0
  return Math.max(
    0,
    (b.localLimits?.food ?? 0) * (1 - b.damage) - Math.max(0, commercial),
  )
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
  const distress =
    l.unemployment >= 0.15 ? l.unemployed - Math.ceil(0.1 * l.force) : 0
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
    n * yieldPerWorker,
    spare(b, b.normalFood + b.foodDelta),
  )
  b.meter.homeFood = (b.meter.homeFood ?? 0) + units
  return units
}
