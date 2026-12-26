// Cash held by households, firms, treasuries, banks and funds, reconciled with
// every receipt that has no payer and every payment that has no recipient.
// Usage: see docs/money-audit.md
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createWorld, step } from '../src/sim/index'
import { YEAR } from '../src/sim/core'
import { facilityName } from '../src/sim/factories'
import { dome } from '../src/sim/habitat'
import { materialBills } from '../src/sim/invoices'
import { methodTech } from '../src/sim/methods'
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
for (let d = 0; d < Number(skip) * YEAR; d++) step(w)

// Whether a local firm will enter the shipments of this product in its books.
function maker(b: Base, i: number) {
  const x = b.businesses?.[facilityName(b, i) ?? '']
  return !!x && x.state !== '閉鎖'
}
const shipped = (b: Base, i: number) =>
  (b.enterpriseStock?.shipped[i] ?? 0) * (b.plant?.price[i] ?? 0)

// Money already earned but not yet in anyone's account counts as well, so a
// payment that takes a month to arrive does not look like a loss.
function cash() {
  const o = { 家計: 0, 企業: 0, 国庫: 0, 銀行: 0, 機関投資家: 0, 決済中: 0 }
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto || !f.budget) continue
    o.国庫 += f.budget.reserves
    o.銀行 += f.bank?.cash ?? 0
    o.機関投資家 +=
      (f.budget.finance?.cash ?? 0) + (f.budget.finance?.escrow ?? 0)
  }
  for (const b of Object.values(w.bases)) {
    for (const g of b.households?.groups ?? []) o.家計 += g.savings
    for (const name in b.businesses) o.企業 += b.businesses[name].reserves
    o.銀行 += b.institutions?.pool ?? 0
    // Benefits and public pay reach residents at the start of the next month.
    o.決済中 += (b.transfer ?? 0) + (b.publicPay ?? 0) + (b.pension ?? 0)
    // Merchants paid their suppliers before selling the goods.
    o.決済中 += b.merchants ?? 0
    const p = b.plant
    if (!p) continue
    // The treasury settles delivered orders at the next closing.
    o.決済中 -= (p.warrant?.delivered ?? 0) + (p.warrant?.civil ?? 0)
    // Goods shipped after the closing enter the maker's next month's sales.
    for (let i = 0; i < 40; i++) if (maker(b, i)) o.決済中 += shipped(b, i)
  }
  return o
}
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
const start = cash()
let closed = w.accountsDay
// Units shipped by ports where no firm makes the product. Nobody ever books
// them as sales, so the count only grows.
const orphans = new Map<string, number>()
function reexports(record: boolean) {
  for (const b of Object.values(w.bases))
    for (let i = 0; i < 40; i++) {
      const key = b.id + ':' + i
      const units = b.enterpriseStock?.shipped[i] ?? 0
      if (maker(b, i) || !units) {
        orphans.delete(key)
        continue
      }
      const added = units - (orphans.get(key) ?? 0)
      if (record && added > 0)
        post('作り手のない輸出', 0, added * (b.plant?.price[i] ?? 0))
      orphans.set(key, units)
    }
}
reexports(false)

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
  reexports(true)
}
const end = cash()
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
