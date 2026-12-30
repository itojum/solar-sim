import type { Ship, World } from './types'

// Cargo, colonists and visitors share the same flight and arrival loops.
// Reserve slots for the next leg and clear them in place. The optional
// fields are not written to JSON until they have a value.
export function layOutShip(x: Ship): Ship {
  const row: { [K in keyof Required<Ship>]: Ship[K] } = {
    id: x.id,
    name: x.name,
    kind: x.kind,
    unmanned: x.unmanned,
    ownerId: x.ownerId,
    bodyId: x.bodyId,
    cargo: x.cargo,
    cost: x.cost,
    route: x.route,
    foundingTech: x.foundingTech,
    engine: x.engine,
    dvLeft: x.dvLeft,
    passengers: x.passengers,
    strength: x.strength,
    targetId: x.targetId,
    originId: x.originId,
    trade: x.trade,
    freighter: x.freighter,
    returnRoute: x.returnRoute,
    returnCost: x.returnCost,
    freightCr: x.freightCr,
    purpose: x.purpose,
    contract: x.contract,
    parcels: x.parcels,
    agreement: x.agreement,
    travel: x.travel,
    checkedLeg: x.checkedLeg,
    risk: x.risk,
    failureDay: x.failureDay,
    cover: x.cover,
    connects: x.connects,
    connection: x.connection,
    kit: x.kit,
    core: x.core,
    nutrientCargo: x.nutrientCargo,
    repairCargo: x.repairCargo,
    ring: x.ring,
    pensionYears: x.pensionYears,
    credentials: x.credentials,
    waitingFuel: x.waitingFuel,
    diverted: x.diverted,
    repatriated: x.repatriated,
    salvage: x.salvage,
    delivery: x.delivery,
    readyDay: x.readyDay,
    aidRecipient: x.aidRecipient,
    reliefBasis: x.reliefBasis,
    quote: x.quote,
    evacuation: x.evacuation,
    fundUnits: x.fundUnits,
    savings: x.savings,
    fare: x.fare,
    fareShares: x.fareShares,
    berths: x.berths,
    stayUntil: x.stayUntil,
    returning: x.returning,
    colonyChance: x.colonyChance,
  }
  return row
}

// Rebuild after every closing (ownership and military routes may change),
// on load, or on discontinuous time. Only already checked, uninterrupted
// legs can sleep. Every other ID stays in launch order for daily port work.
type Schedule = {
  day: number
  ids: string[]
  awake: string[]
  freight: Map<string, number>
  // One bit per launch, in manifest order. Sleep dates never extend the
  // calendar beyond the next closing, when ownership can change.
  ready: number[]
  alarms: (number[] | undefined)[]
  closing: number
  groups?: Groups
}
const schedules = new WeakMap<World['ships'], Schedule>()
const daily = new WeakMap<World['ships'], Schedule>()

function schedule(w: World, slot?: number): Schedule {
  const ids = Object.keys(w.ships)
  const freight = new Map<string, number>()
  if (slot === undefined) return { day: w.day, ids, awake: ids, freight, ready: [], alarms: [], closing: w.day }
  const closing = w.day + ((30 - slot) % 30)
  const awake = []
  for (const id of ids) {
    const s = w.ships[id],
      r = s.route
    if (
      !r ||
      !s.checkedLeg ||
      r.depart + 1 >= w.day ||
      r.arrive <= closing ||
      s.waitingFuel != null ||
      (s.failureDay !== undefined && s.failureDay <= closing)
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
  const ready = new Array<number>(Math.ceil(awake.length / 32)).fill(-1)
  return { day: w.day, ids, awake, freight, ready, alarms: [], closing }
}

export function withShipIds(
  w: World,
  run: (w: World, slot: number, cycle: number) => void,
  slot?: number,
  cycle = 1,
) {
  const ships = w.ships
  const old = schedules.get(ships)
  const plan =
    old && slot !== undefined && slot !== 1 && old.day === w.day - 1
      ? old
      : schedule(w, slot)
  plan.day = w.day
  // Closing can redirect military ships and transfer whole fleets.
  if (!slot) plan.groups = undefined
  else plan.groups ??= groups()
  schedules.delete(ships)
  daily.set(ships, plan)
  try {
    run(w, slot ?? 0, cycle)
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
  if (!plan || plan.awake === plan.ids) return
  const days = plan.closing - w.day
  const due = plan.alarms[days]
  if (due) {
    for (const i of due) plan.ready[i >>> 5] |= 1 << i
    plan.alarms[days] = undefined
  }
  return plan
}

export function sleepVoyage(plan: Schedule, i: number, until: number) {
  plan.ready[i >>> 5] &= ~(1 << i)
  if (until <= plan.closing)
    (plan.alarms[Math.floor(plan.closing - until)] ??= []).push(i)
}

// Find the next set bit, including the sign bit, in increasing launch order.
export function nextVoyage(plan: Schedule, i: number) {
  let word = i >>> 5
  let bits = plan.ready[word] & (-1 << i)
  while (!bits && ++word < plan.ready.length) bits = plan.ready[word]
  return bits ? word * 32 + 31 - Math.clz32(bits & -bits) : plan.awake.length
}

// A ship can disappear or turn around under the same ID. Readers always
// look up the current entry, even when querying the complete manifest.
export function shipIds(w: World): readonly string[] {
  return daily.get(w.ships)?.ids ?? Object.keys(w.ships)
}

// Yard deliveries can launch before the day's voyage checks.
export function addShip(w: World, ship: Ship) {
  w.ships[ship.id] = ship
  const plan = daily.get(w.ships) ?? schedules.get(w.ships)
  if (plan) {
    plan.ids.push(ship.id)
    if (plan.awake !== plan.ids) {
      if (!(plan.awake.length & 31)) plan.ready.push(-1)
      plan.awake.push(ship.id)
    }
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
