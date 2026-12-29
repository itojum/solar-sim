import { moons } from '../data/moons'
import type { Base, World } from './types'

// Ground gets poorer as it is dug. One rule serves every body: what matters is
// how much has been taken per square kilometre, never whose ground it is.
//
// Annual needs of the 8.2 billion people of 2026 in game units, rounded, and the
// number of such years after which a tonne of product takes twice the ore of
// untouched ground, on a land area equal to the Earth's. That point is where all
// ore worth mining at today's prices has gone. Copper: 0.98 Gt of reserves and
// 0.7 Gt already mined, at 23 Mt a year (USGS). The other lives are scenario
// assumptions of the same order. Silica and air are treated as unlimited.
const fields: Record<number, { yearly: number; years: number }> = {
  1: { yearly: 1.7e8, years: 100 },
  7: { yearly: 4e6, years: 150 },
  9: { yearly: 6.4e6, years: 70 },
  10: { yearly: 3.2e6, years: 100 },
  11: { yearly: 1.3e6, years: 250 },
  12: { yearly: 1.6e6, years: 300 },
  13: { yearly: 7e5, years: 100 },
  14: { yearly: 2.3e7, years: 80 },
}
export const mined = Object.keys(fields).map(Number)
// Everything taken from the ground, the ice or the air: water, metal, gases and
// minerals. Power, food and fuel are made from these or grown.
export const raw = [0, 1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
// Mining before 2026, in years of the same output. Copper: 0.7 Gt at 23 Mt a year.
const past = 30
const earthLand = 1.49e8
// Mean radii in km. Gas giants have no ground to mine.
const radii: Record<string, number> = {
  mercury: 2439.7,
  venus: 6051.8,
  moon: 1737.4,
  mars: 3389.5,
  pluto: 1188.3,
}
function radius(body: string) {
  return radii[body] ?? moons[body]?.radius ?? 0
}
function land(body: string) {
  if (body === 'earth') return earthLand
  const r = radius(body)
  return r ? 4 * Math.PI * r * r : 0
}
export function openDeposits(): World['extraction'] {
  const row = Array<number>(15).fill(0)
  for (const i of mined) row[i] = past * fields[i].yearly
  return { earth: row }
}

// Ore needed per tonne of product, against untouched ground.
export function oreRatio(body: string, i: number, taken: number) {
  const area = land(body),
    f = fields[i]
  if (!f || !area) return 1
  return 1 + (taken * earthLand) / (area * f.yearly * f.years)
}
// Half of the work is digging and crushing ore, which grows with the ore. The
// other half refines the metal, which does not. Recipes describe the Earth of 2026.
export function digWork(body: string, i: number, taken: number) {
  const f = fields[i]
  if (!f || !land(body)) return 1
  return 0.5 + (0.5 * oreRatio(body, i, taken)) / (1 + past / f.years)
}
// Hours, power, water and fuel per unit of output, 1 for the Earth of 2026.
// Asteroid mines draw on a finite lode of their own instead.
export function diggingAt(b: Base, i: number) {
  return b.deposit ? 1 : (b.plant?.digging?.[i] ?? 1)
}

// Equal-area longitude sectors. Owner, population and the number of towns
// do not affect reserves. A new mine in the same sector inherits its wear.
const sectors = 8
// The monthly ledger uses the same scenario data and item order as surveys.
export const oreModel = { fields, earthLand, past, sectors, radius }
export function oreDistrict(b: Base) {
  const longitude = (((b.weather.lon + 180) % 360) + 360) % 360
  return Math.floor(longitude / (360 / sectors))
}

export function wearDeposits(w: World) {
  const books = (w.extraction ??= openDeposits()!)
  const fields = (w.oreDistricts ??= {})
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (
      !p ||
      b.deposit ||
      b.ring ||
      b.kind === 'station' ||
      b.status === 'abandoned'
    )
      continue
    const row = (books[b.bodyId] ??= Array<number>(15).fill(0))
    const body = (fields[b.bodyId] ??= {
      initial: row.slice(),
      local: {} as Record<number, number[]>,
    })
    const local = (body.local[oreDistrict(b)] ??= Array<number>(15).fill(0))
    for (const i of mined) {
      row[i] += p.made[i]
      local[i] += p.made[i]
    }
  }
  surveyDeposits(w)
}

export function surveyDeposits(w: World) {
  // Compute each district once per close. Keep each site's mutable row private.
  const work = new Map<number[], number[]>()
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (!p || b.deposit || b.ring || b.kind === 'station') continue
    const district = w.oreDistricts?.[b.bodyId]
    const initial = district?.initial ?? w.extraction?.[b.bodyId]
    const local = district?.local[oreDistrict(b)]
    const key = local ?? initial
    let row = key && work.get(key)
    if (!row) {
      row = Array<number>(15).fill(1)
      for (const i of mined)
        row[i] = digWork(
          b.bodyId,
          i,
          (initial?.[i] ?? 0) + sectors * (local?.[i] ?? 0),
        )
      if (key) work.set(key, row)
    }
    if (!p.digging) p.digging = row.slice()
    else for (const i of mined) p.digging[i] = row[i]
  }
}
