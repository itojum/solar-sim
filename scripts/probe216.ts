import { lineKey } from '../src/sim/lines'
import {
  createWorld as initial,
  step as advance,
  type Faction,
  type World,
} from '../src/sim'
import { relationKey } from '../src/sim/core'
import { withReview } from '../src/sim/sovereignty'
export { bodyNames } from '../src/sim'
type Pact = { source: string; until: number; misses: number }
type Model = World & { supportStudy?: Record<string, Pact> }
function counters() {
  return {
    war: 0,
    economic: 0,
    recovered: 0,
    unchanged: 0,
    chosen: 0,
    refused: 0,
    exits: 0,
    breaches: 0,
    dues: 0,
    aid: 0,
    paid: 0,
    miss: 0,
    fulfilled: 0,
    peak: 0,
    periods: 0,
    free: 0,
    empty: 0,
    sites: 0,
    observations: 0,
    hhi: 0,
  }
}
let log = counters()
export function createWorld(seed: number, mode: string) {
  const w: Model = initial(seed)
  log = counters()
  if (mode === 'trial') w.supportStudy = {}
  return w
}
const busy = (w: World, id: string) =>
  w.wars.some((a) => a.defender === id || a.attacker === id)
function room(f: Faction) {
  const b = f.budget
  return b
    ? Math.max(0, Math.min(b.revenue / 1200, b.reserves - b.spending / 12))
    : 0
}
export function pay(a: Faction, b: Faction, due: number) {
  if (a === b || !a.budget || !b.budget || !(due > 0) || room(a) < due)
    return false
  a.budget.reserves -= due
  b.budget.reserves += due
  return true
}
function route(w: World, from: string, to: string) {
  for (const r of Object.values(w.agreements ?? {})) {
    if (
      r.seller !== from ||
      r.buyer !== to ||
      r.state !== '有効' ||
      r.item >= 5 ||
      !r.delivered ||
      r.expires < w.day
    )
      continue
    const a = w.bases[r.from],
      b = w.bases[r.to]
    if (
      a?.ownerId === from &&
      b?.ownerId === to &&
      !a.blockade &&
      !b.blockade &&
      a.status !== 'abandoned' &&
      b.status !== 'abandoned' &&
      (a.bodyId === b.bodyId ||
        w.lines?.[lineKey(a, b, r.item)] ||
        r.inTransit > 0)
    )
      return true
  }
  return false
}
export function alternative(w: Model, a: Faction, partner: string) {
  if (!partner) {
    log.unchanged++
    return false
  }
  const book = w.supportStudy
  if (!book) return false
  if (book[a.id]) return true
  const start = performance.now()
  const choices = Object.keys(a.bilateral ?? {})
    .filter((id) => id !== partner && id !== a.id)
    .sort((x, y) => a.bilateral![y] - a.bilateral![x])
    .slice(0, 5)
  for (const id of choices) {
    const b = w.factions[id]
    if (
      !b ||
      b.mergedInto ||
      b.overlordId ||
      busy(w, id) ||
      (w.relations[relationKey(id, a.id)] ?? 0) < 0 ||
      room(b) <= 0 ||
      room(a) <= 0
    )
      continue
    if (!route(w, id, a.id)) continue
    book[a.id] = { source: id, until: w.day + 1080, misses: 0 }
    log.chosen++
    log.peak = Math.max(log.peak, performance.now() - start)
    return true
  }
  log.peak = Math.max(log.peak, performance.now() - start)
  log.refused++
  return false
}
export function receipts(w: Model) {
  const start = performance.now()
  const imports: Record<string, Record<string, number>> = {}
  for (const d of w.unposted ?? []) {
    if (!w.factions[d.buyer]?.parentId || d.buyer === d.seller || d.value <= 0)
      continue
    const row = (imports[d.buyer] ??= {})
    row[d.seller] = (row[d.seller] ?? 0) + d.value
  }
  for (const amounts of Object.values(imports)) {
    const values = Object.values(amounts),
      total = values.reduce((a, b) => a + b, 0)
    log.hhi += values.reduce((a, b) => a + (b / total) ** 2, 0)
    log.observations++
  }
  for (const a of Object.values(w.factions)) {
    if (!a.parentId || a.mergedInto) continue
    log.periods++
    if (!a.overlordId) log.free++
  }
  for (const b of Object.values(w.bases)) {
    if (!b.population || b.unmanned || !w.factions[b.ownerId].parentId) continue
    log.sites++
    if (b.stock.food <= 0) log.empty++
  }
  for (const [id, p] of Object.entries(w.supportStudy ?? {})) {
    const a = w.factions[id],
      b = w.factions[p.source]
    const end = () => {
      delete w.supportStudy![id]
      log.exits++
    }
    if (
      w.day >= p.until ||
      a.overlordId ||
      b.overlordId ||
      a.mergedInto ||
      b.mergedInto ||
      busy(w, id) ||
      busy(w, b.id) ||
      (w.relations[relationKey(id, b.id)] ?? 0) < 0
    ) {
      end()
      continue
    }
    // A monthly retainer in exchange for a reimbursement on actual arrivals.
    const fee = (a.budget?.revenue ?? 0) / 120000
    if (!pay(a, b, fee)) {
      log.breaches++
      end()
      continue
    }
    log.dues += fee
    let eligible = 0
    for (const d of w.unposted ?? [])
      if (d.buyer === id && d.seller === b.id && d.item < 5 && d.quantity > 0)
        eligible += d.value
    const amount = Math.min(eligible * 0.05, (b.budget?.revenue ?? 0) / 1200)
    if (pay(b, a, amount)) {
      log.fulfilled++
      log.aid += amount
      log.paid += eligible
      p.misses = 0
    } else {
      log.miss++
      if (++p.misses >= 3) {
        log.breaches++
        end()
      }
    }
  }
  log.peak = Math.max(log.peak, performance.now() - start)
}
function decision(kind: string, source: string, country: Faction) {
  if (!country.parentId) return
  if (kind === 'liberate') log.recovered++
  else if (source === 'war') log.war++
  else log.economic++
}
const observer = { alternative, receipts, decision }
export function step(w: Model) {
  withReview(observer, () => advance(w))
}
export function report(w: Model) {
  const n = Object.values(w.factions).filter((f) => f.parentId).length
  const cr = w.usdPerCr ?? 1
  return {
    ...log,
    n,
    dues: log.dues * cr,
    aid: log.aid * cr,
    paid: log.paid * cr,
    hhi: log.observations ? log.hhi / log.observations : null,
    meanFreeYears: n ? (log.free * 30) / 365.25 / n : null,
  }
}
