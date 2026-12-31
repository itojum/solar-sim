import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { resources } from './core'
import { projectShare } from './equity'
import { facilityName, factoryFor, firstFactory } from './factories'
import { processRecipe } from './products'
import { minimumStock } from './regionalProduction'
import type { Base, Business, RecoveryShare } from './types'

type Claim = {
  site: string
  owner: string
  issuer: Business
  supplier: Business
  old?: RecoveryShare
}

// One cash row per business, including those that both receive and invest.
// A preceding cargo advance can update either side before funding starts.
const width = 18
export function processingFunds(sites: Base[]) {
  const firms: number[] = []
  const positions = new Map<Business, { reserves: number; advanced: number }>()
  const claims: Claim[] = []
  const shares: number[] = []
  const batches: number[] = []
  function firm(x: Business) {
    const previous = positions.get(x)
    if (previous) return (previous.reserves - 4) / width
    const index = firms.length / width
    const reserves = 4 + firms.length
    positions.set(x, { reserves, advanced: reserves + 1 })
    firms.push(
      x.reserves,
      x.advanced ?? 0,
      x.raised ?? 0,
      x.reinvested ?? 0,
      branchFacts.capacity(x) ?? 0,
      jobFields.payroll(x) ?? 0,
      branchFacts.revenue(x) ?? 0,
      x.customerFunds ?? 0,
      x.merchantDue ?? 0,
      x.float ?? 0,
      branchFacts.profit(x),
      x.rate,
      +(jobFields.state(x) === '稼働'),
      +(jobFields.state(x) === '閉鎖'),
      x.arrears ?? 0,
      x.badDebt ?? 0,
      x.subsidy ?? 0,
      x.wageClaim ?? 0,
    )
    return index
  }
  for (const b of sites) {
    const p = b.plant,
      shops = b.businesses
    if (!p?.inquiries || !p.netback || !shops) continue
    for (let i = firstFactory; i <= 25; i++) {
      const x = shops[factoryFor(i)!]
      if (!p.inquiries[i] || !x) continue
      const recipe = processRecipe(b, i)
      batches.push(
        firm(x),
        p.inquiries[i],
        p.netback[i],
        p.productionCost?.[i] ?? 0,
        +!!b.blockade,
        +!!b.unmanned,
        +(b.status === 'evacuating'),
        recipe.length,
      )
      for (const [j, units] of recipe) {
        const name = facilityName(b, j)
        const supplier = name && shops[name]
        const r = resources[j]
        let share = -1
        if (supplier && name && (j === 1 || j >= 5)) {
          const old = x.recoveryShares?.find(
            (s) => s.site === b.id && s.owner === name,
          )
          share = claims.length
          claims.push({ site: b.id, owner: name, issuer: x, supplier, old })
          shares.push(firm(supplier), old?.amount ?? 0, 0)
        }
        batches.push(
          j,
          units,
          j < 5 ? b.stock[r] : p.stock[j],
          j < 5 ? b.reserves[r] : 0,
          p.price[j],
          p.made[j],
          share,
        )
      }
    }
  }
  const start = 4 + firms.length
  const rows = batches.length
    ? [minimumStock, projectShare, positions.size, claims.length].concat(
        firms,
        shares,
        batches,
      )
    : []
  return {
    rows,
    positions,
    post(data: Float64Array) {
      for (let i = 0; i < claims.length; i++) {
        const k = start + 3 * i
        if (!data[k + 2]) continue
        const { site, owner, issuer, supplier, old } = claims[i]
        const source = positions.get(supplier)!.reserves
        const target = positions.get(issuer)!.reserves
        supplier.reserves = data[source]
        supplier.reinvested = data[source + 3]
        const amount = data[k + 1]
        if (old) old.amount = amount
        else (issuer.recoveryShares ??= []).push({ site, owner, amount })
        issuer.reserves = data[target]
        issuer.raised = data[target + 2]
      }
    },
  }
}
