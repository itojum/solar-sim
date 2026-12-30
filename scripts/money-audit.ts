// Cash held by households, firms, treasuries, banks and funds, reconciled with
// every receipt that has no payer and every payment that has no recipient.
// Usage: see docs/investigations/money-audit.md
import { cash } from './cash'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createWorld, step } from '../src/sim/index'
import { YEAR } from '../src/sim/core'
import { dome } from '../src/sim/habitat'
import { materialBills } from '../src/sim/invoices'
import { methodTech } from '../src/sim/methods'
import {
  bookCargoes,
  dropUnpaidExports,
  estimateDeposits,
} from '../src/sim/migrate'
import { services } from '../src/sim/services'
import { consumptionRate } from '../src/sim/tax'
import type { Base, World } from '../src/sim/types'

const [source = '2026', skip = '0', span = '24'] = process.argv.slice(2)
function load(): World {
  if (!/\.json(\.gz)?$/.test(source)) return createWorld(Number(source))
  const file = readFileSync(source)
  const saved = JSON.parse(
    (source.endsWith('.gz') ? gunzipSync(file) : file).toString(),
  )
  return saved.world ?? saved
}
const w = load()
// Saves from before merchants were paid for such exports hold old shipments.
dropUnpaidExports(w)
bookCargoes(w)
estimateDeposits(w)
for (let d = 0; d < Number(skip) * YEAR; d++) step(w)

const total = (o: ReturnType<typeof cash>) =>
  Object.values(o).reduce((a, n) => a + n, 0)

// Pairs of what was booked as received and what was booked as paid.
const pairs: Record<string, [number, number]> = {}
function post(name: string, received: number, paid: number) {
  const row = (pairs[name] ??= [0, 0])
  row[0] += received
  row[1] += paid
}
const yardOverhead = (b: Base) => {
  const dock = b.facilities[5]
  const f = w.factions[b.ownerId]
  return (
    (0.55 * (dock?.level ?? 0) * (1 + b.damage)) /
    (1 + 0.1 * (methodTech(b, '造船所', f).automation - 1))
  )
}
const dt = 30 / YEAR
let gdp = 0
const start = cash(w)
let closed = w.accountsDay

function month() {
  for (const b of Object.values(w.bases)) {
    const p = b.plant
    if (!p || b.status === 'abandoned') continue
    const bills = materialBills(b)
    let sold = 0
    for (let i = 0; i < 40; i++)
      sold +=
        Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)) *
        (p.salePrice?.[i] || p.price[i])
    let materials = bills[dome] ?? 0,
      parts = 0,
      yardSales = 0,
      serviceSales = 0,
      wages = 0
    for (const name in b.businesses) {
      const x = b.businesses[name]
      if (x.state === '閉鎖' || name === '研究所' || name === '大学') continue
      if (name !== dome) materials += bills[name] ?? 0
      wages += (x.payroll ?? 0) === 0 ? 0 : (x.disbursed ?? 0)
      if (name === '造船所') {
        yardSales = x.revenue ?? 0
        // Components of the hulls. The rest is upkeep and wages.
        parts = Math.max(0, (x.cost ?? 0) - (x.payroll ?? 0) - yardOverhead(b))
      } else if (services.includes(name as never))
        serviceSales += x.revenue ?? 0
    }
    const a = b.academy
    const staff = a?.active
      ? (b.businesses?.研究所?.payroll ?? 0) +
        (b.businesses?.大学?.payroll ?? 0)
      : 0
    let spent = 0
    for (const g of b.households?.groups ?? []) spent += g.spent
    const care = b.insurance?.payouts ?? 0
    const visits = Math.max(0, (b.serviceSales ?? 0) - care)
    post('域内の商品', sold, 0)
    post('域内の商品', 0, spent / (1 + consumptionRate) - visits)
    post('域内の商品', 0, materials)
    post('域内の商品', 0, (p.publicOrders ?? 0) + (p.privateOrders ?? 0))
    post('域内の商品', 0, a?.active ? (a.spent ?? 0) - staff : 0)
    post('造船所', yardSales, 0)
    post('造船所', 0, parts)
    post('サービス', serviceSales, visits + care)
    post('賃金', b.labor?.payroll ?? 0, wages + staff)
  }
}
for (let n = 0; n < Number(span);) {
  step(w)
  if (w.accountsDay === closed) continue
  closed = w.accountsDay
  n++
  for (const f of Object.values(w.factions))
    if (!f.mergedInto && f.accounts) gdp += f.accounts.gdp * dt
  month()
}
const end = cash(w)
const pct = (n: number) => ((100 * n) / gdp).toFixed(2).padStart(7) + '%'
console.log(source, '期数', span, '（GDP比、期間平均）')
for (const k of Object.keys(start) as (keyof typeof start)[])
  console.log(pct(end[k] - start[k]), k + 'の現金')
const change = total(end) - total(start)
console.log(pct(change), '現金の合計の増減')
let explained = 0
for (const name in pairs) {
  const [received, paid] = pairs[name]
  explained += received - paid
  console.log(
    pct(received - paid),
    name + '（受取' + pct(received) + '、支払' + pct(paid) + '）',
  )
}
console.log(pct(change - explained), '説明できない差')
