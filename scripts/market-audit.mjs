// npm run simulate のセーブを時系列で渡す。履歴を進めず各期末を集計する。
// 例  node scripts/market-audit.mjs saves/seed2026-{20,100,200}.json.gz
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { basename } from 'node:path'

const previous = new Map()
const percent = (n, total) =>
  total ? Math.round((1000 * n) / total) / 10 : null

function audit(path) {
  const data = readFileSync(path)
  const { world: w } = JSON.parse(
    (data[0] === 0x1f ? gunzipSync(data) : data).toString(),
  )
  const last = previous.get(w.seed)
  if (last && last.day >= w.day)
    throw new Error('同じシードは古いセーブから順に指定してください')
  const paused = new Set()
  const supply = new Map()
  const shortages = new Set(),
    exports = new Set()
  let firms = 0,
    closed = 0,
    reopened = 0,
    stillPresent = 0,
    known = 0,
    foreign = 0,
    allInputs = 0
  let badStock = 0,
    badOrders = 0,
    offEarth = 0
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned') continue
    for (const [name, x] of Object.entries(b.businesses ?? {})) {
      const key = b.id + '/' + name
      firms++
      if (x.state === '閉鎖') closed++
      if (x.state === '休止') paused.add(key)
      if (last?.paused.has(key)) {
        stillPresent++
        if (x.state === '稼働' || x.state === '減産') reopened++
      }
    }
    const p = b.plant
    if (!p) continue
    const flow = w.ground?.flows[b.id]
    for (let i = 0; i < p.stock.length; i++) {
      if (flow) {
        const key = b.ownerId + '/' + b.bodyId + '/' + i
        if (flow.curtailed[i] > 1e-8) shortages.add(key)
        if (flow.exports[i] > 1e-8) exports.add(key)
        if (!(
          Object.values(flow).every(
            (values) => Number.isFinite(values[i]) && values[i] >= 0,
          ) &&
          flow.unmet[i] <= flow.ordered[i] + 1e-8 &&
          flow.alternate[i] <= flow.ordered[i] + 1e-8 &&
          flow.curtailed[i] <= flow.unmet[i] + 1e-8
        ))
          badOrders++
      }
      // 日次在庫の5品目は simulate 本体が検査する。
      if (i < 5) continue
      if (!Number.isFinite(p.stock[i]) || p.stock[i] < -1e-8) badStock++
      if (p.made[i] > 0) {
        if (!supply.has(i)) supply.set(i, new Map())
        const producers = supply.get(i)
        producers.set(b.ownerId, (producers.get(b.ownerId) ?? 0) + p.made[i])
        if (b.bodyId !== 'earth') offEarth += p.made[i] * p.price[i]
      }
      const value = p.inputs[i] * p.price[i]
      if (!(value > 0)) continue
      allInputs += value
      // 在庫の原産地構成で推計する。再輸出者を生産者に数えない。
      const mix = Object.entries(p.origins?.mix[i] ?? {})
      const total = mix.reduce((n, [, share]) => n + share, 0)
      if (!(total > 0)) continue
      for (const [route, share] of mix) {
        let id = route.split('>')[0]
        while (w.factions[id]?.mergedInto) id = w.factions[id].mergedInto
        if (!w.factions[id]) continue
        known += (value * share) / total
        if (id !== b.ownerId) foreign += (value * share) / total
      }
    }
  }
  let top = 0
  for (const book of supply.values()) {
    const quantities = [...book.values()]
    top += Math.max(...quantities) / quantities.reduce((a, b) => a + b, 0)
  }
  let badBudget = 0,
    relief = 0,
    held = 0,
    restrictions = 0
  for (const [id, f] of Object.entries(w.factions)) {
    const policy = w.regionalPolicy?.byOwner[id]
    const paid = policy?.relief ?? 0
    relief += paid
    held += policy?.heldValue ?? 0
    restrictions += policy?.restricted.filter(Boolean).length ?? 0
    const budget = f.subsidyBudget
    if (!budget) {
      if (paid !== 0) badBudget++
      continue
    }
    const epsilon = 1e-8 * Math.max(1, budget.limit)
    const allocated = Object.values(budget.allocations ?? {}).reduce(
      (a, b) => a + b,
      0,
    )
    if (
      ![paid, budget.limit, budget.paid, allocated].every(
        (n) => Number.isFinite(n) && n >= 0,
      ) ||
      paid > (budget.allocations?.industry ?? 0) + epsilon ||
      budget.paid > budget.limit + epsilon ||
      Math.abs(allocated - budget.paid) > epsilon
    )
      badBudget++
  }
  previous.set(w.seed, { day: w.day, paused })
  if (badStock || badOrders || badBudget) process.exitCode = 1
  return {
    save: basename(path),
    bytes: data.length,
    seed: w.seed,
    firms,
    closed,
    closedPct: percent(closed, firms),
    paused: paused.size,
    reopened: last ? reopened : null,
    stillPresent: last ? stillPresent : null,
    products: supply.size,
    meanTopProducerPct: percent(top, supply.size),
    importedInputPct: percent(foreign, known),
    knownInputPct: percent(known, allInputs),
    offEarthGoodsCr: Math.round(offEarth * w.usdPerCr),
    shortMarkets: w.ground ? shortages.size : null,
    alsoExporting: w.ground
      ? [...shortages].filter((key) => exports.has(key)).length
      : null,
    restrictions: w.regionalPolicy ? restrictions : null,
    reliefCr: w.regionalPolicy ? Math.round(relief * w.usdPerCr) : null,
    heldCr: w.regionalPolicy ? Math.round(held * w.usdPerCr) : null,
    badBudget,
    badStock,
    badOrders,
  }
}
if (process.argv.length < 3)
  throw new Error('simulate のセーブを指定してください')
for (const path of process.argv.slice(2))
  console.log(JSON.stringify(audit(path)))
