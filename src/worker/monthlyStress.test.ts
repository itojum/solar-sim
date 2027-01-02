import { expect, it } from 'vitest'
import { createWorld, step, type World } from '../sim'
import { exportWorld } from '../sim/branchLedger'
import { products } from '../sim/products'
import { closeRegions } from '../sim/regionalBooks'
import { Monthly, type MonthlyPacket } from './monthly'

// 決算後の世界から、当月中に順番が必要な状態が実際に起きた件数を数える。
function pressure(w: World) {
  const found = { noSales: 0, unpaid: 0, quits: 0, stillOwed: 0, sharedLoans: 0, soldOut: 0 }
  for (const b of Object.values(w.bases)) {
    for (const x of Object.values(b.businesses ?? {})) {
      if (!x.workers && !x.quits) continue
      // 当月の売上がなくても、従業員の賃金は計算する。
      if (!x.revenue && x.payroll) found.noSales++
      if (x.arrears) found.unpaid++
      if (x.quits) found.quits++
      if (x.arrears && x.quits) found.stillOwed++
    }
  }
  for (const f of Object.values(w.factions)) {
    // この四半期に、複数の拠点が同じ銀行から新しく借りた。
    const sites = new Set(f.bank?.book.filter((l) => !l.age).map((l) => l.base))
    if (sites.size > 1) found.sharedLoans++
  }
  const flows = Object.values(w.ground?.flows ?? {})
  // 複数の買い手が同じ品目を一部だけ受け取り、残りが足りなかった。
  for (let i = 0; i < products.length; i++) {
    const buyers = flows.filter((x) => x.ordered[i] > x.unmet[i] && x.unmet[i] > 0)
    if (buyers.length > 1) found.soldOut++
  }
  return found
}

it('keeps shared cash, contested stock, unsold output and unpaid staff equal with a background closing', () => {
  const start = createWorld(2026)
  // 銀行は90日目の決算で開く。その現金を絞り、頼る拠点どうしを競合させる。
  for (let day = 0; day < 90; day++) step(start)
  for (const f of Object.values(start.factions)) f.bank!.cash *= 0.002
  const run = (advance: (slot: number, next: () => void) => void, idle?: () => void) => {
    const w = structuredClone(start)
    const months: string[] = []
    const counts: ReturnType<typeof pressure>[] = []
    for (let day = 90; day < 180; day++) {
      advance(day % 30, () => step(w))
      if (day % 30 === 15) idle?.()
      if (day % 30 === 29) {
        months.push(JSON.stringify(exportWorld(w)))
        counts.push(pressure(w))
      }
    }
    return { months, counts }
  }
  const plain = run((_, next) => next())
  const queue: MonthlyPacket[] = []
  const worker = { postMessage: (data: MonthlyPacket) => queue.push(data), terminate() {} } as unknown as Worker
  const monthly = new Monthly(worker)
  let replies = 0
  const background = run(
    (slot, next) => monthly.advance(slot, next),
    () => {
      for (const data of queue.splice(0)) {
        closeRegions(data.page)
        replies++
        worker.onmessage!(new MessageEvent('message', { data }))
      }
    },
  )
  for (const c of plain.counts) {
    expect(c.sharedLoans).toBeGreaterThan(1)
    expect(c.noSales).toBeGreaterThan(0)
    expect(c.unpaid).toBeGreaterThan(0)
    expect(c.quits).toBeGreaterThan(0)
    expect(c.stillOwed).toBeGreaterThan(0)
  }
  expect(plain.counts.some((c) => c.soldOut > 0)).toBe(true)
  expect(background.months.map((m, i) => m === plain.months[i])).toEqual([true, true, true])
  expect(replies).toBe(2)
}, 60_000)
