import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { START_DAY, YEAR } from '../src/sim/core'
import { step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import type { World } from '../src/sim/types'

function study(w: World) {
  layOutWorld(w)
  const year = Math.round((w.day - START_DAY) / YEAR)
  const end = w.day + Math.floor((year === 160 ? 10 : 5) * YEAR)
  const r = {
    seed: w.seed,
    year,
    total: 0,
    closed: 0,
    running: 0,
    unpaid: 0,
    arrears: 0,
    payroll: 0,
    full: 0,
    waiting: 0,
    orders: 0,
    positive: 0,
    stocked: 0,
    output: 0,
    afloat: 0,
  }
  while (w.day < end) {
    step(w)
    if (w.accountsDay !== w.day) continue
    for (const b of Object.values(w.bases)) {
      const x = b.businesses?.銅鉱山,
        p = b.plant,
        i = 9
      if (
        !x ||
        !p ||
        b.bodyId === 'earth' ||
        b.population < 1e6 ||
        b.status === 'abandoned'
      )
        continue
      r.total++
      if (x.state === '閉鎖') {
        r.closed++
        continue
      }
      const orders = (p.inquiries?.[i] ?? 0) + (b.supplyOrders?.[i] ?? 0)
      if (orders > 0) r.orders++
      if (p.target[i] > 0 && p.stock[i] >= 0.9 * p.target[i]) {
        r.full++
        if (orders > 0) r.waiting++
      }
      r.output += p.made[i]
      if (x.state !== '稼働') continue
      r.running++
      r.payroll += x.payroll ?? 0
      r.arrears += x.arrears ?? 0
      if ((x.arrears ?? 0) > 0) {
        r.unpaid++
        if (x.profit > 0) r.positive++
        if ((b.enterpriseStock?.quantity[i] ?? 0) > 0 && orders > 0) r.stocked++
        if ((p.afloat?.[i] ?? 0) > 0) r.afloat++
      }
    }
  }
  return r
}
for (const file of process.argv.slice(2)) {
  const { world } = JSON.parse(gunzipSync(readFileSync(file)))
  console.log(JSON.stringify(study(world)))
}
