import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { operatingSites, workplaces, workplaceRange, workplaceStateAt } from './workplaces'
import type { Base, World } from './types'
import { YEAR } from './core'
import { eligibleBidder, type Bidder, type AuctionCandidates } from './bonds'

export type TaxAssessment = {
  payments: Record<string, number>
  bidders: AuctionCandidates
}

// Operating profit is the taxable surplus. A loss in one facility neither
// generates a refund nor cancels a profitable neighbour's tax liability.
export const consumptionRate = 0.065
export const incomeRate = 0.2
export const corporateRate = 0.2
export function corporateTax(profit: number) {
  return Math.max(0, profit) * corporateRate
}
// A joint closing reads the same profit for the audit and for tax.
// Keep payroll and income in site order. Tax is annualized only after
// summing the individual site payments, including sites without accounts.
export function postWorkplaceAccounts(
  b: Base,
  payments: Record<string, number> | undefined,
  audit?: { payroll: number; commercial: number },
  bidders?: AuctionCandidates,
) {
  if (!b.businesses) return
  const sites = payments ? operatingSites(b) : workplaces(b.businesses)
  let amount = 0
  const eligible: Bidder[] | undefined = bidders && []
  const range = workplaceRange(sites)
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i]
    const { shop: facility, plot: p } = site
    if (audit) facility.valueAdded = 0 - (facility.clientCost ?? 0)
    const state = range ? range.columns.state[range.ids[i]] : workplaceStateAt(sites, i, range)
    if (state === jobFields.closedState) continue
    const profit = branchFacts.profit(facility)
    if (audit) {
      const pay = range ? range.columns.payroll[range.ids[i]] : site.employment
        ? site.employment.columns.payroll[site.employment.id]
        : (facility.payroll ?? 0)
      audit.payroll += pay * (YEAR / 30)
      audit.commercial += profit * (YEAR / 30)
    }
    if (eligible && eligibleBidder(facility, profit, state)) eligible.push(site)
    if (!payments) continue
    let tax = corporateTax(profit)
    if (p && p.lots.length > 1 && (p.item === -1 || p.item >= 0)) {
      let total = 0
      for (const lot of p.lots) {
        if (p.item >= 0 && !lot.employer) {
          total = tax
          break
        }
        total += corporateTax(lot.result)
      }
      tax = total
    }
    facility.tax = tax
    amount += facility.tax
  }
  if (bidders && eligible) bidders.set(b, eligible)
  if (payments) payments[b.ownerId] = (payments[b.ownerId] ?? 0) + amount
}

export function annualizeTaxes(payments: Record<string, number>) {
  for (const id in payments) payments[id] *= YEAR / 30
  return payments
}

export function taxByOwner(w: World) {
  const payments: Record<string, number> = {}
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.status !== 'abandoned') postWorkplaceAccounts(b, payments)
  }
  return annualizeTaxes(payments)
}
