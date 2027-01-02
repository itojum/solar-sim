import { retainCompany } from './companyGroups'
import * as branchFacts from './branchFacts'
import { postCash, cooperativeOwner } from './branchCash'
import { allowed, note, type Company } from './companies'
import { companyBudget, branchLimit } from './companyCapital'
import type { World } from './types'

// Transfer changes cash and branch ownership, but never these three kinds
// of obligations. Include minority shares even when the issuer is closed.
function obligations(w: World) {
  const ids = new Set<string>()
  for (const key in w.priority) ids.add(w.priority[key].company)
  for (const id in w.orbitalDepots) {
    const shares = w.orbitalDepots[id].rights?.shares
    if (!shares) continue
    for (const key in shares)
      if (key.startsWith('company/') && shares[key])
        ids.add(key.slice(8))
  }
  for (const id in w.companies) {
    const stake = w.companies[id].stake
    if (stake) ids.add(stake.holder)
  }
  return ids
}

export function reviewSuccession(w: World, live: Company[]) {
  let buyers: Map<string, Company[]> | undefined
  let blocked: Set<string> | undefined
  // A buyer can itself become distressed after acquiring a loss-making
  // branch. Check targets in their original order, never from a snapshot.
  for (const target of live) {
    if (target.closed || !target.branches.some((r) => r.losses >= 6)) continue
    if (!buyers) {
      buyers = new Map()
      for (const f of live) {
        // A purchase can only reduce a buyer's available budget.
        if (!(companyBudget(f) > 0)) continue
        const group = buyers.get(f.country)
        if (group) group.push(f)
        else buyers.set(f.country, [f])
      }
    }
    const group = buyers.get(target.country)
    if (group) sell(w, target, group, (blocked ??= obligations(w)))
  }
}

export function succeed(w: World, target: Company, buyer: Company) {
  if (target === buyer || buyer.closed || buyer.country !== target.country) return false
  return sell(w, target, [buyer], obligations(w))
}

// All potential buyers have the same nationality. Check access and value
// each branch just once, then pick the first eligible buyer in live order.
function sell(w: World, target: Company, buyers: Company[], blocked: Set<string>) {
  if (
    target.closed ||
    target.debt ||
    target.overdue ||
    target.defaulted ||
    target.stake ||
    !target.branches.length ||
    blocked.has(target.id)
  ) return false
  const home = w.bases[target.home],
    origin = home?.businesses?.[target.specialty]
  if (!origin || origin.state === '閉鎖' || !allowed(w, target, home))
    return false
  const owners = new Set<string>()
  let price = 0,
    earnings = 0
  for (const r of target.branches) {
    const b = w.bases[r.base],
      p = b?.plots?.[r.name],
      x = b?.businesses?.[r.name],
      lot = p?.lots.find((l) => l.owner === target.id)
    if (
      r.finance ||
      !lot ||
      lot.operating ||
      !p ||
      !x ||
      p.last !== w.day ||
      p.pledged ||
      !allowed(w, target, b) ||
      x.state === '閉鎖' ||
      x.arrears ||
      x.customerFunds ||
      x.advanced ||
      x.merchantDue
    )
      return false
    for (const l of p.lots) owners.add(l.owner)
    const account = p.accounts?.[target.id]
    if (account && (account.afloat || account.arrived)) return false
    price +=
      (r.working ?? 0) +
      (lot.equipment?.value ?? 0) +
      Math.max(0, r.cost * 0.5 + (r.due ?? 0)) +
      (account?.value ?? 0)
    earnings +=
      ((branchFacts.earningsTrend(x) ?? branchFacts.profit(x)) * lot.units) / 10
  }
  if (!(price > 0 && earnings * 120 > price)) return false
  for (const buyer of buyers) {
    if (
      buyer === target ||
      buyer.closed ||
      owners.has(buyer.id) ||
      target.branches.length + buyer.branches.length > branchLimit(buyer) ||
      !(price <= companyBudget(buyer))
    ) continue
    return transferCompany(w, target, buyer, price)
  }
  return false
}
export function transferCompany(
  w: World,
  target: Company,
  buyer: Company,
  price: number,
  plan?: {
    cash: number
    invested: number
    purchases: number
    paid: number
    distributed: number
  },
) {
  if (retainCompany(w, target, buyer, price)) return true
  const home = w.bases[target.home],
    origin = home.businesses![target.specialty]
  for (const r of target.branches) {
    const p = w.bases[r.base].plots![r.name]
    p.lots.find((l) => l.owner === target.id)!.owner = buyer.id
    if (p.accounts?.[target.id]) {
      p.accounts[buyer.id] = p.accounts[target.id]
      delete p.accounts[target.id]
    }
    buyer.branches.push(r)
  }
  buyer.cash = plan?.cash ?? buyer.cash - price
  buyer.invested = plan?.invested ?? buyer.invested + price
  buyer.purchases = plan?.purchases ?? buyer.purchases + 1
  postCash(
    origin,
    plan?.paid ?? price + target.cash,
    cooperativeOwner(home.plots?.[target.specialty]),
  )
  target.distributed =
    plan?.distributed ?? (target.distributed ?? 0) + price + target.cash
  target.cash = 0
  target.branches = []
  target.closed = w.day
  target.successor = buyer.id
  note(w, buyer, home, (target.identity?.name ?? target.id) + 'の事業を取得')
  note(
    w,
    target,
    home,
    (buyer.identity?.name ?? buyer.id) + 'に全事業を譲渡し合併',
  )
  return true
}
