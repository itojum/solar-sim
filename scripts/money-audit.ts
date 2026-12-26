// Cash held by households, firms, treasuries and banks, reconciled with the
// revenue that nobody paid and the expense that nobody received.
// Usage: see docs/money-audit.md
import { readFileSync } from 'node:fs'
import { createWorld, step } from '../src/sim/index'
import { YEAR } from '../src/sim/core'
import type { World } from '../src/sim/types'

const [source = '2026', skip = '0', span = '24'] = process.argv.slice(2)
const w: World = source.endsWith('.json')
  ? JSON.parse(readFileSync(source, 'utf8'))
  : createWorld(Number(source))
for (let d = 0; d < Number(skip) * YEAR; d++) step(w)

function cash() {
  const o = { 家計: 0, 企業: 0, 国庫: 0, 銀行: 0 }
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto || !f.budget) continue
    o.国庫 += f.budget.reserves - f.budget.debt
    o.銀行 += f.bank?.cash ?? 0
  }
  for (const b of Object.values(w.bases)) {
    for (const g of b.households?.groups ?? []) o.家計 += g.savings
    o.企業 += b.liners?.cash ?? 0
    for (const name in b.businesses) o.企業 += b.businesses[name].reserves
  }
  for (const s of Object.values(w.ships))
    for (const n of s.savings ?? []) o.家計 += n
  return o
}
const total = (o: ReturnType<typeof cash>) =>
  Object.values(o).reduce((a, n) => a + n, 0)

const dt = 30 / YEAR
let gdp = 0,
  sales = 0,
  paid = 0,
  bought = 0,
  booked = 0,
  expense = 0,
  wages = 0,
  promised = 0,
  delivered = 0
const start = cash()
let closed = w.accountsDay
for (let n = 0; n < Number(span);) {
  step(w)
  if (w.accountsDay === closed) continue
  closed = w.accountsDay
  n++
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto || !f.budget || !f.accounts) continue
    gdp += f.accounts.gdp * dt
    promised += (f.budget.defense + f.budget.infrastructure) * dt
    delivered += (f.accounts.audit?.procurement ?? 0) * dt
  }
  for (const b of Object.values(w.bases)) {
    const p = b.plant
    if (!p || b.status === 'abandoned') continue
    for (let i = 0; i < 40; i++) {
      const sold = p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)
      paid += Math.max(0, sold) * (p.salePrice?.[i] || p.price[i])
      bought += p.inputs[i] * p.price[i]
      booked += p.inputs[i] * (p.unitCost?.[i] ?? p.price[i])
    }
    for (const name in b.businesses) {
      const x = b.businesses[name]
      if (x.state === '閉鎖' || name === '研究所' || name === '大学') continue
      if (!b.serviceMarket?.[name as never]) sales += x.revenue ?? 0
      expense += x.cost ?? 0
      wages += x.payroll ?? 0
    }
  }
}
const end = cash()
const rows: [string, number][] = [
  ['買い手が代金を払わない売上（建設・輸送用の資材）', sales - paid],
  ['売り手の受取と買い手の費用の差（中間投入）', bought - booked],
  ['受け取り手のない費用（保守、雑費など）', -(expense - wages - booked)],
  ['納品されなかった国防・公共予算', -(promised - delivered)],
]
const pct = (n: number) => ((100 * n) / gdp).toFixed(2).padStart(7) + '%'
console.log(source, '期数', span, '（GDP比、期間平均）')
for (const k of Object.keys(start) as (keyof typeof start)[])
  console.log(pct(end[k] - start[k]), k + 'の現金')
const change = total(end) - total(start)
console.log(pct(change), '現金の合計の増減')
for (const [name, n] of rows) console.log(pct(n), name)
console.log(pct(change - rows.reduce((a, r) => a + r[1], 0)), '説明できない差')
