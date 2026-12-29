import { projectBuild } from './projectBuild'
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
      336 +
      4 * (b.factories?.length ?? 0) +
      3 * b.facilities.length +
      4 * (b.households?.groups.length ?? 0) +
      17 * (b.factoryProjects?.length ?? 0) +
      4 * Object.keys(b.businesses ?? {}).length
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
  const works = projectBuild(w, sites)
  const recycling = reclaimMonth(sites)
  const school = academyClose(w, sites)
  if (!school.rows.length && !recycling.rows.length && !works.rows.length)
    return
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
  if (!works.rows.length) {
    const out = batch(live, 249, school.rows, recycling.rows, links)
    recycling.post(out.second)
    school.post(out.first)
    return
  }
  // Forward the actual remaining stocks before recycling and training.
  // Each destination is relative to the embedded ledger 249.
  const offsets: number[] = []
  const rec = 2 + school.rows.length
  for (const [b, src] of works.positions) {
    const r = recycling.positions.get(b)
    if (r) {
      for (const k of [
        'energy',
        'used',
        'inputs',
        'localEnergy',
        'metal',
        'copper',
      ] as const)
        offsets.push(src[k], rec + r[k])
    } else {
      const dst = school.positions.get(b)
      if (dst)
        offsets.push(
          src.energy,
          2 + dst.energy,
          src.used,
          2 + dst.used,
          src.inputs,
          2 + dst.inputs,
        )
    }
  }
  const at = 2 + works.rows.length + offsets.length
  const end = rec + recycling.rows.length
  const data = live.ledger(252, at + end + links.length, (d) => {
    d[0] = works.rows.length
    d[1] = offsets.length
    d.set(works.rows, 2)
    d.set(offsets, 2 + works.rows.length)
    d[at] = school.rows.length
    d[at + 1] = recycling.rows.length
    d.set(school.rows, at + 2)
    d.set(recycling.rows, at + rec)
    d.set(links, at + end)
  })
  works.post(data.subarray(2, 2 + works.rows.length))
  const out = {
    first: data.subarray(at + 2, at + rec),
    second: data.subarray(at + rec, at + end),
  }
  recycling.post(out.second)
  school.post(out.first)
}
