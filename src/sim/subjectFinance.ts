import { installWorks } from './construction'
import { clamp, YEAR } from './core'
import type { Base, Faction, World } from './types'
import type { Budget } from './budget'

export const fiscalTransfers = [
  'tributeIncome',
  'grantIncome',
  'investmentIncome',
  'tribute',
  'grants',
  'foreignInvestment',
] as const
export type SubjectFlows = Record<
  (typeof fiscalTransfers)[number] | 'externalWorks',
  number
>
const dt = 30 / YEAR

export function emptyTransfers(): SubjectFlows {
  return {
    tributeIncome: 0,
    grantIncome: 0,
    investmentIncome: 0,
    tribute: 0,
    grants: 0,
    foreignInvestment: 0,
    externalWorks: 0,
  }
}

type Domestic = {
  auction: ReturnType<typeof import('./bonds').openAuction>
  revenue: number
  subsidy: number
  homes: Base[]
  flows: SubjectFlows
}
function usable(f: Faction, domestic: Domestic) {
  const old = f.budget
  if (
    old?.stress ||
    (old?.finance?.missed ?? 0) > 1e-10 * Math.max(1, old?.trend ?? 0) ||
    !domestic.homes.length
  )
    return 0
  // Reserve cash for interest and the principal creditors will not roll.
  // Never spend fresh bids or incoming grants on another transfer.
  const { interest, book, confidence } = domestic.auction
  const maturing = book.maturity * (1 - confidence)
  const available =
    domestic.revenue -
    domestic.subsidy -
    interest +
    ((old?.reserves ?? 0) - maturing) / dt
  const debt = (old?.debt ?? 0) / Math.max(1, old?.trend ?? 0)
  return Math.max(
    0,
    Math.min(available, domestic.revenue * 0.12 * clamp((1.5 - debt) * 2, 1)),
  )
}

export function projectWeight(b: Base) {
  if (b.status === 'evacuating' || b.status === 'abandoned' || b.blockade)
    return 0
  const project = b.construction || b.factoryProjects?.[0]
  return (
    (1 + Math.log1p(Math.max(0, b.population) / 1000) * 0.1) *
    (1 + 8 * b.damage + (project ? 4 : 0))
  )
}

type Request = {
  subject: Domestic
  grant: number
  investment: number
  weight: number
}
// Compute all requests before paying any. Every subject of the same country
// faces the same pro-rata haircut if the collective request is unaffordable.
export function planTransfers(w: World, books: Record<string, Domestic>) {
  const requests: Record<string, Request[]> = {}
  for (const id in books) {
    const f = w.factions[id],
      owner = f.overlordId
    if (!owner || owner === id || !books[owner] || w.factions[owner].overlordId)
      continue
    const subject = books[id],
      lord = books[owner]
    if (!subject.homes.length || !lord.homes.length) continue
    let weight = 0,
      damage = 0
    for (const b of subject.homes) {
      weight += projectWeight(b)
      damage = Math.max(damage, b.damage)
    }
    const old = f.budget
    const gdp = Math.max(0, f.accounts?.gdp ?? 0)
    const parent = w.factions[owner].accounts
    const floor = parent?.residents
      ? 0.2 * (parent.gdp / parent.residents) * (f.accounts?.residents ?? 0)
      : 0
    const size = Math.max(gdp, (old?.trend ?? 0) * 0.5, floor)
    const shortfall = size > 0 ? 1 - subject.revenue / (0.09 * size) : 1
    const leverage = (old?.debt ?? 0) / Math.max(1, size)
    const need = old?.stress
      ? 1
      : clamp(
          Math.max(
            shortfall,
            damage,
            leverage - 0.75,
            -(old?.balance ?? 0) / Math.max(1, 0.08 * size),
          ),
          1,
        )
    const tribute = Math.min(
      usable(f, subject),
      subject.revenue * 0.055 * clamp(1 - 2 * need, 1),
    )
    subject.flows.tribute = tribute
    lord.flows.tributeIncome += tribute
    const grant = 0.012 * size * need
    const investment = weight > 0 ? size * 0.004 * (1 + damage) : 0
    ;(requests[owner] ??= []).push({ subject, grant, investment, weight })
  }
  for (const id in requests) {
    const lord = books[id],
      orders = requests[id]
    const requested = orders.reduce((n, x) => n + x.grant + x.investment, 0)
    if (!(requested > 0)) continue
    const scale = Math.min(1, usable(w.factions[id], lord) / requested)
    for (const { subject, grant, investment, weight } of orders) {
      const recipient = subject.flows
      recipient.grantIncome = grant * scale
      recipient.investmentIncome = recipient.externalWorks = investment * scale
      lord.flows.grants += recipient.grantIncome
      lord.flows.foreignInvestment += recipient.investmentIncome
      if (recipient.externalWorks > 0)
        for (const b of subject.homes) {
          b.externalInvestment =
            dt * recipient.externalWorks * (projectWeight(b) / weight)
          if (b.externalInvestment > 0) installWorks(b)
        }
    }
  }
}

// Consolidation eliminates payments between the two former treasuries.
// The funded infrastructure remains actual spending in the combined state.
export function mergeTransfers(a: Budget, b: Budget) {
  const tribute = Math.min(a.tributeIncome ?? 0, b.tribute ?? 0)
  const grants = Math.min(a.grants ?? 0, b.grantIncome ?? 0)
  const works = Math.min(a.foreignInvestment ?? 0, b.investmentIncome ?? 0)
  for (const k of [...fiscalTransfers, 'externalWorks'] as const)
    a[k] = (a[k] ?? 0) + (b[k] ?? 0)
  a.tributeIncome! -= tribute
  a.tribute! -= tribute
  a.grants! -= grants
  a.grantIncome! -= grants
  a.foreignInvestment! -= works
  a.investmentIncome! -= works
  a.externalWorks! -= works
  a.infrastructure += works
  a.revenue -= tribute + grants + works
  a.spending -= tribute + grants + works
}
