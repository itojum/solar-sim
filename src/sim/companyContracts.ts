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
  until = w.day + 360,
  awards = (f.awards ?? 0) + 1,
) {
  const l = w.lines![key]
  ;(w.priority ??= {})[buyer] = {
    key,
    company: f.id,
    until,
    start: w.day,
    minimum,
    sent: 0,
  }
  f.awards = awards
  note(w, f, w.bases[l.from], w.bases[l.to].name + '向けの優先輸送契約を獲得')
}

// Ownership, operating permission and an active manufacturing lot are
// independent requirements. Preserve the buyer and lot insertion order.
function authority(
  w: World,
  l: SupplyLine | undefined,
  f: Company | undefined,
) {
  if (!l || !f) return 0
  const from = w.bases[l.from],
    to = w.bases[l.to]
  if (!from || !to) return 0
  return (
    +(from.ownerId === l.seller) +
    2 * +(to.ownerId === l.buyer) +
    4 * +!f.closed +
    8 * +allowed(w, f, from) +
    16 * +allowed(w, f, to) +
    32 * +(facilityName(from, l.item) === f.specialty) +
    64 *
      +!!from.plots?.[f.specialty]?.lots.some(
        (a) => a.owner === f.id && !a.stopped,
      )
  )
}

function reviewBook(w: World) {
  const firms = new Map<Company, number>(),
    buyers = new Map<string, number>()
  const firm = (f: Company) => {
    if (!firms.has(f)) firms.set(f, firms.size)
    return firms.get(f)!
  }
  const buyer = (id: string) => {
    if (!buyers.has(id)) buyers.set(id, buyers.size)
    return buyers.get(id)!
  }
  const current = Object.entries(w.priority ?? {})
  const rows: number[] = [],
    offers: number[] = []
  const keys: { key: string; f: Company; buyer: string }[] = []
  const pairs = new Map<string, Map<Company, number>>()
  let pairCount = 0
  for (const [id, c] of current) {
    const f = w.companies?.[c.company],
      l = w.lines?.[c.key]
    rows.push(
      buyer(id),
      f ? firm(f) : -1,
      authority(w, l, f),
      l?.misses ?? 0,
      c.until,
      c.sent,
      c.minimum,
      0,
    )
  }
  if (w.companyPriority && (w.day - START_DAY) % 360 === 0)
    for (const key in w.lines) {
      const l = w.lines[key],
        from = w.bases[l.from],
        p = w.bases[l.to]?.plant
      const name = from && facilityName(from, l.item)
      if (!name || !p) continue
      for (const lot of from.plots?.[name]?.lots ?? []) {
        const f = w.companies?.[lot.owner]
        if (!f) continue
        let group = pairs.get(l.buyer)
        if (!group) pairs.set(l.buyer, (group = new Map()))
        if (!group.has(f)) group.set(f, pairCount++)
        keys.push({ key, f, buyer: l.buyer })
        offers.push(
          buyer(l.buyer),
          firm(f),
          group.get(f)!,
          authority(w, l, f),
          f.lastIncome ?? 0,
          l.misses ?? 0,
          l.trips,
          l.profit,
          l.quantity,
          p.stock[l.item],
          p.target[l.item],
          lot.units,
          l.interval,
          f.trust?.score ?? 50,
          0,
          0,
        )
      }
    }
  if (!rows.length && !offers.length) return
  const n = buyers.size,
    m = firms.size
  const terms = 6 + 5 * m + n,
    auction = terms + rows.length,
    bids = auction + 3 + 3 * n + m + 2 * pairCount
  const out = engine!.world!.ledger(190, bids + offers.length, (d) => {
    d.set([w.day, START_DAY, +!!w.companyPriority, m, n, current.length])
    for (const [f, k] of firms)
      d.set(
        [
          f.fulfilled ?? 0,
          f.breaches ?? 0,
          f.trust?.fulfilled ?? 0,
          f.trust?.missed ?? 0,
          f.awards ?? 0,
        ],
        6 + k * 5,
      )
    d.set(rows, terms)
    d.set([n, m, pairCount], auction)
    d.set(offers, bids)
  })
  for (const [j, [id, c]] of current.entries()) {
    const status = out[terms + 8 * j + 7]
    if (!status) continue
    if (status !== 1) {
      const f = w.companies![c.company],
        k = 6 + 5 * firms.get(f)!
      if (status === 2) {
        trustBook(f).fulfilled = out[k + 2]
        f.fulfilled = out[k]
      } else {
        if (status === 3) trustBook(f).missed = out[k + 3]
        f.breaches = out[k + 1]
      }
      note(
        w,
        f,
        w.bases[f.home],
        status === 2
          ? '優先輸送契約を満了'
          : '優先輸送契約を終了（供給不足・資格喪失）',
      )
    }
    delete w.priority![id]
  }
  for (const j of out.subarray(auction + 3 + 2 * n, auction + 3 + 3 * n)) {
    if (j < 0) continue
    const { key, buyer, f } = keys[j]
    recordAward(
      w,
      buyer,
      key,
      f,
      out[bids + 16 * j + 15],
      out[1],
      out[6 + 5 * firms.get(f)! + 4],
    )
  }
}

export function reviewContracts(w: World) {
  if (engine?.world) return reviewBook(w)
  const book = w.priority
  for (const buyer in book) {
    const c = book[buyer],
      f = w.companies?.[c.company],
      l = w.lines?.[c.key]
    if (
      !f ||
      !l ||
      !eligible(w, l, f) ||
      l.misses >= 2 ||
      w.day >= c.until ||
      !w.companyPriority
    ) {
      if (f && w.companyPriority) {
        const ok = w.day >= c.until && c.sent >= c.minimum
        if (ok) trustBook(f).fulfilled++
        else if (l && eligible(w, l, f) && (l.misses >= 2 || w.day >= c.until))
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
