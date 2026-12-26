import type { Base, World } from '../src/sim/types'

const shipped = (b: Base, i: number) =>
  ((b.enterpriseStock?.shipped[i] ?? 0) + (b.enterpriseStock?.paid?.[i] ?? 0)) * (b.plant?.price[i] ?? 0)

// Money already earned but not yet in anyone's account counts as well, so a
// payment that takes a month to arrive does not look like a loss.
export function cash(w: World) {
  const o = { 家計: 0, 企業: 0, 国庫: 0, 銀行: 0, 機関投資家: 0, 決済中: 0 }
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto || !f.budget) continue
    o.国庫 += f.budget.reserves
    o.銀行 += f.bank?.cash ?? 0
    o.機関投資家 +=
      (f.budget.finance?.cash ?? 0) + (f.budget.finance?.escrow ?? 0)
  }
  for (const b of Object.values(w.bases)) {
    for (const g of b.households?.groups ?? []) o.家計 += g.savings
    o.企業 += b.liners?.cash ?? 0
    for (const name in b.businesses) o.企業 += b.businesses[name].reserves
    o.銀行 += b.institutions?.pool ?? 0
    // Benefits and public pay reach residents at the start of the next month.
    o.決済中 += (b.transfer ?? 0) + (b.publicPay ?? 0) + (b.pension ?? 0)
    // Merchants paid their suppliers before selling the goods.
    o.決済中 += b.merchants ?? 0
    const p = b.plant
    if (!p) continue
    // The treasury settles delivered orders at the next closing.
    o.決済中 -= (p.warrant?.delivered ?? 0) + (p.warrant?.civil ?? 0)
    // Goods shipped after the closing enter next month's sales of their maker,
    // or of the merchants.
    for (let i = 0; i < 40; i++) o.決済中 += shipped(b, i)
  }
  for (const s of Object.values(w.ships))
    for (const n of s.savings ?? []) o.家計 += n
  return o
}
