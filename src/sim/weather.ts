import { environments } from '../data/environments'
import { conditions } from './environment'
import { satelliteHazards } from './satellites'
import { moons } from '../data/moons'
import { clamp, YEAR, START_DAY } from './core'
import type { Base, Weather } from './types'

const tau = Math.PI * 2
// All terrestrial sites see the same seasonal phase on a given day.
let seasonDay = NaN
let earthSeason = 0
let marsDay = NaN
let marsSeason = 0

// Many cities have fixed coordinates. Tenths of a degree select a bounded
// cache slot only. Compare the original latitude so nearby sites and saves
// with higher precision never share a rounded temperature input.
const latitudes = new Float64Array(1801)
const sines = new Float64Array(latitudes.length)
function latitudeSine(lat: number) {
  const slot = ((lat * 10) | 0) + 900
  if (latitudes[slot] === lat) return sines[slot]
  const sine = Math.sin((lat * Math.PI) / 180)
  latitudes[slot] = lat
  sines[slot] = sine
  return sine
}

export function localWeather(
  kind: Base['kind'],
  index: number,
  coordinates?: [number, number],
): Weather {
  const [lat, lon] =
    kind === 'city'
      ? (coordinates ?? [0, 0])
      : kind === 'station'
        ? [0, 0]
        : [((index * 47) % 131) - 65, ((index * 137) % 360) - 180]
  return { name: '晴れ', cloud: 0.36, temp: 15, precipitation: 0, lat, lon, daylight: undefined }
}

const rainThreshold = 0.08
const vapourLimit = 0.25
function climateVapour(c: NonNullable<Base['climate']>) {
  return Math.min(vapourLimit, c.water * 1e-5, Math.sqrt(c.oxygen + c.nitrogen))
}

// Only the water cycle introduced by global projects supplies rain here.
// Native precipitation may be methane or acid. Venus sites are aerostats.
export function surfaceWater(b: Base) {
  if (b.unmanned || b.ring || b.status === 'abandoned' || b.population < 1)
    return 0
  if (b.kind === 'city' && b.bodyId === 'earth') return 1
  const c = b.climate
  if (
    !c ||
    b.kind !== 'colony' ||
    !conditions[b.bodyId]?.ground ||
    b.bodyId === 'venus'
  )
    return 0
  const { temp, precipitation } = b.weather
  if (temp <= 0 || temp >= 100 || precipitation <= 0) return 0
  const vapour = climateVapour(c)
  if (vapour <= rainThreshold) return 0
  // Approximate saturation pressure over liquid water in bar (Tetens).
  const pressure = environments[b.bodyId].pressure + c.oxygen + c.nitrogen
  const saturation = 0.006108 * Math.exp((17.27 * temp) / (temp + 237.3))
  const rain = (vapour - rainThreshold) / (vapourLimit - rainThreshold)
  return rain * Math.max(0, 1 - saturation / pressure)
}

// Separate weather streams leave diplomacy's random sequence unaffected by the number of cities.
// Cloud cover evolves as a persistent process, not a daily independent draw.
export function weather(b: Base, day: number) {
  const w = b.weather
  let x = b.climateSeed
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  b.climateSeed = x >>> 0
  const noise = b.climateSeed / 4294967296
  const heat = (x & 65535) / 65536 - 0.5
  const id = b.bodyId
  w.precipitation = 0
  let light = 1,
    harvest = 1
  if (b.kind === 'station' || b.ring) {
    w.cloud = 0
    w.name = '真空'
    w.temp = Math.round(-25 + heat * 160)
  } else if (id === 'earth') {
    const latitude = latitudeSine(w.lat)
    if (day !== seasonDay) {
      seasonDay = day
      earthSeason = 18 * Math.cos(((day - START_DAY - 14) * tau) / YEAR)
    }
    w.cloud = clamp(0.74 * w.cloud + 0.13 + 0.62 * (noise - 0.5), 1)
    w.temp = Math.round(
      28 -
        25 * latitude ** 2 -
        earthSeason * latitude +
        9 * heat -
        4 * w.cloud +
        0.7 * ((b.habitat?.level ?? 0) - 2),
    )
    w.precipitation = clamp((w.cloud - 0.67) * 3, 1)
    const storm = w.precipitation > 0.9 && heat > 0.25
    w.name = storm
      ? w.temp <= 0
        ? '吹雪'
        : '暴風雨'
      : w.precipitation > 0
        ? w.temp <= 0
          ? '雪'
          : '雨'
        : w.cloud > 0.45
          ? '曇り'
          : w.cloud > 0.2
            ? '晴れ'
            : '快晴'
    light = 1.06 - 0.17 * w.cloud - 0.18 * w.precipitation
    harvest =
      1.05 -
      0.07 * w.cloud -
      0.19 * w.precipitation -
      0.1 * Number(w.temp > 37 || w.temp < -5)
    if (storm) b.damage = clamp(b.damage + 0.008, 1)
  } else if (id === 'moon' || id === 'mercury') {
    const solar = Math.cos(
      (day * tau) / (id === 'moon' ? 29.53 : 175.94) + (w.lon * Math.PI) / 180,
    )
    w.cloud = 0
    w.daylight = Number(solar > 0)
    w.name = solar > 0 ? '真空・昼' : '真空・夜'
    w.temp = Math.round(id === 'moon' ? -25 + 145 * solar : 130 + 300 * solar)
    light = solar > 0 ? 1.45 : 0.38
  } else if (id === 'pluto') {
    const phase = (day * tau) / 6.387 + (w.lon * Math.PI) / 180
    const summer =
      Math.sin((day * tau) / 90560 + 1.1) * latitudeSine(w.lat)
    w.cloud = 0
    const sun = Math.cos(phase)
    w.temp = Math.round(-231 + 7 * summer + 3 * sun)
    w.name = w.temp < -233 ? '窒素の霜' : '薄いもや'
    light = 0.95 + 0.05 * sun
  } else if (id === 'mars') {
    if (day !== marsDay) {
      marsDay = day
      marsSeason = Math.cos((day * tau) / 687)
    }
    const season = marsSeason * latitudeSine(w.lat)
    w.cloud = clamp(
      w.cloud * 0.91 + 0.018 + 0.23 * (noise - 0.5) + (heat > 0.496 ? 0.53 : 0),
      1,
    )
    w.name = w.cloud > 0.64 ? '砂嵐' : w.cloud > 0.29 ? '砂塵' : '晴天'
    w.temp = Math.round(-61 - 32 * season + 22 * heat + b.cooling * 3)
    light = 1 - 0.68 * w.cloud
    if (w.cloud > 0.88) b.damage = clamp(b.damage + 0.005, 1)
  } else if (id === 'venus') {
    w.cloud = clamp(w.cloud * 0.72 + 0.21 + 0.38 * (noise - 0.5), 1)
    // Aerostat habitats float above the hottest layers.
    w.temp = Math.round(44 + heat * 20 - b.cooling * 2)
    w.precipitation = clamp((w.cloud - 0.8) * 4, 1)
    w.name = w.precipitation ? '酸性雨' : '濃霧'
    light = 1 - 0.32 * w.cloud
  } else if (moons[id]) {
    const sat = moons[id]
    const phase = (day * tau) / sat.period + (w.lon * Math.PI) / 180
    // Most large satellites are synchronously rotating. Hyperion tumbles.
    const sun =
      id === 'hyperion'
        ? Math.cos((day * tau) / 13 + 1.4 * Math.sin(phase))
        : Math.cos(phase)
    w.temp = Math.round(
      sat.temp +
        sun * (id === 'titan' ? 2 : id === 'triton' ? 4 : 12) +
        heat * 3,
    )
    light = 0.89 + sun * 0.11
    w.cloud = 0
    w.daylight = Number(sun > 0)
    w.name = sun > 0 ? '真空・昼' : '真空・夜'
    const event = satelliteHazards[id]?.disturbance
    if (event) {
      const inDark = sun < 0
      const night = id === 'umbriel' || id === 'rhea'
      if (noise < event[1] && (!night || inDark)) {
        w.name = event[0]
        light *= 1 - event[2]
        if (id === 'amalthea' && noise < 0.004)
          b.damage = clamp(b.damage + 0.045, 1)
      }
    } else if (id === 'titan') {
      w.cloud = clamp(0.98 * noise + 0.25, 1)
      w.precipitation = clamp((noise - 0.95) * 18, 1)
      w.name = w.precipitation ? 'メタンの雨' : '有機物のもや'
      light = 1 - 0.33 * w.cloud
    } else if (id === 'io') {
      w.name = noise > 0.94 ? '溶岩流' : '火山噴煙'
      if (noise > 0.995) b.damage = clamp(b.damage + 0.06, 1)
      light = noise > 0.94 ? 0.6 : 1
    } else if (id === 'europa' && noise > 0.89) {
      w.name = '放射線嵐'
      light *= 0.68
      if (noise > 0.996) b.damage = clamp(b.damage + 0.04, 1)
    } else if (id === 'enceladus' && noise > 0.84) {
      w.name = '氷の噴泉'
      light *= 0.91
    } else if (id === 'triton') {
      w.name = noise > 0.95 ? '窒素の間欠泉' : '窒素の霜'
    } else if (id === 'ganymede' && noise > 0.9) w.name = 'オーロラ'
    else if (id === 'titania' || id === 'oberon')
      w.name = sun > 0 ? '氷原・昼' : '氷原・夜'
  }
  if (b.climate) {
    const c = b.climate
    const warmth = Math.min(
      45,
      c.warming / Math.max(0.2, (b.grid?.au ?? 1) ** 2),
    )
    const vapour = climateVapour(c)
    w.temp += Math.round(warmth)
    w.cloud = Math.min(1, w.cloud + vapour)
    if (vapour > rainThreshold && w.temp > 0) {
      w.precipitation = clamp(vapour * 2, 1)
      w.name = '弱い雨'
    }
    harvest *= 1 + Math.min(0.2, warmth * 0.004 + vapour * 0.2)
  }
  if (b.works?.localControl) harvest *= 1 + 0.025 * b.works.localControl
  // A robotic mine still has a working maintenance crew. A deserted
  // settlement deteriorates even when a former warehouse contains metal.
  if (
    b.kind === 'colony' &&
    !b.unmanned &&
    (b.status === 'abandoned' || b.population < 1)
  ) {
    const thermal = Math.max(0, Math.abs(w.temp - 15) - 90) * 0.00007
    b.damage = clamp(b.damage + (conditions[id].exposure + thermal) / YEAR, 1)
  } else if (b.status === 'abandoned' && !b.unmanned) {
    // An empty station or city wears out like a closed plant.
    b.damage = clamp(b.damage + 1 / (40 * YEAR), 1)
  } else if (!b.blockade && b.damage > 0 && b.stock.energy > 0) {
    // The monthly maintenance bill scales with damage and pays for extra
    // repairs. A returning crew must restore the site over time.
    const work = b.kind === 'colony' ? 1 + 2 * b.damage : 1
    b.damage = Math.max(
      0,
      b.damage -
        0.001 *
          work *
          (b.maintenancePaid ?? 1) *
          (b.repairs ? b.repairs.used / b.repairs.due : 1),
    )
  }
  // The scheduled output already includes damage. Apply weather once.
  const energy = b.normalEnergy, food = b.normalFood, limits = b.localLimits
  const power = energy * (light - 1), crops = food * (harvest - 1)
  b.energyDelta = limits ? Math.min(power, limits.energy - energy) : power
  b.foodDelta = limits ? Math.min(crops, limits.food - food) : crops
  b.production = b.normalProduction + b.energyDelta + b.foodDelta
}
