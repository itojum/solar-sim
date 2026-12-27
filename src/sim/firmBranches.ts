import type { Base, Business } from './types'

// These references exist only while an aggregate production desk is open.
// The actual workplace remains the borrower and the custodian of its goods.
export type Branch = { site: Base; shop: Business; weight: number }
export type Branches = Record<string, Branch[]>
const branches = new WeakMap<Base, Branches>()

export function openBranches(market: Base, byName: Branches) {
  branches.set(market, byName)
}
export function regionalBranches(market: Base) {
  return branches.get(market)
}
export function firmBranches(market: Base, name: string) {
  return regionalBranches(market)?.[name]
}
export function borrower(market: Base, name: string) {
  return firmBranches(market, name)?.[0].site ?? market
}

// Update the owners' real cash before local building projects can bid for
// the same money. Equipment is installed by capacity, payment follows cash.
export function payFromBranches(b: Base, name: string, cost: number) {
  const list = firmBranches(b, name)
  if (!list || !cost) return list
  let available = 0
  for (const { shop } of list) available += shop.reserves
  if (available > 0) {
    const left = Math.max(0, 1 - cost / available)
    for (const { shop } of list) shop.reserves *= left
  }
  return list
}
