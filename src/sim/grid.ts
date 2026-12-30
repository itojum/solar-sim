import { beamPower } from './orbitalService'
import { orbitalRadius, position, systemOf } from '../orbit/kepler'
import { moons } from '../data/moons'
import { clamp } from './core'
import type { Base } from './types'

// Boundary between engineering units and the traded energy commodity.
// A stock unit represents 24 MWh, i.e. 1 MW sustained for one day.
// Electrochemical buffer charge is NOT tradable warehouse stock.
export function irradiance(au: number, cosine = 1) {
  return (1361 * Math.max(0, cosine)) / (au * au)
}
// Surface temperatures are whole Celsius degrees, bounded to 550 K.
// Avoid two fourth powers per settlement per day without rounding the flux.
const fourth = Float64Array.from({ length: 551 }, (_, k) => k ** 4)
const surfaceFourth = Float64Array.from(
  { length: 551 },
  (_, k) => Math.max(3, k * 0.72) ** 4,
)
export function rejection(
  area: number,
  kelvin: number,
  emissivity: number,
  sink: number,
) {
  return radiated(area, emissivity, kelvin ** 4 - sink ** 4)
}
function radiated(area: number, emissivity: number, difference: number) {
  return Math.max(0, (area * emissivity * 5.670374419e-8 * difference) / 1e6)
}
export type BufferStore = {
  charge: number
  capacity: number
  inputMW: number
  outputMW: number
  efficiency: number
}
export function bufferFlow(s: BufferStore, net: number, days: number) {
  if (net > 0) {
    const take = Math.min(
      net,
      days * s.inputMW,
      Math.max(0, s.capacity - s.charge) / s.efficiency,
    )
    s.charge += take * s.efficiency
    return -take
  }
  const give = Math.min(-net, days * s.outputMW, s.charge * s.efficiency)
  s.charge = Math.max(0, s.charge - give / s.efficiency)
  return give
}
export type Grid = BufferStore & {
  tech: number
  au: number
  irradiation: number
  solar: number
  firm: number
  fuel: number
  feed: number
  nuclear: number
  reactor: number
  heatMW: number
  area: number
  temperature: number
  emissivity: number
  thermal: number
  industrialLimit: number
  maintenance: number
  material: number
  cooling: number
  curtailed: number
  orbit: number
  eclipse: number
  lastDistance: number
  backup: number
  load: number
}

const radii: Record<string, number> = {
  mars: 3390,
  jupiter: 69911,
  saturn: 58232,
  uranus: 25362,
  neptune: 24622,
  pluto: 1188,
}
// Rods burnt per unit of reactor output, and the part of a colony's rated
// output that a fission reactor can carry.
const reactorCost = 0.000018
export function reactorFuel(b: Base, g: Grid) {
  return g.tech === 5 && b.kind !== 'city' ? 0 : g.reactor * reactorCost
}
const reactorShare = 0.75
export const usesRods = (tech: number) => tech >= 3 && tech < 5
export const reactorCore = (rated: number, days: number) =>
  rated * reactorShare * reactorCost * days
export function newGrid(b: Base, tech: number): Grid {
  const grid = {
    tech,
    au: orbitalRadius(b.bodyId) || 1,
    irradiation: 0,
    solar: 0,
    firm: 0,
    fuel: 0,
    feed: 0,
    nuclear: NaN,
    reactor: 0,
    heatMW: 0,
    area: 0,
    temperature: 335,
    emissivity: 0.85,
    thermal: NaN,
    industrialLimit: 1,
    maintenance: 1,
    material: 1,
    cooling: 0,
    curtailed: NaN,
    orbit: NaN,
    eclipse: 0,
    lastDistance: -1e8,
    backup: 0,
    load: 0,
    charge: 0,
    capacity: NaN,
    inputMW: 0,
    outputMW: 0,
    efficiency: 0.9,
  }
  grid.nuclear = grid.capacity = grid.curtailed = grid.orbit = 0
  grid.thermal = 1
  return grid
}

export function prepareGrid(b: Base, tech: number) {
  const g = (b.grid ??= newGrid(b, tech))
  g.tech = tech
  const rated = b.facilities[2]?.level ? (b.industry ?? 0) * 2 : 0
  g.capacity = rated * (0.25 + 0.18 * g.material)
  g.inputMW = rated * 0.72
  g.outputMW = rated * 0.62
  g.efficiency = 0.88 + 0.016 * g.material
  g.charge = Math.min(g.charge, g.capacity)
  g.temperature = 335 + 13 * (g.material - 1)
  g.emissivity = 0.85 + 0.02 * (g.material - 1)
  // Nameplate radiator sizing is fixed at installation. Hot surroundings
  // and deferred maintenance can leave the same plant heat-limited.
  g.area = Math.max(
    0,
    (b.industry ?? 0) *
      2.8 *
      2400 *
      (1 + 0.055 * ((b.facilities[2]?.level ?? 1) - 1)),
  )
  g.cooling = g.material >= 4 ? 0.014 : 0
  setGridOrbit(b, g)
}
export function setGridOrbit(b: Base, g: Grid) {
  g.orbit = b.kind === 'station' || b.ring ? 0.32 : 0
  const sat = moons[b.bodyId]
  // Mean eclipse duration assuming a circular orbit in the Sun-parent plane.
  g.eclipse =
    g.orbit ||
    (sat
      ? Math.asin(Math.min(1, (radii[sat.parent] ?? 0) / sat.a)) / Math.PI
      : b.bodyId === 'moon'
        ? 0.005
        : 0)
}

// Grids in the same planetary system sample the same ephemeris.
// Only the last observation per system is needed, even across restored saves.
const distances: Record<string, {day: number; au: number}> = Object.create(null)
function distance(id: string, day: number) {
  const previous = distances[id]
  if (previous?.day === day) return previous.au
  const r = position(id, day)
  const au = Math.sqrt(r[0] * r[0] + r[1] * r[1] + r[2] * r[2])
  distances[id] = { day, au }
  return au
}

// Dispatch over two representative time slices. Only delivered electricity
// goes into the commodity balance. Charge and discharge losses stay local.
export function dispatchGrid(b: Base, day: number) {
  const g = b.grid
  if (!g) return
  if (day - g.lastDistance >= 30) {
    const id = systemOf(b.bodyId)
    if (orbitalRadius(id) > 0) g.au = distance(id, day)
    g.lastDistance = day
  }
  const rated = b.normalEnergy,
    city = b.kind === 'city'
  const weather = rated > 0 ? Math.max(0, 1 + b.energyDelta / rated) : 0
  const longDay =
    !g.orbit &&
    (b.bodyId === 'moon' ||
      b.bodyId === 'mercury' ||
      (moons[b.bodyId]?.period ?? 0) > 2)
  const light = g.orbit ? 1 : longDay ? (b.weather.daylight ?? 0.5) : 0.5
  const daylight = light * (1 - g.eclipse)
  g.irradiation = irradiance(g.au, daylight)
  const solarShare = city
    ? 0.21
    : g.orbit
      ? 0.94
      : g.tech >= 3
        ? 0.4
        : g.tech === 2
          ? 0.79
          : 1
  const clear = longDay
    ? b.bodyId === 'moon' || b.bodyId === 'mercury'
      ? 1
      : weather
    : weather
  const panels = Math.min(2.5, ((2 * g.irradiation) / 1361) * clear)
  const orbital = (b.works?.orbitalMW ?? 0) * Math.min(1.4, 1 / g.au ** 2)
  const solar = rated * solarShare * panels + orbital
  // Reservoir fuel is metered before refinery allocation. Nuclear fuel is
  // delivered at the last monthly closing and consumed only when dispatched.
  // The late fusion design isolates deuterium from water. Only the
  // separated fraction is consumed. Terrestrial generators and fission
  // plants retain their own fuel chains.
  const fusion = g.tech === 5 && !city
  const reactor = fusion
    ? Math.min(
        Math.max(0, b.stock.water - 0.04 * b.reserves.water) / 0.00015,
        Math.max(0, rated * 1.05 - solar),
      )
    : Math.min(
        g.nuclear / reactorCost,
        rated * (g.tech >= 3 ? (city ? 0.32 : reactorShare) : 0),
      )
  g.feed = fusion ? reactor * 0.00015 : 0
  b.stock.water -= g.feed
  if (!fusion) g.nuclear = Math.max(0, g.nuclear - reactor * reactorCost)
  g.reactor = reactor
  const legacy = city ? Math.max(0, 0.79 * rated - reactor) : 0
  const combustion = Math.min(
    Math.max(0, rated - solar - reactor - legacy),
    g.tech >= 2 ? 0.62 * rated : 0,
    Math.max(0, b.stock.fuel - 0.1 * b.reserves.fuel) * 3.4,
  )
  // The opening terrestrial grid includes non-fossil hydro, geothermal and wind.
  // Distributed hydro, geothermal and wind do not burn propellant.
  // Retain only the output of installed, staffed and undamaged lines.
  const renewable = Math.min(legacy, 0.28 * rated)
  const fueled = legacy - renewable
  g.fuel = Math.min(b.stock.fuel, combustion / 3.4 + fueled * 0.005)
  const baseload =
    renewable + Math.min(fueled, Math.max(0, g.fuel - combustion / 3.4) / 0.005)
  if (b.orbitalLink?.crew) {
    const saving = beamPower(b, g.au, combustion, baseload - renewable)
    g.fuel = Math.max(0, g.fuel - saving)
  }
  b.stock.fuel -= g.fuel
  const kelvin = city ? 0 : Math.max(0, Math.min(550, 273 + b.weather.temp))
  const ambient = city
    ? 0
    : (surfaceFourth[kelvin] ?? Math.max(3, kelvin * 0.72) ** 4)
  const radiator = fourth[g.temperature] ?? g.temperature ** 4
  g.heatMW =
    radiated(g.area, g.emissivity, radiator - ambient) *
    g.maintenance *
    (1 - b.damage)
  // Earth additionally rejects heat through atmospheric convection.
  if (city) g.heatMW += rated * 1.7
  const firm = baseload + combustion + reactor
  const gross = solar + firm
  const heat = gross + (fusion ? 0.42 : 0.85) * reactor + 0.46 * combustion
  const fraction = heat > 0 ? Math.min(1, g.heatMW / heat) : 1
  g.thermal = fraction
  g.solar = solar * fraction
  g.firm = firm * fraction
  const need = Math.max(0, rated - b.balance.energy)
  g.load = need
  const demand = Math.max(need, rated * 0.9)
  const surplus = g.firm - demand
  const change =
    bufferFlow(g, g.solar + surplus * daylight, daylight) +
    bufferFlow(g, surplus * (1 - daylight), 1 - daylight)
  const converted = Math.max(0, (g.solar + g.firm + change) * (1 - g.cooling))
  const actual = Math.min(converted, b.localLimits?.energy ?? Infinity)
  g.curtailed = Math.max(0, gross * (1 - fraction) + converted - actual)
  g.backup = change
  const refining = b.industrialInputs?.energy ?? 0
  // Households, oxygen and water recovery preempt discretionary refining.
  const essential =
    Math.max(0, need - refining) +
    (b.cycles?.extracted ?? 0) * (b.cycles?.waterPower ?? 0)
  g.industrialLimit =
    refining > 0
      ? Math.min(
          fraction,
          clamp((b.stock.energy + actual - essential) / refining, 1),
        )
      : fraction
  b.production = Math.max(0, b.production + actual - rated - b.energyDelta)
  b.energyDelta = actual - rated
}
