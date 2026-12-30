import type { liveWorld } from '../wasm/live'
import type { Company } from './companies'
import { siteAccess } from './companyAccessWasm'
import type { World } from './types'

// See Firm, Group and Branch in performance.zig. The ledger retains the last
// eleven full samples. The final slot returns this month's observation.
const width = 69
export function closePerformance(
  live: ReturnType<typeof liveWorld>,
  w: World,
  firms: Company[],
  reason: (key: number, largest: number) => string,
) {
  if (!firms.length) return
  const sectors = new Map<string, number>()
  const accounts = firms.slice()
  const positions = new Map(accounts.map((f, i) => [f, i]))
  let branches = 0
  for (const f of firms) {
    branches += f.branches.length
    if (!sectors.has(f.specialty)) sectors.set(f.specialty, sectors.size)
    const owner = f.stake && w.companies?.[f.stake.holder]
    if (owner && !positions.has(owner))
      positions.set(owner, accounts.push(owner) - 1)
  }
  const start = 2 + accounts.length * (width + 5)
  const data = live.ledger(56, start + branches * 17, (row) => {
    row[0] = accounts.length
    row[1] = firms.length
    let cursor = start
    for (const [i, f] of accounts.entries()) {
      const k = 2 + i * width
      row[k] = f.cash
      row[k + 58] = f.received
      row[k + 61] = +!!f.closed
      if (i >= firms.length) continue
      const owner = f.stake && w.companies?.[f.stake.holder]
      row[k + 1] = f.debt ?? 0
      row[k + 2] = f.capital
      row[k + 3] = f.lastIncome ?? 0
      row[k + 4] = owner ? positions.get(owner)! : -1
      row[k + 5] = f.branches.length
      row[k + 54] = f.stake?.dividends ?? 0
      row[k + 59] = f.samples?.length ?? 0
      row[k + 60] = sectors.get(f.specialty)!
      if (owner) row.set(siteAccess(w, owner.country, w.bases[f.home]), k + 62)
      const history = f.samples
      if (history && history.length >= 11) {
        // Restore reordered slots and same-day corrections after a reload.
        for (let j = 0; j < 11; j++) {
          const prior = history[history.length - 11 + j],
            offset = k + 6 + 4 * j
          for (let field = 0; field < 4; field++) {
            if (row[offset + field] !== prior[field]) {
              row.set(prior, offset)
              break
            }
          }
        }
      }
      for (const r of f.branches) {
        const b = w.bases[r.base],
          p = b?.plots?.[r.name],
          x = b?.businesses?.[r.name]
        const lot = p?.lots.find((l) => l.owner === f.id)
        const item = p?.item ?? 0,
          service =
            item < 0
              ? b?.serviceMarket?.[r.name as keyof typeof b.serviceMarket]
              : undefined
        row[cursor++] = lot?.result ?? 0
        row[cursor++] = lot?.sales ?? 0
        row[cursor++] = +!!(lot?.employer?.arrears ?? x?.arrears)
        row[cursor++] =
          item < 0 ? (service?.served ?? 0) : (b?.plant?.made[item] ?? 0)
        row[cursor++] =
          item < 0 ? (service?.orders ?? 0) : (b?.plant?.plan?.[item] ?? 0)
        row[cursor++] = item
        row[cursor++] = +(r.name === f.specialty)
        row[cursor++] = +!!(lot && x)
        row[cursor++] = +!!lot?.stopped
        row[cursor++] = +!!b?.plant
        row.set(siteAccess(w, f.country, b), cursor)
        cursor += 7
      }
    }
  })
  for (const [i, f] of accounts.entries()) {
    const k = 2 + i * width
    f.cash = data[k]
    f.received = data[k + 58]
    if (i >= firms.length) continue
    const rows = (f.samples ??= [])
    rows.push([data[k + 50], data[k + 51], data[k + 52], data[k + 53]])
    if (rows.length > 12) rows.shift()
    if (f.stake) {
      if (data[k + 4] < 0) delete f.stake
      else f.stake.dividends = data[k + 54]
    }
    const score = data[k + 57]
    f.score = score < 0 ? undefined : score
    f.reason = score < 0 ? undefined : reason(data[k + 55], data[k + 56])
  }
}
