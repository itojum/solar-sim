import type { liveWorld } from '../wasm/live'
import { academyClose } from './academyClose'
import { homeUpkeep } from './homeUpkeep'
import { material } from './materialId'
import { reclaimMonth } from './reclaimMonth'
import type { District } from './regionalProduction'
import { siteUpkeep } from './siteUpkeep'
import type { Base, World } from './types'

type Live = ReturnType<typeof liveWorld>

// In-flight production views cannot survive memory.grow. Include the
// commodity rows, facility register, specialist roster and household groups.
export function siteReserve(sites: Base[]) {
  let words = 128
  for (const b of sites)
    words +=
      256 +
      4 * (b.factories?.length ?? 0) +
      3 * b.facilities.length +
      2 * (b.households?.groups.length ?? 0) +
      Object.keys(b.businesses ?? {}).length
  return words
}

function batch(
  live: Live,
  kind: 247 | 248 | 249,
  first: number[],
  second: number[],
  tail: number[] = [],
) {
  const start = 2 + first.length
  const end = start + second.length
  const data = live.ledger(kind, end + tail.length, (d) => {
    d[0] = first.length
    d[1] = second.length
    d.set(first, 2)
    d.set(second, start)
    d.set(tail, end)
  })
  return {
    first: data.subarray(2, start),
    second: data.subarray(start, end),
    tail: data.subarray(end),
  }
}

export function maintainSites(
  live: Live,
  w: World,
  sites: Base[],
  districts: District[],
) {
  const assets = siteUpkeep(w, sites)
  const homes = homeUpkeep(sites, true)
  const rows: number[] = []
  for (const { sites, works, worksTotal } of districts) {
    rows.push(sites.length)
    for (const b of sites) {
      const { held, due } = assets.positions.get(b)!
      rows.push(held, due, homes.positions.get(b)!.due)
    }
    rows.push(worksTotal)
    for (let i = 0; i < sites.length; i++) rows.push(0, 0, works[i], 0)
  }
  const out = batch(live, 247, assets.rows, homes.rows, rows)
  const pooled: District[] = []
  let k = 0
  for (const d of districts) {
    const n = d.sites.length
    k += 1 + 3 * n
    if (out.tail[k]) {
      pooled.push(d)
      // Keep the actual warehouse and the temporary entitlement separate.
      const lots = (d.materialLots ??= new Float64Array(n * 4))
      for (let j = 0; j < n; j++) {
        const i = 4 * j
        lots[i] = out.tail[k + 1 + i]
        lots[i + 1] = d.sites[j].plant!.used[material]
        lots[i + 2] = out.tail[k + 2 + i]
      }
    }
    k += 1 + 4 * n
  }
  assets.post(out.first)
  return () => {
    const after = homeUpkeep(sites)
    const books: number[] = []
    for (const d of pooled) {
      books.push(d.sites.length)
      for (const b of d.sites) {
        const { held, used } = after.positions.get(b)!
        books.push(held, used)
      }
      for (const value of d.materialLots!) books.push(value)
    }
    after.post(batch(live, 248, after.rows, books).first)
  }
}

export function closeTraining(live: Live, w: World, sites: Base[]) {
  const recycling = reclaimMonth(sites)
  const school = academyClose(w, sites)
  if (!school.rows.length && !recycling.rows.length) return
  const links: number[] = []
  for (const [b, src] of recycling.positions) {
    const dst = school.positions.get(b)
    if (dst)
      links.push(
        src.energy,
        dst.energy,
        src.used,
        dst.used,
        src.inputs,
        dst.inputs,
      )
  }
  const out = batch(live, 249, school.rows, recycling.rows, links)
  recycling.post(out.second)
  school.post(out.first)
}
