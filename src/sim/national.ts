import { marketAccess } from './tradeAccess'
import { canExport } from './stability'
import { empty, resources } from './core'
import type { Goods, Base, World } from './types'

// Ownership is read at transaction time, so independence transfers inventory
// immediately. Ships and blockaded depots are excluded from project spending.
export function nationalLedger(w: World, id: string) {
  const bases = Object.values(w.bases).filter((b) => b.ownerId === id)
  const available = empty(),
    cargo = empty()
  for (const b of bases)
    if (!b.blockade && (b.kind !== 'colony' || canExport(w, b)))
      for (const r of resources) available[r] += b.stock[r]
  for (const s of Object.values(w.ships))
    if (s.ownerId === id) for (const r of resources) cargo[r] += s.cargo[r]
  return { bases, available, cargo }
}

export function spendNational(
  w: World,
  id: string,
  cost: Partial<Goods>,
  origin: Base,
): boolean {
  if (origin.ownerId !== id || origin.blockade || w.bases[origin.id] !== origin)
    return false
  // Ordinary projects can only draw on stores co-located at departure.
  // Emergency evacuations retain centrally funded rescue as an abstraction.
  const rescue = origin.status === 'evacuating'
  const depots: Base[] = []
  const available = empty()
  for (const key in w.bases) {
    const b = w.bases[key]
    if (
      b.ownerId !== id ||
      b.blockade ||
      (!rescue &&
        (b.bodyId !== origin.bodyId ||
          (b !== origin && (b.ring || origin.ring))))
    )
      continue
    if (b.kind === 'colony' && !canExport(w, b) && !(rescue && b === origin))
      continue
    if (b === origin) depots.unshift(b)
    else depots.push(b)
    for (const r of resources) available[r] += b.stock[r]
  }
  for (const r of resources) {
    const n = cost[r] ?? 0
    if (!Number.isFinite(n) || n < 0 || available[r] < n) return false
  }
  for (const r of resources) {
    let left = cost[r] ?? 0
    for (const b of depots) {
      if (!left) break
      const debit = Math.min(left, b.stock[r])
      b.stock[r] -= debit
      left -= debit
    }
  }
  return true
}

// Check permission at dispatch and arrival. A destination can change hands in transit.
export function canTrade(w: World, a: string, b: string) {
  return marketAccess(w, a, b) !== '全面禁輸'
}
