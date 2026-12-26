import { baseIndex } from './baseIndex'
import { reviewCycle, reviewNow } from './rotation'
import { withShipIds } from './shipIds'
import { surveyExports } from './exports'
import { openDeposits } from './ore'
import { auditBudgets } from './nationalAccounts'
import { creditMonth } from './credit'
import { captureInputs } from './quality'
import { migrate } from './migration'
import { serveStations } from './station'
import { seedAgeStructure, demographicMonth } from './demography'
import { researchCapacity, selectProject } from './technology'
import { observeEconomy, traceMovement } from './observation'
import { reviewRecovery } from './industrialPolicy'
import {
  dissolveStates,
  updateBilateralTrade,
  reviewSovereignty,
} from './sovereignty'
import { seedFreighters, advanceYards } from './shipyard'
import { calibrateOpening } from './calibration'
import { initializeAccounts, productionMonth, closeAccounts } from './accounts'
import { closeBudget } from './budget'
import { reviewPolicies, tradeCalendar, withTariffBook } from './tariff'
import { reviewClosures } from './business'
import { commerce } from './commerce'
import { updateMarkets } from './market'
import { checkVoyages } from './voyage'
import { updateColony } from './stability'
import type { Base, World } from './types'
import names from '../data/civilizations.json'
import {
  addPerson,
  newFaction,
  roll,
  roles,
  START_DAY,
  record,
  pick,
} from './core'
import { found, economy, upgrade, research } from './economy'
import { arrivals, expand, resupply } from './logistics'
import { advanceTravel, scheduleTravel } from './travel'
import { emigrate } from './emigration'
import { exchange } from './trade'
import { conflicts, diplomacy, generations, secede } from './politics'
import { reviewFrontier } from './frontier'
import { institutions } from './institutions'
export * from './types'
export { stats } from './economy'
export { intervene } from './commands'
export {
  resources,
  techs,
  roles,
  bodyNames,
  techNames,
  resourceNames,
  dvLimit,
  START_DAY,
  relationKey,
} from './core'

export function createWorld(seed: number) {
  return initialize(seed, false)
}
// Cold fixtures exercise first hiring, construction and settlement in isolation.
export function coldWorld(seed: number) {
  return initialize(seed, true)
}
function initialize(seed: number, cold: boolean): World {
  const w: World = {
    day: START_DAY,
    seed,
    rngState: seed >>> 0,
    factions: {},
    bases: {},
    ships: {},
    people: {},
    relations: {},
    chronicle: [],
    wars: [],
    flows: {},
    commands: [],
    serial: 0,
    activePeople: [],
    kits: true,
    plants: true,
    exportsPaid: true,
    cargoBooks: true,
    pantries: true,
    extraction: openDeposits(),
  }
  const count = 5 + Math.floor(roll(w) * 4)
  const roots = [...names.roots],
    cities = [...names.cities]
  const weights = Array.from({ length: count }, () => 0.65 + roll(w) * 0.7)
  const total = weights.reduce((a, b) => a + b, 0)
  let people = 8_200_000_000
  for (let i = 0; i < count; i++) {
    const pop =
      i === count - 1
        ? people
        : Math.round((8_200_000_000 * weights[i]) / total)
    people -= pop
    const name =
      roots.splice(Math.floor(roll(w) * roots.length), 1)[0] + names.suffixes[i]
    const f = newFaction(w, name, 'b' + i, names.colors[i])
    addPerson(w, f, pick(w, roles.slice(0, 3)))
    const city =
      cities.splice(Math.floor(roll(w) * cities.length), 1)[0] + '都市圏'
    found(w, f, 'city', 'earth', city, pop)
  }
  seedAgeStructure(Object.values(w.bases), seed)
  const station = found(
    w,
    w.factions.f0,
    'station',
    'earth',
    'アーク軌道ステーション',
    12,
  )
  record(
    w,
    'start',
    '地球上に' + count + 'つの勢力が共存。総人口は82億人',
    Object.keys(w.factions),
    'earth',
  )
  record(
    w,
    'development',
    station.name + 'に12人が着任',
    ['f0', station.id],
    'earth',
  )
  record(w, 'start', '各勢力が太陽系の開拓に向けて研究を開始', [], 'earth')
  updateMarkets(w)
  initializeAccounts(w)
  reviewPolicies(w)
  seedFreighters(w)
  for (const f of Object.values(w.factions)) {
    const homes = Object.values(w.bases).filter((b) => b.ownerId === f.id)
    researchCapacity(f, homes)
    f.project = selectProject(w, f, homes)
  }
  calibrateOpening(w, cold ? step : undefined)
  return w
}

// Advance by exactly one day. Stagger monthly planning across a 30-day cycle.
// IDs are serial and never reassigned, so serialization preserves each AI's phase.
export function step(w: World) {
  w.day++
  const slot = (w.day - START_DAY) % 30
  tradeCalendar(w)
  reviewClosures(w)
  const yards: Base[] = []
  const bases = baseIndex(w).all
  for (const b of bases) {
    economy(
      b,
      w.day,
      w.wars.length > 0 && w.wars.some((war) => war.targetId === b.id),
    )
    if (b.shipOrders?.length) yards.push(b)
  }
  if (yards.length) advanceYards(w, yards)
  withShipIds(w, () => finishDay(w, slot, reviewCycle(bases.length)), slot)
}

function finishDay(w: World, slot: number, cycle: number) {
  const { ports, passengers } = checkVoyages(w)
  arrivals(w, ports)
  advanceTravel(w, passengers)
  if (!slot) {
    updateMarkets(w)
    productionMonth(w, cycle)
    for (const id in w.bases) {
      const b = w.bases[id]
      institutions(w, b, w.factions[b.ownerId])
      if (b.plant) captureInputs(b.plant)
    }
    withTariffBook(w, () => {
      commerce(w, cycle)
      surveyExports(w)
    })
    updateBilateralTrade(w)
    closeAccounts(w)
    closeBudget(w)
    auditBudgets(w)
    creditMonth(w)
    migrate(w)
    serveStations(w)
    for (const b of baseIndex(w).all) demographicMonth(b)
    observeEconomy(w)
    reviewPolicies(w)
    conflicts(w)
    reviewSovereignty(w)
    dissolveStates(w)
    generations(w)
  }
  // Freeze the planning boundary so a same-day secession cannot take
  // another turn. Serial IDs are contiguous and never deleted.
  let limit = slot
  while (w.factions['f' + limit]) limit += 30
  for (let i = slot; i < limit; i += 30) {
    const id = 'f' + i
    const f = w.factions[id]
    if (f.mergedInto) continue
    const homes = baseIndex(w).byOwner.get(id) ?? []
    reviewRecovery(w, f, homes)
    research(w, f, homes)
    reviewFrontier(w, f, homes)
    for (const b of homes) {
      updateColony(w, b)
      upgrade(w, b, f, reviewNow(b, w.day, cycle))
      traceMovement(w, b, f)
      secede(w, b, f)
      resupply(w, b)
      exchange(w, b)
    }
    const current = homes.filter((b) => b.ownerId === id)
    expand(w, f, current)
    diplomacy(w, f, current)
    scheduleTravel(w, f, current)
    emigrate(w, f, current)
  }
}
