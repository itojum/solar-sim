import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { payOrbitService } from './orbitalOperator'
import { orbitAccess } from './orbitalAccess'
import { orbitalCrew } from './orbitalService'
import type { World, Base } from './types'

// Trial a crystal growth process in the non-rotating bay and transmit
// telemetry. No physical chip, ore or factory inventory travels by radio.
const chips = 21
export function metrologySite(w: World, b: Base) {
  const d = w.orbitalDepots?.[b.id],
    a = d?.colony,
    p = b.plant
  const fab = b.businesses?.半導体工場
  if (
    !d ||
    !a ||
    !p ||
    !fab ||
    jobFields.state(fab) !== '稼働' ||
    fab.arrears ||
    d.ownerId !== b.ownerId ||
    !w.factions[d.ownerId]?.budget ||
    !orbitAccess(w, d, b.ownerId) ||
    (d.serviceUntil ?? 0) <= w.day ||
    a.lastTrial === w.day
  )
    return
  return { d, a, p, fab }
}

export function orbitalMetrology(w: World, b: Base) {
  const site = metrologySite(w, b)
  if (!site) return
  const { d, a, p, fab } = site
  const stations = Math.floor(orbitalCrew(b) / 10) - 1
  if (stations <= 0) return
  const lots = Math.min(
    stations,
    p.made[chips],
    p.stock[chips],
    (d.stock.energy - 2) / 0.1,
    (d.stock.metal - 1) / 0.01,
  )
  if (!(lots > 0)) return
  // Only a bounded part of current output still on hand qualifies.
  const gain = 0.08 * lots
  const bill = 0.5 * gain * p.price[chips]
  const cost = lots * (0.1 * p.price[2] + 0.01 * p.price[1])
  if (!(bill > cost && bill <= fab.reserves * 0.1)) return
  const serviceFee = payOrbitService(w, d, bill, fab)
  branchFacts.setProfit(fab, branchFacts.profit(fab) - bill)
  branchFacts.setCost(fab, (branchFacts.cost(fab) ?? 0) + bill)
  d.stock.energy -= lots * 0.1
  d.stock.metal -= lots * 0.01
  const stock = (p.quality ??= Array(p.stock.length).fill(1))
  const production = (p.outputGrade ??= Array(p.stock.length).fill(1))
  stock[chips] += gain / p.stock[chips]
  production[chips] += gain / p.made[chips]
  a.lastTrial = w.day
  a.trials = (a.trials ?? 0) + lots
  a.labFees = (a.labFees ?? 0) + bill
  a.trialNet = bill - cost - serviceFee
}

// Scarce ground housing reduces the relocation premium. Do not create
// rental income; the original city has already lost the actual residents.
export function orbitWage(p: Base) {
  const wage = p.labor?.reference ?? 0.15
  const h = p.housing
  const saving = h
    ? Math.min(0.2 * wage, h.rent * Math.max(0, 1 - h.vacant / 0.1))
    : 0
  return Math.max(0.3, 1.3 * wage) - saving
}
