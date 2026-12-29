import { baseIndex } from './baseIndex'
import { empty, relationKey, record } from './core'
import { canExport, lifeReserves } from './stability'
import { cargoRoute, roundTrip } from './haul'
import { canLoad } from './shipCosts'
import { cargoSize } from './freighter'
import { tariff } from './tariff'
import type { Base, Faction, World } from './types'

function blank() {
  return {
    freeMonths: 0,
    shortageMonths: 0,
    imports: {} as Record<string, number>,
    hhiSum: 0,
    tradingYears: 0,
    voluntary: 0,
    forced: 0,
    regained: 0,
    noChange: 0,
    agreements: 0,
    failed: 0,
    feesPaid: 0,
    feesReceived: 0,
    freightAndCargo: 0,
    deliveries: 0,
  }
}
type Pact = {
  other: string
  until: number
  called: boolean
  sent: boolean
}
export type AidStudy = {
  active: boolean
  countries: Record<string, ReturnType<typeof blank>>
  pacts: Record<string, Pact>
}
export function aidRow(study: AidStudy, id: string) {
  return (study.countries[id] ??= blank())
}

function eligible(w: World, a: Faction, b: Faction) {
  return (
    !a.mergedInto &&
    !b.mergedInto &&
    !a.overlordId &&
    !b.overlordId &&
    (w.relations[relationKey(a.id, b.id)] ?? -100) >= 55 &&
    !w.wars.some(
      (x) =>
        x.attacker === a.id ||
        x.defender === a.id ||
        x.attacker === b.id ||
        x.defender === b.id,
    )
  )
}
export function observeAid(w: World, study: AidStudy) {
  for (const a of Object.values(w.factions)) {
    if (!a.parentId || a.mergedInto) continue
    const row = aidRow(study, a.id)
    if (!a.overlordId) row.freeMonths++
    if (
      baseIndex(w)
        .byOwner.get(a.id)
        ?.some((b) => b.population > 0 && lifeReserves(b) < 0.2)
    )
      row.shortageMonths++
    if ((w.day - a.founded) % 360 < 30) {
      let total = 0,
        squares = 0
      for (const n of Object.values(row.imports)) {
        total += n
        squares += n * n
      }
      if (total > 0) {
        row.hhiSum += squares / (total * total)
        row.tradingYears++
      }
      row.imports = {}
    }
  }
  for (const id in study.pacts) {
    const pact = study.pacts[id],
      a = w.factions[id],
      b = w.factions[pact.other]
    if (w.day < pact.until && a && b && eligible(w, a, b)) continue
    const reverse = study.pacts[pact.other]
    if (pact.called && !pact.sent) aidRow(study, id).failed++
    if (reverse?.called && !reverse.sent) aidRow(study, pact.other).failed++
    delete study.pacts[id]
    delete study.pacts[pact.other]
  }
}
// A second supplier must be able to put a real water consignment on a
// round trip now. Check two origins at most. The quote consumes no fuel.
function standby(w: World, source: Faction, target: Base) {
  if (!Number.isFinite(tariff(w, source.id, target.ownerId, 0))) return false
  let tries = 0
  for (const port of baseIndex(w).byOwner.get(source.id) ?? []) {
    if (
      !port.parked?.length ||
      !canExport(w, port) ||
      port.balance.water <= 0 ||
      port.stock.water - 0.8 * port.reserves.water < 1
    )
      continue
    if (++tries > 2) break
    const route = cargoRoute(w, port, target, true)
    if (!route || route.arrive > w.day + 360) continue
    const cargo = empty()
    cargo.water = 1
    const plan = roundTrip(w, port, target, route, cargoSize(cargo))
    if (plan && canLoad(port, cargo, plan.cost, 0.7)) return true
  }
  return false
}

export function tryAid(
  w: World,
  a: Faction,
  patron: string,
  acceptance: number,
) {
  const study = w.aidStudy
  if (!study?.active || !a.parentId || !a.budget || !w.bases[a.capitalId])
    return false
  if (study.pacts[a.id]) return true
  const fee = (a.accounts?.gdp ?? 0) * 0.0001
  if (!(fee > 0 && fee <= a.budget.reserves * 0.02)) return false
  const row = aidRow(study, a.id)
  // A previous unfulfilled call reduces willingness to renew.
  let best = acceptance + 8 * Math.min(3, row.failed)
  let supplier: Faction | undefined
  for (const id in a.bilateral) {
    const b = w.factions[id]
    if (
      !b?.budget ||
      id === patron ||
      id === a.id ||
      study.pacts[id] ||
      !eligible(w, a, b) ||
      !(a.bilateral[id] > 0)
    )
      continue
    const trust = w.relations[relationKey(a.id, id)]
    const value = 0.6 * trust + 0.4 * a.values.autonomy
    if (value > best) {
      best = value
      supplier = b
    }
  }
  if (!supplier?.budget || !standby(w, supplier, w.bases[a.capitalId]))
    return false
  a.budget.reserves -= fee
  supplier.budget.reserves += fee
  row.feesPaid += fee
  row.agreements++
  aidRow(study, supplier.id).feesReceived += fee
  const entry = (other: string) => ({
    other,
    until: w.day + 360,
    called: false,
    sent: false,
  })
  study.pacts[a.id] = entry(supplier.id)
  study.pacts[supplier.id] = entry(a.id)
  record(
    w,
    'diplomacy',
    a.name + 'と' + supplier.name + 'が360日間の相互補給に合意',
    [a.id, supplier.id],
  )
  return true
}
