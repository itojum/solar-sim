import { recoveryLoan } from './credit'
import { idleFunds, projectShare, welcome } from './equity'
import { localCapital } from './recoveryCapital'
import type { Base, Business, Faction, World } from './types'

// No subscription is binding until the whole round clears. The bank, private
// subscribers and national funds have separate ledgers. Draw the loan first
// so its final underwriting check still sees the balance sheet it quoted.
export function financeRecovery(
  w: World,
  b: Base,
  name: string,
  x: Business,
  amount: number,
  expected: number,
) {
  const host = w.factions[b.ownerId]
  if (
    !host ||
    host.mergedInto ||
    b.blockade ||
    b.damage >= 0.65 ||
    !(amount > 0 && expected * 36 >= amount)
  )
    return
  const capital = localCapital(w, b, name, amount)
  const loan = recoveryLoan(w, b, name, amount - capital.paid, expected)
  let left = amount - capital.paid - loan.paid
  const funds: { home: Faction; paid: number }[] = []
  function offer(home: Faction) {
    const paid = Math.min(left, projectShare * idleFunds(home))
    if (!(paid > 0)) return
    funds.push({ home, paid })
    left -= paid
  }
  if (left > 0) offer(host)
  const domestic = funds[0]?.paid ?? 0
  if (left > 0) {
    for (const id in host.bilateral) {
      const home = w.factions[id]
      if (
        !home ||
        home === host ||
        home.mergedInto ||
        !(host.bilateral[id] > 0) ||
        !welcome(w, home, host)
      )
        continue
      offer(home)
      if (!left) break
    }
  }
  if (left > 0) return
  loan.commit()
  capital.commit(x)
  let foreign = 0
  for (const { home, paid } of funds) {
    home.budget!.finance!.cash -= paid
    const shares = (x.outside ??= {})
    shares[home.id] = (shares[home.id] ?? 0) + paid
    if (home !== host) foreign += paid
  }
  return { privateCapital: capital.paid, loan: loan.paid, domestic, foreign }
}
