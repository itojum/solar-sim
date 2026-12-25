import type { Base, Business, Faction } from './types'

// Pension funds and insurers hold cash for the national debt. Beyond a year
// of bond auctions they look for returns, and buy shares in local industry.
export function idleFunds(f: Faction) {
  const p = f.budget?.finance
  return p ? Math.max(0, p.cash - 0.15 * f.budget!.trend) : 0
}
// A single holding takes only a small part of the portfolio each month.
export function subscribe(f: Faction, wanted: number) {
  const amount = Math.min(wanted, 0.02 * idleFunds(f))
  if (!(amount > 0)) return 0
  f.budget!.finance!.cash -= amount
  return amount
}
// Owners' own capital is measured by the working capital the firm targets.
export function outsideShare(x: Business) {
  const held = x.outside ?? 0
  return held > 0 ? held / (held + 0.65 * (x.capacity ?? 0)) : 0
}
// Dividends return to the funds of the country where the firm operates.
export function payFunds(b: Base, f: Faction) {
  if (!b.fundDividends) return
  const p = f.budget?.finance
  if (p) p.cash += b.fundDividends
  else b.dividends = (b.dividends ?? 0) + b.fundDividends
  delete b.fundDividends
}
