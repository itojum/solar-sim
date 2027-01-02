import { openUnionLedger } from './unionLedger'
import { reviewParentCultures } from './parentCulture'
import { openCultures, syncCultures } from './cultureLedger'
import { distributeBalances } from './incomeWasm'
import { closeInstitutions } from './institutionsWasm'
import { engine as wasm } from '../wasm/engine'
import { worldLedgers } from './shapes'
import { regionalBooks } from './regionalBooks'
import { withWorkplaces } from './workplaces'
import { closeCycles } from './cycle'
import { orbitalMetrology } from './orbitalIndustry'
import { planColonies } from './orbitalColony'
import { advanceOrbitalDepots } from './orbitalDepot'
import { redistributeEmptyGroups } from './households'
import { installOpeningTools } from './methods'
import { closeIncomeAccounts } from './incomeAssets'
import { closeOccupations } from './occupations'
import { groundArrivals } from './ground'
import { reviewContracts } from './companyContracts'
import { closeCompanies } from './companies'
import { closeAllPlots } from './closeAllPlots'
import { baseIndex } from './baseIndex'
import { reviewCycle, reviewNow } from './rotation'
import { withShipIds } from './shipIds'
import { buyForExport } from './warehouse'
import { surveyExports } from './exports'
import { openDeposits } from './ore'
import { auditBudgets } from './nationalAccounts'
import { creditMonth, type LoanBatch } from './credit'
import { captureInputs } from './quality'
import { migrate } from './migration'
import { serveStations } from './station'
import { closeDemography } from './demography'
import { countryEquipment } from '../data/countryEquipment'
import { earthCountries } from '../data/earthCountries'
import names from '../data/civilizations.json'
import { stepsPerTier } from '../data/technology'
import { initKnowledge, researchCapacity, selectProject } from './technology'
import { observeEconomy, traceMovement } from './observation'
import { reviewRecovery } from './industrialPolicy'
import {
  dissolveStates,
  updateBilateralTrade,
  reviewSovereignty,
} from './sovereignty'
import { seedFreighters, advanceYards } from './shipyard'
import { calibrateOpening } from './calibration'
import {
  initializeAccounts,
  productionMonth,
  postMonthlySales,
  closeAccounts,
} from './accounts'
import { closeBudget } from './budget'
import { reviewPolicies, tradeCalendar, withTariffBook } from './tariff'
import { reviewClosures } from './business'
import { commerce } from './commerce'
import { openProductionMonth, updateMarkets } from './market'
import { checkVoyages } from './voyage'
import { updateColony } from './stability'
import type { Base, OpeningMode, World } from './types'
import {
  openingQuotes,
  populationShares,
  regions,
  type City,
  type RegionId,
} from '../data/regions'
import { addPerson, newFaction, roles, START_DAY, record, pick } from './core'
import { found, economy, refresh, upgrade, research } from './economy'
import { arrivals, expand, resupply } from './logistics'
import { advanceTravel, scheduleTravel } from './travel'
import { emigrate } from './emigration'
import { exchange } from './trade'
import { conflicts, diplomacy, generations, secede } from './politics'
import { reviewFrontier } from './frontier'
import { institutions } from './institutions'
import { reviewSalvage } from './salvage'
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

import { dailyBatch } from '../wasm/utilities'
export function createWorld(seed: number, mode: OpeningMode = 'countries') {
  // Benchmark-only entrypoint. Use the regular TS scenario, including warmup.
  const w = initialize(seed, false, mode)
  if (Object.keys(w.factions).length !== 25 || Object.keys(w.bases).length !== 59)
    throw new Error('25 countries and 59 bases expected')
  return w
}
// Cold fixtures exercise first hiring, construction and settlement in isolation.
export function coldWorld(seed: number) {
  return initialize(seed, true)
}
function initialize(
  seed: number,
  cold: boolean,
  mode: OpeningMode = false,
): World {
  // Build both worlds from the same seed. Rehearsal needs an independent
  // RNG and ledgers with the same field and array layouts as regular play.
  const w = openingWorld(seed, cold, mode)
  const rehearsal = openingWorld(seed, cold, mode)
  calibrateOpening(w, rehearsal, cold ? step : undefined)
  for (const b of Object.values(w.bases)) closeOccupations(b)
  closeIncomeAccounts(w)
  if (w.scenario === 'countries') {
    openCultures(w)
    openUnionLedger(w)
  }
  return w
}
function openingWorld(seed: number, cold: boolean, mode: OpeningMode) {
  const useCountries = mode === 'countries'
  const randomNations = mode === true
  const w: World = {
    day: START_DAY,
    seed,
    researchSteps: stepsPerTier,
    ...(useCountries && { scenario: 'countries' as const }),
    randomNations,
    rngState: seed >>> 0,
    factions: {},
    bases: {},
    ships: {},
    people: {},
    relations: {},
    chronicle: [],
    movementHistory: { since: START_DAY, aboard: {}, years: {} },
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
    // Reserve the ledgers that otherwise extend World during the first
    // closings. Undefined entries remain absent from JSON until first use.
    ...worldLedgers,
  }
  const ids = Object.keys(regions) as RegionId[]
  const roots = [...names.roots],
    openings = [...ids]
  function draw<T>(pool: T[]) {
    const item = pick(w, pool)
    pool.splice(pool.indexOf(item), 1)
    return item
  }
  const templates = useCountries ? earthCountries.map((c) => c.region) : ids
  const countries = templates.map((region, i) => {
    const country = useCountries ? earthCountries[i] : undefined
    const name = randomNations
      ? draw(roots) + pick(w, names.suffixes)
      : (country?.name ?? region)
    const [installed, field, studies] =
      regions[randomNations ? draw(openings) : region].opening
    const f = newFaction(
      w,
      name,
      'b' + i,
      country?.color ?? regions[region].color,
    )
    if (country) f.countryId = country.id
    f.region = region
    if (!randomNations && !cold)
      f.priceTerms = {
        index: country
          ? countryEquipment[country.id].index
          : openingQuotes[region],
      }
    for (const design of installed) f.tech[design] = 2
    initKnowledge(f).count[field] += studies
    addPerson(w, f, pick(w, roles.slice(0, 3)))
    return f
  })
  // Capitals first. Reverse the second pass so each nation has both
  // industrial portfolios (registerFactories uses the site's parity).
  function settleCity(
    f: (typeof countries)[number],
    city: City,
    population: number,
  ) {
    const region = regions[f.region!]
    const b = found(w, f, 'city', 'earth', city, population)
    if (!randomNations && !cold) {
      const [machines, offices, farm] = f.countryId
        ? countryEquipment[f.countryId].tools
        : region.tools
      installOpeningTools(b, f, [machines, city.officeTools ?? offices, farm])
    }
    return b
  }
  if (useCountries) {
    const order = countries.map((_, i) => i)
    for (let slot = 0; slot < 3; slot++) {
      for (const i of slot === 1 ? [...order].reverse() : order) {
        const country = earthCountries[i]
        const city = country.cities[slot]
        if (!city) continue
        const crew = country.id === 'us' && slot === 0 ? 12 : 0
        const b = settleCity(
          countries[i],
          {
            ...city,
            shipyard: slot < 2,
            capitalShare: country.cities[0].share,
            linesPerThousand: countryEquipment[country.id].linesPerThousand,
          },
          city.population - crew,
        )
        b.cityId = city.id
      }
    }
  } else if (wasm?.world) {
    for (const { nation, city, population } of wasm.world.founders) {
      const f = countries[nation]
      settleCity(f, regions[f.region!].cities[city], population)
    }
  } else {
    const reverse = [...countries].reverse()
    const slots = Math.max(
      ...Object.values(regions).map((r) => r.cities.length),
    )
    for (let slot = 0; slot < slots; slot++) {
      for (const f of slot === 1 ? reverse : countries) {
        const region = regions[f.region!]
        const city: City | undefined = region.cities[slot]
        if (!city) continue
        const percent = populationShares[region.cities.length][slot]
        const population = region.millions * percent * 10_000
        settleCity(f, city, population)
      }
    }
  }
  const station = found(
    w,
    useCountries ? countries.find((f) => f.countryId === 'us')! : w.factions.f0,
    'station',
    'earth',
    'アーク軌道ステーション',
    12,
  )
  record(
    w,
    'start',
    useCountries
      ? '地球上に25か国、58都市。軌道上の12人を含む総人口は5,494,959,736人'
      : '地球上に' + countries.length + 'の地域国家が共存。総人口は82億人',
    Object.keys(w.factions),
    'earth',
  )
  record(
    w,
    'development',
    station.name + 'に12人が着任',
    [station.ownerId, station.id],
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
  return w
}

// Advance by exactly one day. Stagger monthly planning across a 30-day cycle.
// IDs are serial and never reassigned, so serialization preserves each AI's phase.
export function step(w: World) {
  const slot = wasm?.world
    ? wasm.world.advanceDay(w)
    : (++w.day - START_DAY) % 30
  if (wasm?.world && !wasm.resident) wasm.world.state.enter(w, !slot)
  if (w.orbitalDepots) advanceOrbitalDepots(w)
  tradeCalendar(w)
  groundArrivals(w)
  reviewClosures(w)
  let yards: Base[] | undefined
  const bases = baseIndex(w).all
  const utilities = dailyBatch(wasm?.world)
  const { day, wars } = w
  if (utilities) {
    const emergencies: Base[] = []
    for (let i = 0; i < bases.length; i++) {
      const b = bases[i]
      utilities.prepare(bases, i, day, wars)
      if (utilities.apply(b, day) && slot) emergencies.push(b)
      if (b.cultures) syncCultures(w, b)
      if (b.shipOrders?.length) (yards ??= []).push(b)
    }
    for (const b of emergencies) refresh(b, w.factions[b.ownerId])
  } else {
    // War targets cannot change until after all today's shifts. Do not
    // allocate a predicate or scan the same list at every settlement.
    const target = wars[0]?.targetId
    const targets = wars.length > 1 ? new Set(wars.map(war => war.targetId)) : undefined
    for (let i = 0; i < bases.length; i++) {
      const b = bases[i]
      const attacked = targets ? targets.has(b.id) : target === b.id
      if (economy(b, day, attacked) && slot) refresh(b, w.factions[b.ownerId])
      if (b.cultures) syncCultures(w, b)
      if (b.shipOrders?.length) (yards ??= []).push(b)
    }
  }
  if (yards) advanceYards(w, yards)
  const finish = () => finishDay(w, slot, reviewCycle(bases.length))
  withShipIds(w, slot ? finish : () => withWorkplaces(finish), slot)
}

function closeMonth(w: World, cycle: number) {
  // Only the TS production and clearing phases share append-only IDs.
  // Keep their payment schedules separate and discard IDs before creditMonth.
  const loans: LoanBatch | undefined = wasm?.world ? undefined : new Map()
  productionMonth(w, cycle, false, openProductionMonth(w), loans)
  const sites = baseIndex(w).all
  if (wasm?.world) closeInstitutions(wasm.world, w, sites)
  for (const b of sites) {
    if (!wasm?.world) {
      institutions(w, b, w.factions[b.ownerId])
      if (b.orbitalLink?.crew) orbitalMetrology(w, b)
    }
    if (b.plant) captureInputs(b.plant)
  }
  // Profits, ownership and plot results are final. Salvage and warrant
  // release do not change them before the budget consumes this closing.
  const taxes = regionalBooks && !wasm?.world
    ? { payments: {}, bidders: new Map() }
    : undefined
  postMonthlySales(w, () => {
    withTariffBook(w, () => {
      const orders = commerce(w, cycle, loans)
      surveyExports(w, orders)
      buyForExport(w)
    })
    updateBilateralTrade(w)
    closeAccounts(w, taxes)
  })
  reviewSalvage(w)
  closeBudget(w, true, taxes)
  auditBudgets(w)
  creditMonth(w)
  closeAllPlots(w)
  closeCompanies(w)
  closeCycles(w)
  if (w.companyPriority || w.priority) reviewContracts(w)
  if (wasm?.world) distributeBalances(wasm.world, baseIndex(w).all)
  else for (const b of baseIndex(w).all)
    if (b.households) redistributeEmptyGroups(b.households, true)
  closeIncomeAccounts(w)
  migrate(w)
  serveStations(w)
  planColonies(w)
  const residents = baseIndex(w).all
  closeDemography(residents, w.autonomyStudy)
  observeEconomy(w)
  reviewPolicies(w)
  conflicts(w)
  reviewSovereignty(w)
  dissolveStates(w)
  generations(w)
  if (w.commonEducation) reviewParentCultures(w)
}

function finishDay(w: World, slot: number, cycle: number) {
  const { ports, passengers } = checkVoyages(w)
  arrivals(w, ports)
  if (passengers.length) advanceTravel(w, passengers)
  if (!slot) closeMonth(w, cycle)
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
    let changed = false
    for (const b of homes) {
      updateColony(w, b)
      upgrade(w, b, f, reviewNow(b, w.day, cycle))
      traceMovement(w, b, f)
      secede(w, b, f)
      resupply(w, b)
      exchange(w, b)
      if (b.ownerId !== id) changed = true
    }
    const current = changed ? homes.filter((b) => b.ownerId === id) : homes
    expand(w, f, current)
    diplomacy(w, f, current)
    scheduleTravel(w, f, current)
    emigrate(w, f, current)
  }
}
export { worldProductivity } from './industryProductivity'

export { watchEmployerHires } from './servicePlots'
