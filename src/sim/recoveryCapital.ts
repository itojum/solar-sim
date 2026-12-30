import { operatingSites, workplaces } from './workplaces'
import { facilityName, factorySites, firstFactory } from './factories'
import { batchQuote } from './products'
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
    const rows = workplaces(site.businesses)
    for (let i = 0; i < rows.length; i++) {
      const { name: key, shop: x } = rows[i]
      // Branches of the same regional firm cannot subscribe to themselves.
      if ((key === name && site.bodyId === b.bodyId) || key === '商社') continue
      const free = spareCapital(x)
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
    // A regional rescue can have hundreds of subscribers. Build the
    // lookup only once the purchase is certain, from the current ledger.
    let register: Register | undefined
    if (offers.length >= 16) {
      register = new Map()
      if (x.recoveryShares)
        for (const share of x.recoveryShares) registerClaim(register, share)
    }
    for (const share of offers) {
      const { site, owner, amount } = share
      const home = w.bases[site]
      if (typeof owner === 'number')
        home.households!.groups[owner].savings -= amount
      else invest(home.businesses![owner], amount)
      issue(x, share, register)
    }
    offers.length = 0
  }
  return { paid, commit }
}

function spareCapital(x: Business) {
  if (
    x.state !== '稼働' ||
    x.profit <= 0 ||
    x.arrears ||
    x.subsidy ||
    x.wageClaim
  )
    return 0
  return (
    x.reserves -
    Math.max(0.45 * (x.capacity ?? 0), x.payroll ?? 0) -
    (x.customerFunds ?? 0) -
    (x.merchantDue ?? 0) -
    Math.max(x.advanced ?? 0, x.float ?? 0)
  )
}
type Register = Map<string, Map<string | number, RecoveryShare>>
function registerClaim(register: Register, share: RecoveryShare) {
  let site = register.get(share.site)
  if (!site) register.set(share.site, (site = new Map()))
  const old = site.get(share.owner)
  if (!old) site.set(share.owner, share)
  return old
}
function issue(x: Business, share: RecoveryShare, register?: Register) {
  const shares = (x.recoveryShares ??= [])
  const old = register
    ? registerClaim(register, share)
    : shares.find((s) => s.site === share.site && s.owner === share.owner)
  if (old) old.amount += share.amount
  else shares.push(share)
}

// A quote is consumed in full before another supplier is approached.
const batch: ReturnType<typeof batchQuote> = { recipe: [], quantity: 0, inputs: 0 }

// Before regional pooling, a profitable local supplier can finance a batch
// at the plant that uses its output. Inquiries justify risk capital only.
export function fundProcessing(b: Base) {
  const p = b.plant
  if (
    !p?.inquiries ||
    !p.netback ||
    b.blockade ||
    b.unmanned ||
    b.status === 'evacuating'
  )
    return
  const sites = factorySites(operatingSites(b))
  for (let i = firstFactory; i <= 25; i++) {
    const order = p.inquiries[i]
    if (!(order > 0)) continue
    const site = sites[i]
    const x = site?.shop
    if (
      !x ||
      !x.rate ||
      x.state === '閉鎖' ||
      x.arrears ||
      x.badDebt ||
      x.subsidy
    )
      continue
    const cost = p.productionCost?.[i]
    const bid = p.netback[i]
    if (!cost || !(bid > cost)) continue
    const { recipe, quantity, inputs } = batchQuote(b, i, order, site, batch)
    if (!(quantity > 0 && bid > inputs)) continue
    let need = Math.min(
      (x.capacity ?? 0) - (x.raised ?? 0),
      quantity * inputs - Math.max(0, x.reserves) - (x.revenue ?? 0),
    )
    if (!(need > 0)) continue
    for (let k = 0; k < recipe.length; k++) {
      const j = recipe[k][0]
      if (j !== 1 && j < 5) continue
      const name = facilityName(b, j)
      const supplier = sites[j]?.name === name ? sites[j]?.shop : name && b.businesses?.[name]
      if (!supplier || !name || !(p.made[j] > 0)) continue
      const paid = Math.min(need, projectShare * spareCapital(supplier))
      if (!(paid > 0)) continue
      invest(supplier, paid)
      issue(x, { site: b.id, owner: name, amount: paid })
      x.reserves += paid
      x.raised = (x.raised ?? 0) + paid
      need -= paid
      if (!(need > 0)) break
    }
  }
}
