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

export function reviewContracts(w: World) {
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
