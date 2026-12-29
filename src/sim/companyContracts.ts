import { engine } from '../wasm/engine'
import { trustBook, trustSignal } from './companyTrust'
import { START_DAY } from './core'
import { facilityName } from './factories'
import { allowed, note, type Company } from './companies'
import type { World } from './types'
import type { SupplyLine } from './lines'

export type Priority = {
  key: string
  company: string
  until: number
  minimum: number
  sent: number
  start: number
}
function eligible(w: World, l: SupplyLine, f: Company) {
  const b = w.bases[l.from],
    to = w.bases[l.to]
  return (
    b &&
    to &&
    b.ownerId === l.seller &&
    to.ownerId === l.buyer &&
    !to.blockade &&
    !f.closed &&
    allowed(w, f, b) &&
    allowed(w, f, to) &&
    facilityName(b, l.item) === f.specialty &&
    b.plots?.[f.specialty]?.lots.some((x) => x.owner === f.id && !x.stopped)
  )
}
function recordAward(
  w: World,
  buyer: string,
  key: string,
  f: Company,
  minimum: number,
) {
  const l = w.lines![key]
  ;(w.priority ??= {})[buyer] = {
    key,
    company: f.id,
    until: w.day + 360,
    start: w.day,
    minimum,
    sent: 0,
  }
  f.awards = (f.awards ?? 0) + 1
  note(w, f, w.bases[l.from], w.bases[l.to].name + '向けの優先輸送契約を獲得')
}

// Use dense indices for buyers, companies and each distinct pair. Selection
// order is established by the first *positive* offer inside the ledger.
function awardContracts(w: World, awarded: Set<string>) {
  const companies = new Map<string, number>()
  const buyers = new Map<string, Map<string, number>>()
  const keys: { key: string; f: Company; buyer: string }[] = []
  const offers: number[] = []
  let pairs = 0
  for (const key in w.lines) {
    const l = w.lines[key]
    if (w.priority?.[l.buyer]) continue
    const from = w.bases[l.from],
      p = w.bases[l.to]?.plant
    const name = from && facilityName(from, l.item)
    if (!name || !p) continue
    for (const lot of from.plots?.[name]?.lots ?? []) {
      const f = w.companies?.[lot.owner]
      if (!f) continue
      if (!companies.has(f.id)) companies.set(f.id, companies.size)
      let group = buyers.get(l.buyer)
      if (!group) buyers.set(l.buyer, (group = new Map()))
      if (!group.has(f.id)) group.set(f.id, pairs++)
      keys.push({ key, f, buyer: l.buyer })
      offers.push(
        0,
        companies.get(f.id)!,
        group.get(f.id)!,
        +!!eligible(w, l, f),
        f.lastIncome ?? 0,
        l.misses ?? 0,
        l.trips,
        l.profit,
        l.quantity,
        p.stock[l.item],
        p.target[l.item],
        lot.units,
        l.interval,
        trustSignal(f),
        0,
        0,
      )
    }
  }
  if (!offers.length) return
  const ids = new Map(Array.from(buyers.keys(), (id, i) => [id, i]))
  const n = buyers.size,
    m = companies.size,
    offset = 3 + 3 * n + m + 2 * pairs
  const result = engine!.world!.ledger(101, offset + offers.length, (data) => {
    data.set([n, m, pairs])
    for (const [id, index] of companies)
      data[3 + 3 * n + index] = +awarded.has(id)
    data.set(offers, offset)
    for (const [j, row] of keys.entries())
      data[offset + 16 * j] = ids.get(row.buyer)!
  })
  for (const j of result.subarray(3 + 2 * n, 3 + 3 * n)) {
    if (j < 0) continue
    const { buyer, key, f } = keys[j]
    recordAward(w, buyer, key, f, result[offset + 16 * j + 15])
  }
}

function expiredContracts(w: World) {
  const rows: number[] = [w.day, +!!w.companyPriority]
  for (const id in w.priority) {
    const c = w.priority[id],
      f = w.companies?.[c.company],
      l = w.lines?.[c.key]
    rows.push(
      +!!f,
      +!!(f && l && eligible(w, l, f)),
      l?.misses ?? 0,
      c.until,
      c.sent,
      c.minimum,
      0,
    )
  }
  if (rows.length > 2)
    return engine!.world!.ledger(100, rows.length, (data) => data.set(rows))
}

export function reviewContracts(w: World) {
  const book = w.priority
  const expired = engine?.world ? expiredContracts(w) : undefined
  let k = 8
  for (const buyer in book) {
    const c = book[buyer],
      f = w.companies?.[c.company],
      l = w.lines?.[c.key]
    const status = expired?.[k]
    k += 7
    if (
      status !== undefined
        ? status !== 0
        : !f ||
          !l ||
          !eligible(w, l, f) ||
          l.misses >= 2 ||
          w.day >= c.until ||
          !w.companyPriority
    ) {
      if (f && w.companyPriority) {
        const ok =
          status !== undefined
            ? status === 2
            : w.day >= c.until && c.sent >= c.minimum
        if (ok) trustBook(f).fulfilled++
        else if (
          status !== undefined
            ? status === 3
            : l && eligible(w, l, f) && (l.misses >= 2 || w.day >= c.until)
        )
          trustBook(f).missed++
        if (ok) f.fulfilled = (f.fulfilled ?? 0) + 1
        else f.breaches = (f.breaches ?? 0) + 1
        note(
          w,
          f,
          w.bases[f.home],
          ok
            ? '優先輸送契約を満了'
            : '優先輸送契約を終了（供給不足・資格喪失）',
        )
      }
      delete book[buyer]
    }
  }
  if (!w.companyPriority || (w.day - START_DAY) % 360) return
  // A restored book may contain awards from a different starting month.
  const awarded = new Set(Object.values(book ?? {}).map((c) => c.company))
  if (engine?.world) return awardContracts(w, awarded)
  type Bid = { key: string; f: Company; score: number }
  const bids = new Map<string, Map<string, Bid>>()
  for (const key in w.lines) {
    const l = w.lines[key]
    if (
      book?.[l.buyer] ||
      l.misses ||
      l.trips < 2 ||
      l.profit <= 0 ||
      l.quantity <= 0
    )
      continue
    const b = w.bases[l.from],
      to = w.bases[l.to],
      name = b && facilityName(b, l.item)
    if (
      !name ||
      !to?.plant ||
      !(to.plant.stock[l.item] < to.plant.target[l.item])
    )
      continue
    for (const lot of b?.plots?.[name]?.lots ?? []) {
      const f = w.companies?.[lot.owner]
      if (
        !f ||
        awarded.has(f.id) ||
        !eligible(w, l, f) ||
        !((f.lastIncome ?? 0) > 0)
      )
        continue
      const shortage = 1 - to.plant.stock[l.item] / to.plant.target[l.item]
      const score =
        ((shortage * l.quantity * lot.units) / Math.max(30, l.interval)) *
        (1 + 0.03 * trustSignal(f))
      if (!(score > 0)) continue
      let offers = bids.get(l.buyer)
      if (!offers) bids.set(l.buyer, (offers = new Map()))
      if (score > (offers.get(f.id)?.score ?? 0))
        offers.set(f.id, { key, f, score })
    }
  }
  for (const [buyer, offers] of bids) {
    let best: Bid | undefined
    for (const bid of offers.values())
      if (!awarded.has(bid.f.id) && (!best || bid.score > best.score))
        best = bid
    if (!best) continue
    const { key, f } = best
    const l = w.lines![key]
    const minimum = l.quantity * Math.max(1, Math.floor(360 / l.interval) * 0.5)
    recordAward(w, buyer, key, f, minimum)
    awarded.add(f.id)
  }
}
export function priority(w: World, l: SupplyLine) {
  const c = w.priority?.[l.buyer]
  return (
    !!c &&
    w.companyPriority &&
    w.day < c.until &&
    c.key === l.from + '|' + l.to + '|' + l.item
  )
}
