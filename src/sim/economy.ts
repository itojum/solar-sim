import { reviewCapacity } from './industry'
import {
  emergencyRate,
  observingLosses,
  allocateLosses,
} from './shortageDeaths'
import { layOutBase } from './shapes'
import { collectedWater, harvest } from './subsistence'
import { batchDays, resumeBatch } from './operationBatch'
import { invalidateBases } from './baseIndex'
import { diggingAt } from './ore'
import { equipColony, localTech } from './localTech'
import { census, planPopulation } from './demography'
import { regions } from '../data/regions'
import { openingAges } from '../data/ageProfiles'
import { asteroids } from '../data/asteroids'
import { deposit, gravityPenalty, ringSeats, type Ring } from './frontier'
import { dispatchGrid, prepareGrid } from './grid'
import { initializeMethods, installedTech, reviewMethods } from './methods'
import { planSupply, operateSupply } from './localSupply'
import { usage } from './households'
import { reconcileWorkforce } from './labor'
import { basicRate, siteScale } from './basicCatalog'
import { supportLimits, birthReserve } from './support'
import { dome, usableCapacity } from './habitat'
import { mixProduction } from './costing'
import { initializePlant } from './accounts'
import { canGrow, cityBirthFactor, initStability } from './stability'
import {
  operatingUnits,
  installed,
  processYield,
  operatingInputs,
  refiningInput,
  dailyLoad,
} from './industry'
import { operateFacilities, starterCapacity } from './facilities'
import { miningDemand, miningFacilities, mine } from './mining'
import { localWeather, weather } from './weather'
import { expired, localShelfLife, storeDays } from './spoilage'
import { rations } from './materialId'
import data from '../data/economy.json'
import type { Base, World, Faction } from './types'
import { empty, resources, clamp, bodies, roll, YEAR, techs } from './core'

// The site as it stands on landing day, before stores and a plant are set up.
// It is not part of the world yet, so planners can use it as a forecast.
export function outline(
  w: World,
  owner: Faction,
  kind: Base['kind'],
  bodyId: string,
  site: string | import('../data/regions').City,
  population: number,
  distance = 0,
  ring?: Ring,
  foundingTech?: Faction['tech'],
) {
  const unmanned = kind === 'colony' && population === 0
  const id = 'b' + Object.keys(w.bases).length
  const index = Number(id.slice(1))
  const city = typeof site === 'string' ? undefined : site
  const facilities: Base['facilities'] = []
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    facilities.push({
      type: unmanned ? miningFacilities[i] : data.resources[r].facility,
      level: kind === 'city' ? (r === city?.specialty ? 5 : 3) : 1,
    })
  }
  const b = layOutBase({
    id,
    escapeSeats: kind === 'colony' ? population : undefined,
    cityFocus: city?.focus,
    earthShare: kind === 'city' ? population / 8_200_000_000 : undefined,
    weather: localWeather(kind, index, city?.coordinates),
    damage: 0,
    climateSeed: (Math.imul(index + 1, 2654435761) ^ w.seed) >>> 0 || 1,
    normalEnergy: 0,
    energyDelta: 0,
    foodDelta: 0,
    normalFood: 0,
    normalProduction: 0,
    cooling: 0,
    kind,
    unmanned,
    bodyId,
    name: typeof site === 'string' ? site : site.name,
    ownerId: owner.id,
    population: unmanned ? 0 : population,
    distance,
    founded: w.day,
    identity: 0,
    unrest: unmanned ? 0 : Math.round(roll(w) * 12),
    stock: empty(),
    reserves: empty(),
    balance: empty(),
    growth: 0,
    production: 0,
    shortages: 0,
    capacity: unmanned
      ? 0
      : kind === 'city'
        ? population * 1.55
        : kind === 'station'
          ? Math.max(40, population)
          : starterCapacity(bodyId, population),
    facilities,
  })
  if (!unmanned) b.habitat = { type: dome, level: kind === 'city' ? 3 : 1 }
  if (kind === 'colony') equipColony(b, foundingTech ?? owner.tech)
  if (ring) {
    b.ring = ring
    b.capacity = ringSeats(ring)
  } else if (unmanned && asteroids[bodyId]) b.deposit = deposit(w.seed, bodyId)
  initStability(w, b)
  if (city && kind === 'city' && owner.region)
    Object.assign(
      census(b),
      openingAges(owner.region, id === owner.capitalId, city.capitalShare),
    )
  // Keep the two founding shipyards per country. Other cities can build later.
  if (
    kind === 'city' &&
    (city?.shipyard ??
      (!city ||
        !owner.region ||
        regions[owner.region].cities
          .slice(0, 2)
          .some((c) => c.name === city.name)))
  )
    b.facilities.push({ type: '造船所', level: 1 })
  // Set installed capacity before the first stock and production forecast.
  if (city?.linesPerThousand !== undefined)
    b.industry = (population / 1000) * city.linesPerThousand
  const openingCapacity = Array<number>(resources.length).fill(0)
  refresh(b, owner, openingCapacity)
  return { b, openingCapacity }
}
export function found(...site: Parameters<typeof outline>) {
  const [w, owner, kind] = site
  const { b, openingCapacity } = outline(...site)
  const { id, unmanned } = b
  weather(b, w.day)
  for (const r of resources)
    b.stock[r] =
      b.reserves[r] *
      (kind === 'station'
        ? 0.4
        : kind === 'city'
          ? data.resources[r].initial
          : 0.82)
  if (unmanned) b.stock.food = 0
  if (kind === 'city') refresh(b, owner, openingCapacity)
  w.bases[id] = b
  invalidateBases(w)
  initializePlant(w, b)
  if (owner.knowledge) initializeMethods(b, owner)
  // Founding rates are computed before the opening stock and plant exist.
  if (b.plant?.available) {
    for (let i = 0; i < resources.length; i++)
      b.plant.available[i] = openingCapacity[i]
    limitRefining(b, b.plant.available)
  }
  return b
}

export function populationConditions(b: Base, f: Faction) {
  const city = b.kind === 'city',
    station = b.kind === 'station'
  // Deaths continue even where a family cannot safely raise a child.
  const capacity = usableCapacity(b, f)
  const limits = b.unmanned || station ? undefined : supportLimits(b, f)
  b.localLimits = limits
  const space = clamp(
    (capacity - b.population - (b.visitors ?? 0)) / Math.max(1, capacity),
    1,
  )
  const care = availability(b, 28)
  const attrition = city
    ? 0.008
    : station
      ? 0
      : 0.008 +
        Math.max(0, 55 - (b.stability ?? 32)) * 0.00036 +
        b.damage * 0.024 +
        gravityPenalty(b)
  // Whether children can be raised safely here. How many are wanted depends on
  // prosperity, by the same rule in cities and colonies.
  const safety =
    !city && (space <= 0 || !canGrow(b))
      ? 0
      : city
        ? cityBirthFactor(b)
        : (0.85 + 0.15 * clamp(((b.stability ?? 65) - 65) / 35, 1)) *
          Math.min(1, space / 0.09) *
          birthReserve(b)
  return { limits, space, care, safety, attrition }
}
function updatePopulation(b: Base, f: Faction) {
  const { limits, space, care, safety, attrition } = populationConditions(b, f)
  planPopulation(b, f, space, care, safety, attrition)
  return limits
}

// A passenger or a migrant changes today's local consumption and labor supply,
// not the shifts already scheduled. Rebuild from gross output so repeated
// arrivals do not accumulate rounding errors or charge refinery inputs twice.
export function residentsChanged(b: Base, f: Faction) {
  const plan = b.plant?.plan
  if (!plan || b.status === 'abandoned' || b.status === 'evacuating')
    return refresh(b, f)
  if (b.unmanned) return
  b.operationBatch = undefined
  if (b.labor) reconcileWorkforce(b)
  updatePopulation(b, f)
  const pop = Math.max(0.02, b.population / 1000)
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    b.balance[r] =
      plan[i] / 30 -
      pop * data.resources[r].demand * usage(b, i) -
      (b.industrialInputs?.[r] ?? 0)
  }
}

// Schedule a 30-day run at closing, on founding or after an exceptional event.
// Daily operation meters actual output independently of the scheduled amount.
export function refresh(
  b: Base,
  f: Faction,
  opening?: number[],
  closing = false,
) {
  b.operationBatch = undefined
  const available = opening ?? b.plant?.available
  if (b.labor) reconcileWorkforce(b)
  if (b.status === 'abandoned') {
    available?.fill(0)
    return
  }
  planSupply(b, f, closing)
  const cycle = b.cycles
  const farm = installedTech(b, 3, f)
  const output = b.ring ? [0, 0, 1.15, 0.7, 0] : bodies[b.bodyId].yield
  const pop = Math.max(0.02, b.population / 1e3)
  const city = b.kind === 'city',
    station = b.kind === 'station'
  let production = 0,
    potential = 0,
    refined = 0
  const limits = updatePopulation(b, f)
  const industry = operatingUnits(b, f)
  const powerTech = installedTech(b, 2, f).energy ?? 1
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    const need = b.unmanned
      ? miningDemand[r]
      : pop * data.resources[r].demand * usage(b, i)
    const tech =
      r === 'water' || r === 'food'
        ? installedTech(b, i, f).life
        : r === 'metal'
          ? installedTech(b, 1, f).mining
          : r === 'energy'
            ? powerTech
            : installedTech(b, 4, f).propulsion
    const yieldRatio = station ? [0, 0, 1.3, 0.14, 0][i] : output[i]
    // Once reactors and closed habitats exist, local output is no longer
    // proportional to sunlight or to accessible surface water alone.
    let generation = yieldRatio
    if (b.deposit && r === 'metal') {
      const d = b.deposit
      generation *=
        d.remaining > 0 && d.method !== '撤退'
          ? d.grade * 1.95 * (d.method === '現地精錬' ? 1.12 : 1)
          : 0
    }
    if (!city && !station) {
      if (r === 'energy') generation += 0.19 * Math.max(0, powerTech - 2)
      if (r === 'water' && cycle?.ice) generation *= 1.25
      if (r === 'food' && cycle?.farm !== '温室栽培')
        generation += 0.13 * (farm.life - 1) * Math.max(0, 1 - yieldRatio)
      if (r === 'fuel' && cycle?.electrolysis)
        generation = Math.max(0.95, generation)
    }
    if (r === 'food' && cycle) {
      generation *=
        0.62 + 0.38 * (cycle.fertilizer + (cycle.recoveredNutrients ?? 0))
    }
    const lineRate =
      r === 'food' || r === 'water'
        ? data.resources[r].output
        : data.resources[r].demand
    const potentialOutput =
      (b.unmanned ? miningDemand[r] / 100 : lineRate) *
      industry *
      processYield(b, f, r) *
      generation *
      (r === 'metal' ? 1 / diggingAt(b, 1) : 1) *
      (siteScale(b, i) +
        (tech - 1) * 0.055 +
        (!city && r === 'food' ? farm.terraform * 0.04 : 0))
    const rated =
      limits && (r === 'food' || r === 'water' || r === 'energy')
        ? Math.min(limits[r], potentialOutput)
        : potentialOutput
    // Reduce shifts when storage fills. Leave headroom for monthly
    // maintenance, local contracts, variable weather and spot exports.
    const days = city ? 270 : 960
    b.reserves[r] = Math.max(
      1,
      Math.max(
        need,
        (b.unmanned ? miningDemand[r] / 100 : data.resources[r].demand) *
          installed(b),
      ) * days,
    )
    const plant = b.plant
    // Food rots, so count what residents and food factories use now.
    // Empty homes do not eat.
    if (r === 'food' && !b.unmanned)
      b.reserves[r] = Math.max(
        1,
        (need + (plant?.inputs[i] ?? 0) / 30) * storeDays(b),
      )
    const forecast = Math.max(need, (plant?.forecast?.[i] ?? 0) / 30)
    const estimate = plant?.productionCost?.[i]
    const recovery =
      estimate && plant
        ? (plant.price[i] - (plant.freight?.[i] ?? 0)) / estimate
        : 1
    // Forecast orders still stand. Only profitable lines plan speculative
    // replenishment, irrespective of the good or the size of the shortfall.
    const dispatch =
      forecast +
      (recovery >= 1 ? Math.max(0, b.reserves[r] - b.stock[r]) / 60 : 0)
    const shifts =
      recovery < 0.48 ? 0.8 : recovery < 0.85 ? 0.8 + 0.2 * recovery : 1
    // A plant schedules shifts against the requested dispatch. Idle capacity
    // cannot substitute for a missing workshop or its suspended workforce.
    const setup = (i === 3 && cycle?.farmSetup) || (i === 4 && cycle?.fuelSetup)
    const rate = basicRate(b, i) * (setup ? 29 / 30 : 1)
    // A mine on shorter shifts can still fill small orders in full.
    // Apply staffing to capacity only, never to the customer's order twice.
    const made = Math.min(rated * shifts * rate, dispatch) * (1 - b.damage)
    // A full store reduces dispatch but does not remove the installed line.
    if (available) available[i] = 30 * rated * shifts * rate * (1 - b.damage)
    if (plant?.plan) plant.plan[i] = 30 * made
    if (plant?.halted) plant.halted[i] = !(made > 0)
    potential += rated
    if (cycle && r === 'water') cycle.extracted = made
    if (cycle && r === 'fuel') cycle.fuel = made
    if (r === 'metal') refined = made
    if (r === 'food') b.normalFood = made
    if (r === 'energy') b.normalEnergy = made
    b.balance[r] = made - need
    production += made
  }
  // Do not carry yesterday's weather gains through a shutdown.
  if (!b.normalEnergy) b.energyDelta = 0
  if (!b.normalFood) b.foodDelta = 0
  operatingInputs(b, refined)
  if (available && !opening) limitRefining(b, available)
  b.utilization =
    potential > 0 ? (production / potential) * (industry / installed(b)) : 0
  prepareGrid(b, powerTech)
  b.cooling = b.works?.localControl ?? 0
  b.normalProduction = production
  b.production = Math.max(0, production + b.energyDelta + b.foodDelta)
}
// Credit power, fuel and coolant produced during the period after other
// users have drawn their share. Add back the scheduled refinery consumption
// before computing an independent upper bound for metal output.
const refineryInputs = ['energy', 'water', 'fuel'] as const
function limitRefining(b: Base, available: number[] | Float64Array) {
  const cost = b.industrialInputs
  if (!cost?.energy || available[1] <= 0) return
  const run = cost.energy / refiningInput(b)
  for (const r of refineryInputs) {
    const supply =
      b.stock[r] + 30 * (b.balance[r] + cost[r]) - (b.maintenance?.[r] ?? 0)
    available[1] = Math.min(available[1], (Math.max(0, supply) * run) / cost[r])
  }
}
// Fixed keys avoid polymorphic property accesses in the innermost loop (~12M per 200y).
export function economy(
  b: Base,
  day: number,
  underAttack = false,
) {
  if (underAttack || b.status === 'abandoned') b.operationBatch = undefined
  const damage = b.damage
  weather(b, day)
  if (b.status === 'abandoned') return
  const s = b.stock,
    r = b.reserves,
    v = b.balance
  const water = s.water,
    metal = s.metal,
    energy = s.energy,
    food = s.food,
    fuel = s.fuel
  const plan = b.operationBatch
  const light = b.energyDelta
  const grid = b.grid,
    charge = grid?.charge,
    cycle = b.cycles,
    cost = b.industrialInputs,
    plant = b.plant
  const reuse = plan && resumeBatch(b, day, plan)
  let idle = 0
  let householdWater: number, householdEnergy: number,
    householdFood: number, householdFuel: number
  if (reuse) {
    householdWater = plan.waterDemand
    householdEnergy = plan.powerDemand
    householdFood = plan.foodDemand
    householdFuel = plan.fuelDemand
  } else {
    if (grid) dispatchGrid(b, day)
    idle = 1 - dailyLoad(b)
    const scale = Math.max(0.02, b.population / 1000)
    const needs = data.resources
    householdWater = b.unmanned
      ? miningDemand.water
      : needs.water.demand * scale * usage(b, 0)
    householdEnergy = needs.energy.demand * scale * usage(b, 2)
    householdFood = needs.food.demand * scale * usage(b, 3)
    householdFuel = needs.fuel.demand * scale * usage(b, 4)
    if (cycle) operateSupply(b, cycle, 1 - idle, householdWater)
  }
  if (idle && cost) {
    s.water += idle * cost.water
    s.energy += idle * cost.energy
    s.fuel += idle * cost.fuel
    if (!b.unmanned) {
      const lost = idle * (cost.energy / refiningInput(b))
      s.metal = clamp(s.metal + v.metal - lost, Math.max(metal, r.metal))
      b.production = Math.max(0, b.production - lost)
    }
  }
  // Measure unserved demand before clipping stocks to zero.
  const netWater = s.water + v.water
  const netEnergy = s.energy + v.energy + b.energyDelta
  const dry = Math.max(0, -netWater)
  const outage = Math.max(0, -netEnergy)
  // Families eat their own harvest first. Only the remaining need draws
  // from the store or enters commercial invoices.
  const home = b.labor?.growers ? harvest(b, householdFood) : 0
  const netFood = s.food + v.food + b.foodDelta + home
  const missing = Math.max(0, -netFood)
  // Preserved food replaces the missing meals while it lasts.
  const pantry = missing > 0 && !b.unmanned ? plant?.stock : undefined
  const opened = pantry ? Math.min(missing, pantry[rations]) : 0
  if (opened) pantry![rations] -= opened
  const famine = missing - opened
  // Imports may lift a store above its size. It is used up before the wells and
  // mines go back to work.
  s.water = clamp(netWater, Math.max(water - householdWater, r.water))
  if (!b.unmanned && !idle)
    s.metal = clamp(s.metal + v.metal, Math.max(metal, r.metal))
  // Closing city districts lowers future storage targets. Keep previously
  // accumulated supplies until consumption draws down the surplus.
  s.energy = clamp(
    netEnergy,
    energy > r.energy && b.kind === 'city' ? energy : r.energy,
  )
  // A smaller target stops new storage. Food already in store only decays.
  const meals = clamp(netFood, Math.max(food, r.food))
  const eaten = b.unmanned ? 0 : Math.max(0, householdFood - home - missing)
  const spoiled = b.unmanned
    ? 0
    : expired(meals, eaten + (plant?.inputs[3] ?? 0) / 30, localShelfLife(b))
  s.food = Math.max(0, meals - spoiled)
  s.fuel = clamp(
    s.fuel + v.fuel,
    fuel > r.fuel && b.kind === 'city' ? fuel : r.fuel,
  )
  const mineUse = b.unmanned ? mine(b, 1 - idle) : undefined
  // Inventory change plus actual consumption gives realized output. Exclude
  // imports, shipments and curtailed output when stores are full.
  const m = b.meter
  if (m) {
    const demand = b.unmanned ? miningDemand : undefined
    const load = 1 - idle
    meterFlow(
      plant,
      water,
      m,
      0,
      s.water - water,
      Math.max(
        0,
        (demand?.water ?? householdWater) - dry - (cycle?.recycled ?? 0),
      ),
      (cost?.water ?? 0) * load +
        (cycle?.waterInput ?? 0) +
        (grid?.feed ?? 0),
      b.unmanned,
    )
    meterFlow(
      plant,
      metal,
      m,
      1,
      s.metal - metal,
      // Manned metal consumption is booked by recipe, construction and
      // upkeep when withdrawn. Only an automated mine has a daily draw.
      mineUse ?? 0,
      0,
      b.unmanned,
    )
    meterFlow(
      plant,
      energy,
      m,
      2,
      s.energy - energy,
      Math.max(0, (demand?.energy ?? householdEnergy) - outage),
      (cost?.energy ?? 0) * load + (cycle?.powerInput ?? 0),
      b.unmanned,
    )
    meterFlow(
      plant,
      food,
      m,
      3,
      s.food - food,
      // Decay leaves the store like a delivery, but nobody eats or buys it.
      demand ? Math.max(0, demand.food - missing) : eaten + spoiled,
      0,
      b.unmanned,
    )
    if (spoiled > 0) m.spoiled = (m.spoiled ?? 0) + spoiled
    if (opened > 0) m.rations = (m.rations ?? 0) + opened
    meterFlow(
      plant,
      fuel,
      m,
      4,
      s.fuel - fuel,
      Math.max(
        0,
        (demand?.fuel ?? householdFuel) -
          Math.max(
            0,
            -(fuel - (grid?.fuel ?? 0) + v.fuel + idle * (cost?.fuel ?? 0)),
          ),
      ),
      (cost?.fuel ?? 0) * load + (grid?.fuel ?? 0),
      b.unmanned,
    )
  }
  if (
    !grid || underAttack || idle || dry || outage || missing ||
    grid.charge !== charge || (cycle?.load ?? 1) !== 1
  ) {
    b.operationBatch = undefined
  } else {
    rememberShift(
      b, day, reuse ? plan : undefined, light, householdWater, householdEnergy,
      householdFood, householdFuel,
    )
  }
  if (b.unmanned) return
  const newFailure =
    b.damage - damage >= 0.04 ||
    (water > 0 && dry > 0) ||
    (energy > 0 && outage > 0) ||
    (food > 0 && famine > 0)
  // Off-grid household water never enters the utility meter or saleable stock.
  const collected = dry > 0 ? collectedWater(b, dry, householdWater) : 0
  closeDailyNeeds(b, dry - collected, outage, famine, householdWater, householdEnergy, householdFood)
  // Only signal a new failure. A sustained outage must not trigger a fresh
  // schedule every day. Canned meals still count as served.
  return newFailure
}

function rememberShift(
  b: Base, day: number, plan: Base['operationBatch'], light: number,
  householdWater: number, householdEnergy: number, householdFood: number, householdFuel: number,
) {
  // Keep the next shift only when even the uncapped costs fit in the
  // remaining stores. A delivery or departure breaks the stock snapshot.
  const days = plan ? plan.until - day + 1 : batchDays(b, day)
  const s = b.stock, v = b.balance, grid = b.grid!, cycle = b.cycles,
    cost = b.industrialInputs
  if (
    days > 1 &&
    s.water >
      (cost?.water ?? 0) +
        grid.feed +
        (cycle?.waterInput ?? 0) +
        householdWater &&
    s.energy >
      Math.max(cost?.energy ?? 0, -v.energy - b.energyDelta) +
        (cycle?.powerInput ?? 0) &&
    s.fuel > grid.fuel + (cost?.fuel ?? 0)
  ) {
    const next = plan ?? {
      until: day + days - 1,
      daylight: b.weather.daylight,
      light,
      energy: b.energyDelta,
      food: b.foodDelta,
      waterDemand: householdWater,
      powerDemand: householdEnergy,
      foodDemand: householdFood,
      fuelDemand: householdFuel,
      water: NaN,
      power: NaN,
      fuel: NaN,
      meals: NaN,
      population: NaN,
      next: 0,
    }
    next.next = day + 1
    next.water = s.water
    next.power = s.energy
    next.fuel = s.fuel
    next.meals = s.food
    next.population = b.population
    b.operationBatch = next
  } else b.operationBatch = undefined
}

// Count the same residents and losses for the daily census even when
// dispatch rates are reused. Emergency exposure is specific to this day.
function closeDailyNeeds(
  b: Base, dry: number, outage: number, famine: number,
  householdWater: number, householdEnergy: number, householdFood: number,
) {
  const s = b.stock, cycle = b.cycles
  const thirst = dry > 0 ? clamp(dry / Math.max(1e-9, householdWater), 1) : 0
  const cold =
    outage > 0 ? clamp(outage / Math.max(1e-9, householdEnergy), 1) : 0
  const hunger =
    famine > 0 ? clamp(famine / Math.max(1e-9, householdFood), 1) : 0
  const oxygen = 0.25 * (1 - (cycle?.oxygenCoverage ?? 1))
  const hungry = thirst + cold + hunger + oxygen
  const previous = b.basicCoverage
  const provision = hungry > 0 || observingLosses ? clamp(previous ?? 1, 1) : 1
  const emergency =
    hungry > 0
      ? emergencyRate(b.kind, provision, thirst, cold, hunger, oxygen)
      : 0
  // A deficit of parts or propellant idles industry and inflames unrest.
  // Only a deficit of basic living supplies causes direct starvation.
  // Exponential average, 30-day time scale. A new settlement starts with its observed coverage.
  const coverage = Math.max(0, 1 - hungry / 3)
  b.basicCoverage =
    previous == null ? coverage : previous + (coverage - previous) / 30
  b.shortages += hungry + Number(!s.metal) + Number(!s.fuel)
  const before = b.population
  b.population = Math.max(0, before + b.growth - emergency * before)
  if (b.operationBatch) b.operationBatch.population = b.population
  const d = b.demography
  if (d) {
    d.births += d.dailyBirth
    const loss = Math.max(0, before + d.dailyBirth - b.population)
    const ordinary = Math.min(loss, d.dailyDeath)
    const war = Math.min(loss - ordinary, d.dailyWar)
    d.deaths += ordinary
    d.war += war
    const crisis = loss - ordinary - war
    d.crisis += crisis
    if (observingLosses) {
      const exposure = b.kind === 'city' ? 1 - 0.5 * provision : 1
      allocateLosses(
        observingLosses[b.kind],
        ordinary,
        war,
        crisis,
        thirst,
        exposure * cold,
        exposure * hunger,
        oxygen,
      )
    }
  }
}

function meterFlow(
  plant: Base['plant'],
  stock: number,
  m: NonNullable<Base['meter']>,
  i: number,
  delta: number,
  need: number,
  input: number,
  industrial = false,
) {
  // Daily population can drift slightly from the monthly staffing plan.
  // A halted plant can only draw down stock, never book phantom production.
  const used = plant?.halted?.[i] ? Math.max(0, -delta) : need + input
  const made = Math.max(0, delta + used)
  // Daily totals are already initialized. Skip zero additions independently:
  // halted production can still draw down stock or consume industrial inputs.
  if (made !== 0) {
    if (plant) mixProduction(plant, i, stock, made)
    m.made[i] += made
  }
  if (used !== 0) m.used[i] += used
  const inputs = industrial ? used : input
  if (inputs !== 0) m.inputs[i] += inputs
}
export function upgrade(w: World, b: Base, f: Faction, review = true) {
  if (b.status === 'abandoned') return
  if (reviewCapacity(b)) refresh(b, f)
  operateFacilities(w, b, f, review)
  reviewMethods(w, b, f)
  if (b.unmanned) return
  const years = (w.day - b.founded) / YEAR
  const isCapital = f.capitalId === b.id
  if (b.kind !== 'city' && !isCapital) {
    b.identity = clamp(
      b.identity +
        (1.1 +
          Math.sqrt(b.distance) * 0.077 +
          Math.min(years / 80, 0.8) +
          0.6 * (f.bonuses['独立運動家'] || 0)) /
          12,
    )
  } else b.identity = Math.max(0, b.identity - 0.5)
  const h = b.households
  const deprivation = h
    ? 12 * h.poverty +
      10 * h.inequality +
      Math.min(24, h.hardship * (25 + 1.6 * h.duration))
    : 0
  const grievances =
    deprivation +
    (b.kind === 'city' ? 3 : 7) +
    b.identity * (0.12 + f.values.autonomy * 0.0024) +
    Math.sqrt(b.distance) * 0.45 +
    b.shortages * 0.17 +
    (1 - (b.welfare ?? 1)) * 12 +
    (b.blockade ? 35 : 0) -
    (f.bonuses['指導者'] || 0) * 4 +
    (f.bonuses['独立運動家'] || 0) * 7
  b.unrest = clamp(
    b.unrest + (grievances - b.unrest) * 0.025 + roll(w) * 0.45 - 0.225,
  )
  b.shortages = 0
}

export { research } from './technology'
function availability(b: Base, i: number) {
  const p = b.plant
  return p && p.target[i] > 0
    ? Math.min(1, p.stock[i] / (0.25 * p.target[i]))
    : 1
}
export function power(w: World, f: Faction) {
  let strength = 0
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      b.ownerId === f.id &&
      b.status !== 'abandoned' &&
      b.status !== 'evacuating'
    )
      strength +=
        (0.6 + 0.4 * localTech(b, f).weapons) *
        (b.unmanned
          ? 4
          : (0.8 + 0.1 * availability(b, 37) + 0.1 * availability(b, 38)) *
            (9 +
              Math.log10(Math.max(1, b.population)) * 3 +
              (b.facilities.length - 5) * 2))
  }
  return Math.round(
    strength * (1 + f.values.military / 100 + 0.16 * (f.bonuses['提督'] || 0)),
  )
}
export function stats(w: World, factionId: string) {
  let pop = 0,
    prod = 0
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.ownerId === factionId) {
      pop += b.population
      prod += b.production
    }
  }
  if (w.orbitalDepots)
    for (const d of Object.values(w.orbitalDepots))
      if (d.ownerId === factionId) pop += d.habitat?.people ?? 0
  const f = w.factions[factionId]
  return [
    Math.round(pop),
    Math.round(prod),
    techs.reduce((n, t) => n + f.tech[t], 0),
    power(w, f),
  ]
}
