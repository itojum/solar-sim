import { companyCredit, drawCompany } from './credit'
import { companyBudget } from './companyCapital'
import { START_DAY } from './core'
import { allowed, buyPlots, note, type Company } from './companies'
import { products } from './products'
import { factoryItems } from './factories'
import { takeMaterial } from './building'
import { install } from './capital'
import { extension } from './basicCatalog'
import { investmentPlan } from './investmentCash'
import { installed } from './industry'
import { material } from './materialId'
import type { World } from './types'

export type MonthlySample = [number, number, number, number]
export type Stake = { holder: string; paid: number; dividends: number }
function sample(w: World, f: Company): MonthlySample {
  let profit = 0,
    sales = 0,
    paid = 0,
    delivery = 0,
    n = 0
  for (const r of f.branches) {
    if (r.name !== f.specialty) continue
    n++
    const b = w.bases[r.base],
      p = b?.plots?.[r.name],
      x = b?.businesses?.[r.name]
    const l = p?.lots.find((v) => v.owner === f.id)
    if (!l || !x || l.stopped || !b.plant || !allowed(w, f, b)) continue
    sales += l.sales
    profit += l.result
    paid += x.arrears ? 0 : 1
    const plan = b.plant.plan?.[p!.item] ?? 0
    delivery += plan > 0 ? Math.min(1, b.plant.made[p!.item] / plan) : 0
  }
  // Sales and profit come from local goods accounts, never capital transfers.
  return [
    sales > 0 ? Math.max(-1, Math.min(1, profit / sales)) : 0,
    paid / Math.max(n, 1),
    delivery / Math.max(n, 1),
    Math.max(0, Math.min(1, (f.cash - (f.debt ?? 0)) / f.capital)),
  ]
}
export function rateCompanies(firms: Company[]) {
  const peers = new Map<string, Company[]>()
  for (const f of firms) {
    f.score = undefined
    f.reason = undefined
    if (f.samples?.length !== 12) continue
    const group = peers.get(f.specialty) ?? []
    group.push(f)
    peers.set(f.specialty, group)
  }
  for (const group of peers.values()) {
    if (group.length < 3) continue
    const rows = group.map((f) =>
      [0, 1, 2, 3].map((i) => f.samples!.reduce((n, v) => n + v[i], 0) / 12),
    )
    const means = rows[0].map(
      (_, i) => rows.reduce((n, v) => n + v[i], 0) / rows.length,
    )
    group.forEach((f, k) => {
      const delta = rows[k].map((v, i) => v - means[i])
      const key = delta.reduce(
        (best, x, i) => (Math.abs(x) > Math.abs(delta[best]) ? i : best),
        0,
      )
      f.reason =
        ['利益率', '賃金支払', '計画達成率', '資金余力'][key] +
        (delta[key] === 0
          ? 'は同業並み'
          : delta[key] > 0
            ? 'が同業以上'
            : 'が同業未満')
      f.score = Math.max(
        0,
        Math.min(100, Math.round(50 + delta.reduce((n, v) => n + v, 0) * 25)),
      )
    })
  }
}
export function subscribeCompany(
  w: World,
  f: Company,
  target: Company,
  price: number,
) {
  const home = w.bases[target.home]
  if (
    !home ||
    target.closed ||
    f.closed ||
    f === target ||
    !allowed(w, f, home) ||
    !(price > 0 && price <= companyBudget(f)) ||
    target.stake ||
    f.stake?.holder === target.id
  )
    return false
  target.stake = { holder: f.id, paid: price, dividends: 0 }
  target.cash += price
  f.cash -= price
  f.invested += price
  f.minorities = (f.minorities ?? 0) + 1
  note(w, f, home, target.specialty + '社に少数出資')
  return true
}
function reinvest(w: World, f: Company, live: Company[]) {
  const budget = companyBudget(f)
  const limit = budget + companyCredit(w, f)
  if (!(limit > 0)) return
  let best = 0,
    execute: (() => void) | undefined
  const name = f.specialty,
    item = factoryItems(name)[0]
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plots?.[name],
      x = b.businesses?.[name]
    if (
      !p ||
      !x ||
      p.last !== w.day ||
      p.streak < 6 ||
      p.pledged ||
      !b.plant ||
      !allowed(w, f, b)
    )
      continue
    const lot = p.lots.find((l) => l.owner === f.id)
    if (lot) {
      const cost = investmentPlan(b, x, item)
      const units = installed(b) * 0.019
      const yieldRate = (x.profit * 0.05 * lot.units) / 10 / cost
      if (
        cost > 0 &&
        cost <= limit &&
        yieldRate > best &&
        b.plant.stock[material] >= units
      ) {
        best = yieldRate
        execute = () => {
          if (cost > budget && !drawCompany(w, f, cost - budget)) return
          if (!takeMaterial(b, units)) return
          f.cash -= cost
          f.invested += cost
          install(b, x, cost, extension)
          f.extensions = (f.extensions ?? 0) + 1
          note(w, f, b, name + 'の設備を増設')
        }
      }
    } else if (
      f.branches.length < 5 &&
      (p.lots.find((l) => !l.owner)?.units ?? 0) > 1
    ) {
      const cost = p.book * 0.1
      const yieldRate =
        ((0.05 * x.profit) / cost) * (b.ownerId === f.country ? 1 : 0.8)
      if (
        cost > 0 &&
        cost <= limit &&
        yieldRate > best &&
        yieldRate * 120 > 1
      ) {
        best = yieldRate
        execute = () => {
          if (cost > budget && !drawCompany(w, f, cost - budget)) return
          buyPlots(w, f, b, name, 1)
        }
      }
    }
  }
  for (const target of live) {
    if (
      target === f ||
      target.stake ||
      f.stake?.holder === target.id ||
      target.branches.some((r) => r.losses)
    )
      continue
    const other = factoryItems(target.specialty)[0]
    if (!products[item].recipe.some(([i]) => i === other)) continue
    const price = target.capital * 0.1
    const gain = ((target.lastIncome ?? 0) * 0.1) / price
    if (
      price <= budget &&
      gain > best &&
      gain * 120 > 1 &&
      allowed(w, f, w.bases[target.home])
    ) {
      best = gain
      execute = () => {
        subscribeCompany(w, f, target, price)
      }
    }
  }
  execute?.()
}
export function growCompanies(w: World, live: Company[]) {
  for (const f of live) {
    const rows = (f.samples ??= [])
    rows.push(sample(w, f))
    if (rows.length > 12) rows.shift()
    const s = f.stake
    if (!s) continue
    const owner = w.companies?.[s.holder]
    if (!owner || owner.closed) {
      delete f.stake
      continue
    }
    if (!allowed(w, owner, w.bases[f.home])) continue
    const dividend = Math.max(
      0,
      Math.min(
        f.cash - (f.debt ?? 0) - f.capital * 0.25,
        (f.lastIncome ?? 0) * 0.1,
      ),
    )
    f.cash -= dividend
    owner.cash += dividend
    owner.received += dividend
    s.dividends += dividend
  }
  rateCompanies(live)
  if ((w.day - START_DAY) % 360 === 0)
    for (const f of live)
      if (f.score != null && f.score >= 50) reinvest(w, f, live)
}
