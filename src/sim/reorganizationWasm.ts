import type { liveWorld } from '../wasm/live'
import { allowed, spinOff, type Company } from './companies'
import { splitCompany } from './companyDivision'
import { transferCompany } from './succession'
import { founder, foundingShare, smallestScale, typicalSales } from './entry'
import { investable } from './investmentCash'
import { availableCash } from './branchCash'
import { shareOf } from './plots'
import type { Base, World } from './types'

type Live = ReturnType<typeof liveWorld>
function impaired(f: Company) {
  return !f.closed && f.branches.some((r) => r.losses >= 6)
}
function frozen(f: Company) {
  return !!(
    f.closed ||
    f.overdue ||
    f.defaulted ||
    f.branches.some((r) => r.losses)
  )
}
export function acquireBusinesses(api: Live, w: World, live: Company[]) {
  if (!live.some(impaired)) return
  const restricted = new Set(
    Object.values(w.priority ?? {}).map((c) => c.company),
  )
  for (const f of Object.values(w.companies ?? {}))
    if (f.stake) restricted.add(f.stake.holder)
  for (const d of Object.values(w.orbitalDepots ?? {}))
    for (const [key, value] of Object.entries(d.rights?.shares ?? {}))
      if (value && key.startsWith('company/')) restricted.add(key.slice(8))
  const ids = new Map(live.map((f, i) => [f.id, i]))
  const countries = new Map(live.map((f, i) => [f.country, i]))
  // An acquisition can change another seller's branches before its turn.
  let start = 0
  while (start < live.length) {
    const row = [live.length],
      offsets = new Map<number, number>()
    for (const f of live)
      row.push(
        countries.get(f.country)!,
        +frozen(f),
        f.branches.length,
        f.cash,
        f.capital,
        f.debt ?? 0,
        f.invested,
        f.purchases,
      )
    for (let j = start; j < live.length; j++) {
      const f = live[j]
      if (!impaired(f)) continue
      const home = w.bases[f.home],
        origin = home?.businesses?.[f.specialty]
      const at = row.length
      offsets.set(j, at)
      row.push(
        j,
        Number(
          !!(
            f.overdue ||
            f.defaulted ||
            f.stake ||
            restricted.has(f.id) ||
            !origin ||
            origin.state === '閉鎖' ||
            !allowed(w, f, home)
          ),
        ),
        f.branches.length,
        0,
        f.distributed ?? 0,
        -1,
        0,
        0,
      )
      const excluded = new Set<number>()
      for (const r of f.branches) {
        const b = w.bases[r.base],
          p = b?.plots?.[r.name],
          x = b?.businesses?.[r.name],
          l = p?.lots.find((t) => t.owner === f.id),
          a = p?.accounts?.[f.id]
        for (const t of p?.lots ?? []) {
          const i = t.owner ? ids.get(t.owner) : undefined
          if (i !== undefined && i !== j) excluded.add(i)
        }
        const locked = !!(
          r.finance ||
          !l ||
          l.operating ||
          !p ||
          !x ||
          p.last !== w.day ||
          p.pledged ||
          !allowed(w, f, b) ||
          x.state === '閉鎖' ||
          x.arrears ||
          x.customerFunds ||
          x.advanced ||
          x.merchantDue ||
          a?.afloat ||
          a?.arrived
        )
        row.push(
          +locked,
          r.losses,
          r.working ?? 0,
          l?.equipment?.value ?? 0,
          r.cost,
          r.due ?? 0,
          a?.value ?? 0,
          x?.earningsTrend ?? x?.profit ?? 0,
          l?.units ?? 0,
        )
      }
      row[at + 3] = excluded.size
      for (const i of excluded) row.push(i)
    }
    if (!offsets.size) return
    const out = api.ledger(198, row.length, (a) => a.set(row)),
      j = out[0]
    if (j < 0) return
    const t = offsets.get(j)!,
      buyer = out[t + 5],
      k = 1 + 8 * buyer
    transferCompany(w, live[j], live[buyer], out[t + 6], {
      cash: out[k + 3],
      invested: out[k + 6],
      purchases: out[k + 7],
      paid: out[t + 7],
      distributed: out[t + 4],
    })
    start = j + 1
  }
}

export function annualReview(
  api: Live,
  w: World,
  live: Company[],
  counts: Record<string, number>,
) {
  const countries = Object.keys(w.factions),
    ids = new Map(countries.map((id, i) => [id, i]))
  const occupied = new Set<string>(),
    represented = new Set(live.filter((f) => !f.closed).map((f) => f.country))
  const rows = [countries.length],
    sites: { b: Base; names: string[]; at: number }[] = []
  for (const id of countries) {
    const c = w.factions[id]
    rows.push(c.accounts?.gdp ?? 0, +represented.has(id), +!!c.mergedInto)
  }
  const typical = typicalSales(live, w.day),
    scales = new Map<Base, number>()
  let market = 0
  for (const id of countries)
    if (!w.factions[id].mergedInto)
      market += Math.max(0, w.factions[id].accounts?.gdp ?? 0)
  const monthly = (market * 30) / 365.2425
  for (const b of Object.values(w.bases)) {
    const id = ids.get(b.ownerId)
    if (
      id === undefined ||
      !w.factions[b.ownerId].budget ||
      b.blockade ||
      b.status === 'abandoned' ||
      b.status === 'evacuating'
    )
      continue
    const local = ((w.factions[b.ownerId].accounts?.gdp ?? 0) * 30) / 365.2425
    const scale = Math.max(typical, smallestScale(monthly, local))
    scales.set(b, scale)
    const at = rows.length,
      names: string[] = []
    rows.push(id, b.population, counts[b.id] ?? 0, 0, -1)
    for (const name in b.plots) {
      const p = b.plots[name],
        x = b.businesses?.[name],
        t = p.track,
        l = founder(p)
      if (!x || !t || !l || t.last !== w.day || p.last !== w.day) continue
      const annual = t.annualSales ?? [],
        years = t.years
      names.push(name)
      rows.push(
        +!!(p.pledged || l.operating),
        p.streak,
        p.book,
        x.revenue ?? 0,
        x.profit,
        x.reserves,
        x.payroll ?? 0,
        investable(x),
        l.units,
        t.units ?? 10,
        l.sales,
        l.result,
        l.employer?.workers ?? ((x.workers ?? 0) * l.units) / 10,
        +(p.lots.length > 1),
        availableCash(x, l, p),
        l.employer?.reserves ?? 0,
        l.employer?.payroll ?? 0,
        years.length,
        annual.length,
        annual[0] ?? 0,
        annual[1] ?? 0,
        annual[2] ?? 0,
        years[0] ?? 0,
        years[1] ?? 0,
        years[2] ?? 0,
        foundingShare(l, scale),
      )
    }
    rows[at + 3] = names.length
    sites.push({ b, names, at })
  }
  if (sites.length) {
    const result = api.ledger(199, rows.length, (a) => a.set(rows))
    // Founding calls the rights ledger, which reuses the review buffer.
    const chosen = sites.map(({ names, at }) => names[result[at + 4]])
    sites.forEach(({ b }, i) => {
      const name = chosen[i]
      if (name === undefined) return
      const units = foundingShare(founder(b.plots![name])!, scales.get(b)!)
      if (spinOff(w, b, name, units)) occupied.add(b.id)
    })
  }
  divideBusinesses(api, w, live, counts, occupied)
}

export function divideBusinesses(
  api: Live,
  w: World,
  live: Company[],
  counts: Record<string, number>,
  occupied: Set<string>,
) {
  const bases = Object.values(w.bases)
  if (!bases.length) return
  const ids = new Map(bases.map((b, i) => [b.id, i]))
  const restricted = new Set(
    Object.values(w.priority ?? {}).map((c) => c.company),
  )
  const rows = [bases.length],
    parents: { f: Company; at: number }[] = []
  for (const b of bases)
    rows.push(b.population, counts[b.id] ?? 0, +occupied.has(b.id))
  for (const f of live) {
    const report = f.reports,
      last = report?.flows.at(-1)
    if (f.branches.length < 2 || !report || report.day !== w.day || !last)
      continue
    const at = rows.length
    parents.push({ f, at })
    rows.push(
      +!!(frozen(f) || f.debt || f.stake || restricted.has(f.id)),
      f.cash,
      f.capital,
      f.invested,
      w.day - (f.founded ?? w.day),
      report.workers,
      last[0],
      last[2],
      last[7] ?? 0,
      f.branches.length,
      -1,
      0,
      0,
    )
    for (const r of f.branches) {
      const b = w.bases[r.base],
        p = b?.plots?.[r.name],
        x = b?.businesses?.[r.name],
        l = p?.lots.find((t) => t.owner === f.id),
        a = p?.accounts?.[f.id]
      const locked = !!(
        (r.base === f.home && r.name === f.specialty) ||
        r.finance ||
        r.defaulted ||
        r.due ||
        !b ||
        b.ownerId !== f.country ||
        !allowed(w, f, b) ||
        !p ||
        p.last !== w.day ||
        p.streak < 24 ||
        p.pledged ||
        p.sharedBridge ||
        !l ||
        l.operating ||
        l.stopped ||
        !x ||
        x.state === '閉鎖' ||
        x.arrears ||
        l.employer?.arrears ||
        x.customerFunds ||
        x.advanced ||
        x.merchantDue ||
        x.subsidy ||
        a?.afloat ||
        a?.arrived
      )
      rows.push(
        ids.get(r.base) ?? 0,
        +locked,
        r.cost,
        l?.employer?.workers ??
          (p && l ? (x?.workers ?? 0) * shareOf(p, l) : 0),
        l?.sales ?? 0,
        l?.result ?? 0,
      )
    }
  }
  if (!parents.length) return
  const out = api.ledger(200, rows.length, (a) => a.set(rows))
  for (const { f, at } of parents) {
    const i = out[at + 10]
    if (i >= 0)
      splitCompany(w, f, counts, occupied, f.branches[i], {
        capital: out[at + 12],
        cash: out[at + 11],
        remaining: out[at + 1],
        invested: out[at + 3],
      })
  }
}
