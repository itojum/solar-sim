import type { Base, Business } from './types'
import type { Workplace } from './workplaces'

// The actual workplace remains the borrower and the custodian of its goods.
export type Branch = {
  site: Base
  shop: Business
  weight: number
  workplace?: Workplace
}
export type Branches = Record<string, Branch[]>
export type Listing = Branch & { name: string; closed: boolean }
export type RegionalRow = Workplace & {
  branches: Branch[] | undefined
  local: boolean
  // Recomputed after construction, immediately before the TS factory review.
  scale: number
  split: boolean
}
export type Register = {
  workplaces: Listing[]
  byName: Branches
  books: Record<string, Business>
  order: string[]
  estates: Record<string, Business>
  // Derived when the regional book is assembled. A standalone borrower
  // register does not need an ordered closing schedule.
  index?: {
    sources: {
      site: Base
      rows: readonly Workplace[]
      capacity: number
      share: number
    }[]
    rows: RegionalRow[]
    active: RegionalRow[]
    factories: (RegionalRow | undefined)[]
    // Only an internal monthly opening can release its pooled records.
    monthly?: { settled: boolean }
  }
}
const registers = new WeakMap<Base, Register>()

export function openBranches(market: Base, register: Register) {
  registers.set(market, register)
}
export function branchRegister(market: Base) {
  return registers.get(market)
}
export function regionalBranches(market: Base) {
  const register = registers.get(market)
  return register && market.businesses === register.books
    ? register.byName
    : undefined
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
