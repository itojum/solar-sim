// Offline audit at the latest closing. No simulated time elapses.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { consumerBreakdown, worldCpi } from '../src/sim/cpi'
import type { World } from '../src/sim/types'

for (const path of process.argv.slice(2)) {
  const w: World = JSON.parse(gunzipSync(readFileSync(path)).toString()).world
  const rows = new Map<string, Map<number, { points: number; empty: number }>>()
  for (const b of Object.values(w.bases)) {
    const pop = b.accounts?.residents
    if (!pop || b.unmanned || !b.accounts?.cpi) continue
    const basket = consumerBreakdown(b)
    if (!basket) throw Error('指数の内訳がありません ' + b.id)
    for (const key of ['world', b.bodyId, b.ownerId]) {
      let group = rows.get(key)
      if (!group) rows.set(key, (group = new Map()))
      for (const { item, points, empty } of basket) {
        let pair = group.get(item)
        if (!pair) group.set(item, (pair = { points: 0, empty: 0 }))
        pair.points += points * pop
        if (empty) pair.empty += pop
      }
    }
  }
  for (const [region, group] of rows) {
    const a = w.bodyAccounts?.[region] ?? w.factions[region]?.accounts
    const population =
      a?.residents ??
      Object.values(w.bodyAccounts!).reduce(
        (n, a) => n + (a.cpi ? a.residents! : 0),
        0,
      )
    const items = [...group].map(([item, pair]) => ({
      item,
      points: pair.points / population,
      emptyShare: pair.empty / population,
    }))
    const reported = a?.cpi ?? worldCpi(w)
    const difference = items.reduce((n, x) => n + x.points, 0) - reported!
    console.log(
      JSON.stringify({ path, region, population, reported, difference, items }),
    )
  }
}
