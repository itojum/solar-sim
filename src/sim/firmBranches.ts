import type { FirmDecisions } from './firmDecisions'
import type { Base, Business } from './types'

// The actual workplace remains the borrower and the custodian of its goods.
export type Branch = {
  site: Base
  shop: Business
  weight: number
}
export type Branches = Record<string, Branch[]>
export type Listing = Branch & { name: string; closed: boolean }
// workplaces includes closed estates in site order. Each byName list references
// the active entries in that same order for pooling, borrowing and settlement.
export type Register = {
  decisions?: FirmDecisions
  pooled?: Business[]
  spare?: Business[]
  workplaces: Listing[]
  byName: Branches
  books: Record<string, Business>
  order: string[]
  // Indexed by the original closing order, including wholly closed estates.
  firms: {
    branches: Branch[] | undefined
    weights: Branch[] | undefined
    local: boolean
    plant: boolean
  }[]
  estates: Record<string, Business>
}
const registers = new WeakMap<Base, Register>()

export function openBranches(market: Base, register: Register) {
  registers.set(market, register)
  return register
}
export function branchRegister(market: Base) {
  return registers.get(market)
}
export function firmDecisions(market: Base) {
  const register = registers.get(market)
  return register && market.businesses === register.books ? register.decisions : undefined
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
