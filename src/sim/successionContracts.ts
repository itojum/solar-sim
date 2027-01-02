import type { World } from './types'

// A secession transfers obligations attached to its port only. Private owners,
// corporate shares and completed sales retain their original identifiers.
export function transferCommitments(
  w: World,
  from: string,
  to: string,
  port?: string,
) {
  const accepts = (base: string | undefined) =>
    port === undefined || port === base
  function novate(item: {
    seller: string
    buyer: string
    from: string
    to: string
  }) {
    if (item.seller === from && accepts(item.from)) item.seller = to
    if (item.buyer === from && accepts(item.to)) item.buyer = to
  }
  for (const key in w.agreements) {
    const a = w.agreements[key]
    if (a.state !== '終了') novate(a)
  }
  for (const key in w.lines) novate(w.lines[key])
  for (const id in w.ships) {
    const ship = w.ships[id]
    if (ship.quote?.buyer === from && accepts(ship.targetId))
      ship.quote.buyer = to
  }
  for (const id in w.orbitalDepots) {
    const depot = w.orbitalDepots[id]
    if (
      port !== undefined &&
      (depot.ownerId !== from || !accepts(depot.builderId))
    )
      continue
    if (depot.ownerId === from) depot.ownerId = to
    if (depot.governorId === from) depot.governorId = to
    if (!depot.rights) continue
    for (const kind of port ? ['state/'] : ['state/', 'fund/']) {
      for (const book of [depot.rights.shares, depot.rights.escrow]) {
        const units = book[kind + from]
        if (units === undefined) continue
        book[kind + to] = (book[kind + to] ?? 0) + units
        delete book[kind + from]
      }
    }
  }
  for (const terms of w.postwar ?? []) {
    if (terms.host === from && accepts(terms.baseId)) terms.host = to
    // A colony becoming independent does not assume the parent's war debt.
    if (port !== undefined) continue
    if (terms.payer === from) terms.payer = to
    if (terms.recipient === from) terms.recipient = to
    // Preserve reconstruction and prior receipts, cancel future self-payments.
    if (terms.payer === terms.recipient) terms.limit = terms.paid
  }
}
