import { postCash, cooperativeOwner } from './branchCash'
import { allowed, note, type Company } from './companies'
import { companyBudget, branchLimit } from './companyCapital'
import type { World } from './types'

// A cash sale of the whole remaining business. Reject non-transferable
// obligations before changing either balance sheet or any operator IDs.
export function succeed(w: World, target: Company, buyer: Company) {
  if (
    target === buyer ||
    target.closed ||
    buyer.closed ||
    target.debt ||
    target.overdue ||
    target.defaulted ||
    target.stake ||
    !target.branches.length ||
    target.country !== buyer.country ||
    target.branches.length + buyer.branches.length > branchLimit(buyer)
  )
    return false
  const home = w.bases[target.home],
    origin = home?.businesses?.[target.specialty]
  if (!origin || origin.state === '閉鎖' || !allowed(w, buyer, home))
    return false
  if (
    Object.values(w.priority ?? {}).some((c) => c.company === target.id) ||
    Object.values(w.orbitalDepots ?? {}).some(
      (d) => d.rights?.shares[('company/' + target.id) as `company/${string}`],
    ) ||
    Object.values(w.companies ?? {}).some((f) => f.stake?.holder === target.id)
  )
    return false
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
      !allowed(w, buyer, b) ||
      x.state === '閉鎖' ||
      x.arrears ||
      x.customerFunds ||
      x.advanced ||
      x.merchantDue ||
      p.lots.some((l) => l.owner === buyer.id)
    )
      return false
    const account = p.accounts?.[target.id]
    if (account && (account.afloat || account.arrived)) return false
    price +=
      (r.working ?? 0) +
      (lot.equipment?.value ?? 0) +
      Math.max(0, r.cost * 0.5 + (r.due ?? 0)) +
      (account?.value ?? 0)
    earnings += ((x.earningsTrend ?? x.profit) * lot.units) / 10
  }
  if (!(price > 0 && price <= companyBudget(buyer) && earnings * 120 > price))
    return false
  return transferCompany(w, target, buyer, price)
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
