import type { liveWorld } from '../wasm/live'
import { allowed, type Company } from './companies'
import type { World } from './types'

// Same order as Firm in monthly.zig. Owner indexes point into the live list,
// so dividends received earlier in this pass affect subsequent cash ratios.
const width = 58
export function closePerformance(
  live: ReturnType<typeof liveWorld>,
  w: World,
  firms: Company[],
  reason: (key: number, largest: number) => string,
) {
  if (!firms.length) return
  const peers = new Map<string, number[]>()
  const positions = new Map<Company, number>()
  let words = 1 + firms.length * width
  for (const [i, f] of firms.entries()) {
    positions.set(f, i)
    for (const r of f.branches) if (r.name === f.specialty) words += 6
    if ((f.samples?.length ?? 0) < 11) continue
    let group = peers.get(f.specialty)
    if (!group) peers.set(f.specialty, (group = []))
    group.push(i)
  }
  for (const group of peers.values())
    if (group.length >= 3) words += group.length + 1
  const data = live.ledger(56, words, (row) => {
    row[0] = firms.length
    let cursor = 1 + width * firms.length
    for (const [i, f] of firms.entries()) {
      const k = 1 + i * width
      row[k] = f.cash
      row[k + 1] = f.debt ?? 0
      row[k + 2] = f.capital
      row[k + 3] = f.lastIncome ?? 0
      row[k + 4] = -1
      if (f.stake) {
        const owner = w.companies?.[f.stake.holder]
        if (owner && !owner.closed && allowed(w, owner, w.bases[f.home])) {
          const position = positions.get(owner)
          if (position === undefined)
            throw Error('配当先の企業が台帳にありません')
          row[k + 4] = position
        }
      }
      const history = f.samples
      if (history && history.length >= 11) {
        // Slot order can change on liquidation, restore or production memory
        // growth. Verify the retained values, including same-day corrections.
        for (let j = 0; j < 11; j++) {
          const prior = history[history.length - 11 + j],
            start = k + 6 + 4 * j
          for (let field = 0; field < 4; field++) {
            if (row[start + field] !== prior[field]) {
              row.set(prior, start)
              break
            }
          }
        }
      }
      const start = cursor
      for (const r of f.branches) {
        if (r.name !== f.specialty) continue
        const b = w.bases[r.base],
          p = b?.plots?.[r.name],
          x = b?.businesses?.[r.name]
        const lot = p?.lots.find((l) => l.owner === f.id)
        if (!p || !lot || !x || lot.stopped || !b.plant || !allowed(w, f, b)) {
          row.fill(0, cursor, cursor + 6)
          cursor += 6
          continue
        }
        row[cursor++] = lot.result
        row[cursor++] = lot.sales
        row[cursor++] = Number(!(lot.employer?.arrears ?? x.arrears))
        if (p.item < 0) {
          const m = b.serviceMarket?.[r.name as keyof typeof b.serviceMarket]
          row[cursor++] = m?.served ?? 0
          row[cursor++] = m?.orders ?? 0
          row[cursor++] = 1
        } else {
          row[cursor++] = b.plant.made[p.item]
          row[cursor++] = b.plant.plan?.[p.item] ?? 0
          row[cursor++] = 0
        }
      }
      row[k + 5] = (cursor - start) / 6
    }
    for (const group of peers.values()) {
      if (group.length < 3) continue
      row[cursor++] = group.length
      row.set(group, cursor)
      cursor += group.length
    }
  })
  for (const [i, f] of firms.entries()) {
    const k = 1 + i * width
    const rows = (f.samples ??= [])
    rows.push([data[k + 50], data[k + 51], data[k + 52], data[k + 53]])
    if (rows.length > 12) rows.shift()
    f.cash = data[k]
    if (f.stake) {
      const owner = w.companies?.[f.stake.holder]
      if (!owner || owner.closed) delete f.stake
      else if (data[k + 4] >= 0) {
        const dividend = data[k + 54]
        owner.received += dividend
        f.stake.dividends += dividend
      }
    }
    const score = data[k + 57]
    f.score = score < 0 ? undefined : score
    f.reason = score < 0 ? undefined : reason(data[k + 55], data[k + 56])
  }
}
