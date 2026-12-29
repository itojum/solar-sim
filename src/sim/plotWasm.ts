import { engine } from '../wasm/engine'
import type { Workshop } from './plots'
import type { Service, ServiceMarket } from './services'
import type { Base, Business, World } from './types'
import type { Track } from './entry'

const siteWords = 35,
  lotWords = 16
type Row = {
  p: Workshop
  loans: number[]
  kind: 0 | 1 | 2 | 3
  x?: Business
  b?: Base
  market?: ServiceMarket[Service]
  item?: number
}

// Preserve the three existing collection phases. In particular a service
// right created after the bank scan must not inherit an old shop's loan.
export function beginPlots(w: World) {
  const live = engine?.world
  if (!live) return
  const entries = new Map<Workshop, Row>()
  function row(p: Workshop) {
    let r = entries.get(p)
    if (!r) {
      r = { p, loans: [], kind: 0 }
      entries.set(p, r)
    }
    return r
  }
  function loan(p: Workshop, balance: number, bridge = false) {
    row(p).loans.push(balance, Number(bridge))
  }
  function site(
    kind: 1 | 2 | 3,
    p: Workshop,
    b: Base,
    x: Business,
    item?: number,
    market?: ServiceMarket[Service],
  ) {
    const r = row(p)
    r.kind = kind
    r.b = b
    r.x = x
    r.item = item
    r.market = market
  }
  function flush() {
    if (!entries.size) return
    let words = 1
    for (const { p, loans, kind } of entries.values())
      words += siteWords + loans.length + (kind ? lotWords * p.lots.length : 0)
    const data = live!.ledger(74, words, (data) => {
      data[0] = w.day
      let at = 1
      for (const r of entries.values()) at = write(data, at, r)
    })
    let at = 1
    for (const r of entries.values()) at = apply(data, at, r, w.day)
  }
  return { site, loan, flush }
}
export type PlotBatch = ReturnType<typeof beginPlots>

function write(data: Float64Array, at: number, r: Row) {
  const { p, kind, b, x, market: m, item, loans } = r
  const t = p.track
  data.set(
    [
      kind,
      kind ? p.lots.length : 0,
      loans.length / 2,
      p.item,
      p.active,
      p.streak,
      p.pledged,
      p.sharedBridge ?? 0,
      p.book,
      x?.capacity ?? 0,
      x?.capitalBase ?? (kind === 1 ? (x?.capacity ?? 0) : 0),
      m?.served ?? b?.plant?.made[p.item] ?? 0,
      x?.revenue ?? 0,
      x?.profit ?? 0,
      x?.soldCost ?? 0,
      p.ownerLoss ?? 0,
      Number(!!p.accounts),
      x?.payroll ?? 0,
      Number(x?.state === '稼働' && !x.subsidy && !x.arrears),
      Number(x?.state === '閉鎖'),
      b?.office?.last?.imports ?? 0,
      m?.remoteIn ?? 0,
      m?.remoteOut ?? 0,
      m?.clients?.supplied ?? 0,
      item == null ? 0 : b!.plant!.made[item],
      Number(!!t),
      t?.last ?? 0,
      t?.units ?? 10,
      t?.months ?? 0,
      t?.profit ?? 0,
      Number(t?.turnover != null),
      t?.turnover ?? 0,
      0,
      0,
      0,
    ],
    at,
  )
  at += siteWords
  if (kind)
    for (const l of p.lots) {
      const e = l.employer,
        a = p.accounts?.[l.owner]
      data.set(
        [
          Number(!!l.owner),
          l.units,
          l.weight ?? l.units,
          Number(!!l.stopped),
          Number(l.method === '省電力'),
          e?.strike ?? 0,
          Number(!!e),
          Number(!!e?.arrears),
          Number(!!l.operating),
          e?.payroll ?? 0,
          a?.sales ?? 0,
          a?.margin ?? 0,
          l.made,
          l.sales,
          l.result,
          0,
        ],
        at,
      )
      at += lotWords
    }
  data.set(loans, at)
  return at + loans.length
}

function apply(data: Float64Array, at: number, r: Row, day: number) {
  const { p, loans, kind } = r
  p.pledged = data[at + 6]
  if (data[at + 7]) p.sharedBridge = data[at + 7]
  if (!kind) return at + siteWords + loans.length
  p.streak = data[at + 5]
  p.book = data[at + 8]
  const action = data[at + 25]
  if (action === 1) p.track = undefined
  if (action >= 2) {
    const t: Track =
      action === 2
        ? (p.track = {
            last: day,
            units: p.lots[0].units,
            months: 0,
            profit: 0,
            years: [],
            turnover: 0,
            annualSales: undefined,
          })
        : p.track!
    t.last = day
    t.months = data[at + 28]
    t.profit = data[at + 29]
    if (data[at + 30]) t.turnover = data[at + 31]
    if (data[at + 32]) {
      if (data[at + 30]) {
        const samples = (t.annualSales ??= [])
        samples.push(data[at + 33])
        if (samples.length > 3) samples.shift()
      }
      t.years.push(data[at + 34])
      if (t.years.length > 3) t.years.shift()
    }
  }
  at += siteWords
  for (const l of p.lots) {
    if (kind === 2 && !data[at + 6]) l.employer = undefined
    l.made = data[at + 12]
    l.sales = data[at + 13]
    l.result = data[at + 14]
    at += lotWords
  }
  return at + loans.length
}
