import { loanBalance } from './loanLedger'
import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { beginPlots, type PlotBatch } from './plotWasm'
import { trackEntry } from './entry'
import { contractors } from './contractWork'
import { allocate, cooperative, type Workshop } from './plots'
import type { World } from './types'

// Negative item numbers are non-stock rights. Never send these quantities
// to a goods account, cargo manifest or bill of materials.
const activities = ['商社', '造船所', 'オフィス', ...contractors] as const
export function closeActivityPlots(w: World, shared?: PlotBatch) {
  const batch = shared ?? beginPlots(w)
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      !b.businesses ||
      !b.plant ||
      b.unmanned ||
      b.status === 'abandoned' ||
      !b.population
    )
      continue
    const plots = (b.plots ??= {})
    for (let i = 0; i < activities.length; i++) {
      const name = activities[i],
        x = b.businesses[name]
      if (!x || jobFields.state(x) === '閉鎖') continue
      const sales = branchFacts.revenue(x) ?? 0
      if (!(sales > 0) && !plots[name]) continue
      const existing = plots[name]
      const p: Workshop = (plots[name] ??= cooperative(-2 - i))
      if (p.last === w.day) continue
      p.last = w.day
      if (!existing) {
        for (const loan of w.factions[b.ownerId].bank?.book ?? []) {
          if (loan.base !== id || loan.name !== name || !(loanBalance(loan) > 0)) continue
          if (batch) batch.loan(p, loanBalance(loan))
          else p.pledged += loanBalance(loan)
        }
      }
      if (batch) {
        batch.site(3, p, b, x)
        continue
      }
      const book =
        x.capitalBase ||
        branchFacts.capacity(x) ||
        Math.max(jobFields.payroll(x) ?? 0, b.office?.last?.imports ?? 0, 0.1 * sales)
      if (!existing || book > 0) p.book = book
      p.streak =
        sales > 0 &&
        branchFacts.profit(x) > 0 &&
        jobFields.state(x) === '稼働' &&
        !x.arrears &&
        !x.subsidy
          ? p.streak + 1
          : 0
      allocate(p, b, x)
      if (p.streak || p.track) trackEntry(p, w.day)
    }
  }
  if (!shared) batch?.flush()
}
