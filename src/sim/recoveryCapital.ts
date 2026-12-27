import { baseIndex } from './baseIndex'
import { projectShare } from './equity'
import { invest } from './investment'
import type { Base, Business, RecoveryShare, World } from './types'

// Quote against the actual site ledgers. The caller credits the issuer once,
// together with any other financing, only if the whole rescue can go ahead.
export function localCapital(w: World, b: Base, name: string, wanted: number) {
  const offers: RecoveryShare[] = []
  let paid = 0
  function solicit(site: Base) {
    if (
      site.ownerId !== b.ownerId ||
      site.blockade ||
      site.status === 'abandoned' ||
      site.status === 'evacuating'
    )
      return
    for (const key in site.businesses) {
      // Branches of the same regional firm cannot subscribe to themselves.
      if ((key === name && site.bodyId === b.bodyId) || key === '商社') continue
      const x = site.businesses[key]
      if (
        x.state !== '稼働' ||
        x.profit <= 0 ||
        x.arrears ||
        x.subsidy ||
        x.wageClaim
      )
        continue
      const free =
        x.reserves -
        Math.max(0.45 * (x.capacity ?? 0), x.payroll ?? 0) -
        (x.customerFunds ?? 0) -
        (x.merchantDue ?? 0) -
        Math.max(x.advanced ?? 0, x.float ?? 0)
      if (free > 0)
        offers.push({
          site: site.id,
          owner: key,
          amount: site === b ? free : free * 0.2,
        })
    }
    const groups = site.households?.groups
    if (!groups || site.unmanned) return
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]
      const free = g.savings - Math.max(g.reserveTarget ?? 0, 2 * g.spent)
      if (g.population > 0 && free > 0)
        offers.push({ site: site.id, owner: i, amount: free * projectShare })
    }
  }
  // Subscribe pro rata within each round, with priority for local investors.
  function allocate(start: number) {
    let sum = 0
    for (let i = start; i < offers.length; i++) sum += offers[i].amount
    if (sum <= 0) return
    const fraction = Math.min(1, (wanted - paid) / sum)
    for (let i = start; i < offers.length; i++) offers[i].amount *= fraction
    paid = Math.min(wanted, paid + sum)
  }
  if (wanted > 0) {
    solicit(b)
    allocate(0)
    if (paid < wanted) {
      const start = offers.length
      for (const site of baseIndex(w).byOwner.get(b.ownerId) ?? [])
        if (site !== b) solicit(site)
      allocate(start)
    }
  }
  function commit(x: Business) {
    for (const share of offers) {
      const { site, owner, amount } = share
      const home = w.bases[site]
      if (typeof owner === 'number')
        home.households!.groups[owner].savings -= amount
      else invest(home.businesses![owner], amount)
      const shares = (x.recoveryShares ??= [])
      const old = shares.find((s) => s.site === site && s.owner === owner)
      if (old) old.amount += amount
      else shares.push(share)
    }
    offers.length = 0
  }
  return { paid, commit }
}
