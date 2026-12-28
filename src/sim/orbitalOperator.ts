import { distributeOrbit } from './orbitalAccess'
import { retainContract } from './contractWork'
import type { OrbitalDepot } from './orbitalDepot'
import type { World } from './types'

// Metered deliveries and occupied leases pay the local operator. A sale of
// equity, release of escrow, or return of capital never passes through here.
export function payOrbitService(
  w: World,
  d: OrbitalDepot,
  amount: number,
  payer: { reserves: number },
) {
  if (
    w.orbitalDepots?.[d.builderId] !== d ||
    !(amount > 0 && Number.isFinite(amount) && payer.reserves >= amount)
  )
    return 0
  const b = w.bases[d.builderId]
  const available = d.project
    ? Math.max(
        0,
        d.project.reserves +
          amount -
          d.project.target -
          (d.habitat?.arrears ?? 0),
      )
    : amount
  const fee =
    b?.plots &&
    b.population &&
    !b.unmanned &&
    b.ownerId === d.ownerId &&
    !d.retired &&
    !d.habitat?.arrears
      ? Math.min(0.05 * amount, available)
      : 0
  if (fee) {
    // Carry the funded order across the daily / monthly boundary.
    const account = (d.operator ??= { reserves: 0 })
    account.reserves += fee
    if (d.colony) d.colony.outlay += fee
    payer.reserves -= fee
  }
  distributeOrbit(w, d, amount - fee, payer)
  return fee
}

export function closeOrbitOrders(w: World) {
  for (const id in w.orbitalDepots) {
    const d = w.orbitalDepots[id],
      account = d.operator
    if (!account?.reserves) continue
    const b = w.bases[d.builderId],
      fee = account.reserves
    if (!b?.households || b.status === 'abandoned' || b.ownerId !== d.ownerId) {
      if (d.colony) d.colony.outlay -= fee
      distributeOrbit(w, d, fee, account)
      continue
    }
    account.reserves = 0
    const retained = retainContract(b, '軌道運営', fee)
    b.dividends = (b.dividends ?? 0) + fee - retained
  }
}
