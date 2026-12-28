import { trackEntry } from './entry'
import { contractors } from './contractWork'
import { allocate, type Workshop } from './plots'
import type { World } from './types'

// Negative item numbers are non-stock rights. Never send these quantities
// to a goods account, cargo manifest or bill of materials.
const activities = ['商社', '造船所', 'オフィス', ...contractors] as const
export function closeActivityPlots(w: World) {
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
      if (!x || x.state === '閉鎖') continue
      const sales = x.revenue ?? 0
      if (!(sales > 0) && !plots[name]) continue
      const book =
        x.capitalBase ||
        x.capacity ||
        Math.max(x.payroll ?? 0, b.office?.last?.imports ?? 0, 0.1 * sales)
      let p: Workshop = plots[name]
      if (!p) {
        let pledged = 0
        for (const loan of w.factions[b.ownerId].bank?.book ?? [])
          if (loan.base === id && loan.name === name && loan.balance > 0)
            pledged += loan.balance
        p = plots[name] = {
          item: -2 - i,
          lots: [{ owner: '', units: 10, made: 0, sales: 0, result: 0 }],
          active: 1,
          streak: 0,
          pledged,
          book,
        }
      }
      if (p.last === w.day) continue
      p.last = w.day
      if (book > 0) p.book = book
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
}
