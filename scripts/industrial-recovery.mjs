// Usage: node scripts/industrial-recovery.mjs saves/seed*-200.json.gz
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// Each facility is unique within a base. Use its ID to distinguish cities
// with the same name and to follow a site through a change of government.
function history(w) {
  const lastClose = new Map()
  const lastStart = new Map()
  let closures = 0,
    restarts = 0,
    early = 0,
    repeat = 0,
    farms = 0
  for (const e of w.chronicle) {
    if (e.kind !== 'development') continue
    const id = e.actors[1]
    const name = w.bases[id]?.name
    if (!name || !e.text.startsWith(name)) continue
    const match = /^[ので](.+?)が(採算悪化で閉鎖|再開)/.exec(
      e.text.slice(name.length),
    )
    if (!match) continue
    const key = id + '|' + match[1]
    if (match[2] === '再開') {
      restarts++
      if (e.day - lastClose.get(key) < 360) early++
      if (e.text.includes('（農場が出資）')) farms++
      lastStart.set(key, e.day)
    } else {
      closures++
      if (e.day - lastStart.get(key) <= 2 * 365.2425) repeat++
      lastClose.set(key, e.day)
      lastStart.delete(key)
    }
  }
  return { closures, restarts, early, repeat, farms }
}

function accounts(w) {
  const cities = Object.values(w.bases).filter(
    (b) => b.kind === 'city' && b.status !== 'abandoned',
  )
  const cr = w.usdPerCr ?? 1
  let wages = 0,
    overdue = 0,
    lossMaking = 0
  const mines = []
  const yards = []
  for (const b of cities) {
    for (const x of Object.values(b.businesses)) {
      wages += x.payroll ?? 0
      overdue += x.arrears ?? 0
      if (x.profit < 0) lossMaking += x.arrears ?? 0
    }
    const mine = b.businesses.採掘場
    const price = b.plant.salePrice?.[1] || b.plant.price[1]
    const sold = mine.revenue / price
    mines.push({
      city: b.name,
      unitRevenueCr: sold ? price * cr : null,
      unitCostCr: sold ? (mine.cost * cr) / sold : null,
      profitCr: mine.profit * cr,
      overdueCr: (mine.arrears ?? 0) * cr,
    })
    const yard = b.businesses.造船所
    if (yard && yard.state !== '閉鎖')
      yards.push({
        city: b.name,
        salesCr: yard.revenue * cr,
        profitCr: yard.profit * cr,
        overdueCr: (yard.arrears ?? 0) * cr,
      })
  }
  const sum = (sites) => sites.reduce((n, x) => n + x.profitCr, 0)
  return {
    overduePct: wages ? (100 * overdue) / wages : null,
    lossMakingPct: overdue ? (100 * lossMaking) / overdue : null,
    mineProfitCr: sum(mines),
    yardProfitCr: sum(yards),
    mines,
    yards,
  }
}

for (const file of process.argv.slice(2)) {
  const { world } = JSON.parse(gunzipSync(readFileSync(file)))
  console.log(JSON.stringify({ file, ...history(world), ...accounts(world) }))
}
