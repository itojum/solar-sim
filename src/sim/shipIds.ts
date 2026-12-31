import { failureMask, waitingMask, openFleet, replaceShip, shipRow } from './shipColumns'
import { regionalBooks } from './regionalBooks'
import type { Ship, World } from './types'

// Rebuild after every closing (ownership and military routes may change),
// on load, or on discontinuous time. Only already checked, uninterrupted
// legs can sleep. Every other ID stays in launch order for daily port work.
type Schedule = {
  day: number
  ids: string[]
  awake: string[]
  freight: Map<string, number>
  wake: number[]
  groups?: Groups
}
const schedules = new WeakMap<World['ships'], Schedule>()
const daily = new WeakMap<World['ships'], Schedule>()

function schedule(w: World, slot?: number): Schedule {
  const ids = Object.keys(w.ships)
  const freight = new Map<string, number>()
  if (slot === undefined) return { day: w.day, ids, awake: ids, freight, wake: [] }
  const closing = w.day + ((30 - slot) % 30)
  const awake = []
  for (const id of ids) {
    const s = w.ships[id],
      r = s.route
    const row = shipRow(s)
    const a = row?.fleet.data.columns
    const mask = a ? a.present[row!.id] : 0
    if (
      !r ||
      !s.checkedLeg ||
      r.depart + 1 >= w.day ||
      r.arrive <= closing ||
      (a
        ? (mask & waitingMask) || ((mask & failureMask) && a.failureDay[row!.id] <= closing)
        : s.waitingFuel != null || (s.failureDay !== undefined && s.failureDay <= closing))
    ) {
      awake.push(id)
    } else if (
      s.kind === 'cargo' &&
      !s.travel &&
      !s.delivery &&
      r.from !== r.to
    ) {
      freight.set(s.ownerId, Infinity)
    }
  }
  return { day: w.day, ids, awake, freight, wake: [] }
}

export function withShipIds(w: World, run: () => void, slot?: number) {
  const ships = w.ships
  const old = schedules.get(ships)
  const plan =
    old && slot !== undefined && slot !== 1 && old.day === w.day - 1
      ? old
      : schedule(w, slot)
  if (regionalBooks) openFleet(ships, plan.ids)
  plan.day = w.day
  // Closing can redirect military ships and transfer whole fleets.
  if (!slot) plan.groups = undefined
  else plan.groups ??= groups()
  schedules.delete(ships)
  daily.set(ships, plan)
  try {
    run()
    if (slot) schedules.set(ships, plan)
  } finally {
    daily.delete(ships)
  }
}

export function voyageIds(w: World) {
  const plan = daily.get(w.ships)
  if (!plan) return Object.keys(w.ships)
  for (const [id, until] of plan.freight) {
    if (w.day >= until) continue
    const owner = w.factions[id]
    if (owner) owner.lastFreightDay = w.day
  }
  return plan.awake
}

// Stable indices into the daily list, never the public manifest. Clear
// on load, date jumps and monthly route reassignment, just like awake.
export function voyageCalendar(w: World) {
  const plan = daily.get(w.ships)
  if (plan && plan.awake !== plan.ids) return plan
}

// A ship can disappear or turn around under the same ID. Readers always
// look up the current entry, even when querying the complete manifest.
export function shipIds(w: World): readonly string[] {
  return daily.get(w.ships)?.ids ?? Object.keys(w.ships)
}

// Yard deliveries can launch before the day's voyage checks.
export function addShip(w: World, ship: Ship) {
  replaceShip(w.ships, ship)
  const plan = daily.get(w.ships) ?? schedules.get(w.ships)
  if (plan) {
    plan.ids.push(ship.id)
    if (plan.awake !== plan.ids) plan.awake.push(ship.id)
  }
  return ship
}

// Only group IDs. Cargo, prices, owners and actual destinations are checked
// on the live ship by each reader. Preserve launch order within each list.
type Index = Map<string, string[]>
function append(index: Index, key: string | undefined, id: string) {
  if (!key) return
  const list = index.get(key)
  if (list) list.push(id)
  else index.set(key, [id])
}
// A foreign carrier commits a hull, but the original exporter finances
// the relay invoice. Keep ordinary voyages on the existing credit path.
export function payer(s: Pick<Ship, 'ownerId' | 'contract'>) {
  return s.contract?.relay ? (s.contract.seller ?? s.ownerId) : s.ownerId
}
function groups() {
  return {
    read: 0,
    owner: new Map<string, string[]>(),
    sponsored: new Map<string, string[]>(),
    bound: new Map<string, string[]>(),
    hulls: new Map<string, string[]>(),
    travelers: [] as string[],
    colonies: [] as string[],
  }
}
type Groups = ReturnType<typeof groups>

// A launch receives its manifest after addShip. Index it at the next query.
// With no active schedule or on closing day the callers scan the live list.
export function shipGroups(w: World) {
  const plan = daily.get(w.ships)
  const g = plan?.groups
  if (!plan || !g) return
  while (g.read < plan.ids.length) {
    const id = plan.ids[g.read++]
    const s = w.ships[id]
    if (!s) continue
    if (s.kind === 'colony') g.colonies.push(id)
    append(g.owner, s.ownerId, id)
    const exporter = payer(s)
    if (exporter !== s.ownerId) append(g.sponsored, exporter, id)
    if (s.travel) {
      g.travelers.push(id)
      continue
    }
    const dest = s.targetId,
      home = s.freighter?.home
    append(g.hulls, s.delivery ? dest : home, id)
    append(g.bound, dest, id)
    for (const p of s.parcels ?? [])
      if (p.stop) append(g.bound, p.stop.targetId, id)
    // turnAround reuses the ID. The return may call at a fuel depot first.
    if (home && home !== dest) append(g.bound, home, id)
    const depot = s.freighter?.refuel?.port
    if (depot && depot !== home && depot !== dest) append(g.bound, depot, id)
  }
  return g
}
