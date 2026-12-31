import type { workplaceRow } from './workplaceColumns'
import type { Workplace } from './workplaces'
import type { FirmDecisions } from './firmDecisions'
import { defineTable } from '../storage/soa'
import type { Base, Business } from './types'

// The actual workplace remains the borrower and the custodian of its goods.
export type Branch = {
  site: Base
  shop: Business
  weight: number
  localId?: number
  // Resolved again at every opening, even if CSR membership is unchanged.
  // The skill index only rebinds rows after all branch postings are complete.
  employment?: ReturnType<typeof workplaceRow>
}
export type Branches = Record<string, Branch[]>
export type Listing = Branch & { name: string; closed: boolean }
// Local IDs index workplaces, including closed estates. CSR ranges only
// include active branches and retain the original site and payment order.
const membership = defineTable({ offset: Uint32Array, member: Uint32Array })
export function membershipIndex(
  order: string[],
  byName: Branches,
  workplaces: Listing[],
) {
  const { columns } = membership.allocate(
    Math.max(order.length + 1, workplaces.length),
  )
  let cursor = 0
  for (let i = 0; i < order.length; i++) {
    const list = byName[order[i]]
    if (list)
      for (const part of list) {
        const id = part.localId
        if (id === undefined || workplaces[id] !== part)
          throw Error('unknown branch')
        columns.member[cursor++] = id
      }
    columns.offset[i + 1] = cursor
  }
  return columns
}
export type Register = {
  decisions?: FirmDecisions
  pooled?: Business[]
  spare?: Business[]
  index: ReturnType<typeof membershipIndex>
  workplaces: Listing[]
  sources?: { site: Base; rows: readonly Workplace[] }[]
  byName: Branches
  books: Record<string, Business>
  order: string[]
  estates: Record<string, Business>
}
const registers = new WeakMap<Base, Register>()

export function openBranches(market: Base, data: Omit<Register, 'index'>) {
  const { order, byName, workplaces } = data
  const register = {
    ...data,
    index: membershipIndex(order, byName, workplaces),
  }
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
