import { namedLedger } from './namedLedger'
import { beginPlots, type PlotBatch } from './plotWasm'
import { trackEntry } from './entry'
import { contractors } from './contractWork'
import { allocate, cooperative, type Workshop, type Liens } from './plots'
import type { World } from './types'

// Negative item numbers are non-stock rights. Never send these quantities
// to a goods account, cargo manifest or bill of materials.
const activities = ['商社', '造船所', 'オフィス', ...contractors] as const
export function closeActivityPlots(w: World, shared?: PlotBatch, liens?: Liens) {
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
    const plots = (b.plots ??= namedLedger<Workshop>())
    for (let i = 0; i < activities.length; i++) {
      const name = activities[i],
        x = b.businesses[name]
      if (!x || x.state === '閉鎖') continue
      const sales = x.revenue ?? 0
      if (!(sales > 0) && !plots[name]) continue
      const existing = plots[name]
      const p: Workshop = (plots[name] ??= cooperative(-2 - i))
      if (p.last === w.day) continue
      p.last = w.day
      if (!existing) {
        for (const loan of w.factions[b.ownerId].bank?.book ?? []) {
          if (loan.base !== id || loan.name !== name || !(loan.balance > 0)) continue
          if (batch) batch.loan(p, loan.balance)
          else {
            if (liens && !p.pledged) liens.entries.push(p)
            p.pledged += loan.balance
          }
        }
      }
      if (batch) {
        batch.site(3, p, b, x)
        continue
      }
      const book =
        x.capitalBase ||
        x.capacity ||
        Math.max(x.payroll ?? 0, b.office?.last?.imports ?? 0, 0.1 * sales)
      if (!existing || book > 0) p.book = book
      p.streak =
        sales > 0 &&
        x.profit > 0 &&
        x.state === '稼働' &&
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
