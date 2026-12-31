import * as jobFields from './workplaceColumns'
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
  data[at] = kind
  data[at + 1] = kind ? p.lots.length : 0
  data[at + 2] = loans.length / 2
  data[at + 3] = p.item
  data[at + 4] = p.active
  data[at + 5] = p.streak
  data[at + 6] = p.pledged
  data[at + 7] = p.sharedBridge ?? 0
  data[at + 8] = p.book
  data[at + 9] = x?.capacity ?? 0
  data[at + 10] = x?.capitalBase ?? (kind === 1 ? (x?.capacity ?? 0) : 0)
  data[at + 11] = m?.served ?? b?.plant?.made[p.item] ?? 0
  data[at + 12] = x?.revenue ?? 0
  data[at + 13] = x?.profit ?? 0
  data[at + 14] = x?.soldCost ?? 0
  data[at + 15] = p.ownerLoss ?? 0
  data[at + 16] = Number(!!p.accounts)
  data[at + 17] = jobFields.payroll(x) ?? 0
  data[at + 18] = Number(!!x && jobFields.state(x) === '稼働' && !x.subsidy && !x.arrears)
  data[at + 19] = Number(jobFields.state(x) === '閉鎖')
  data[at + 20] = b?.office?.last?.imports ?? 0
  data[at + 21] = m?.remoteIn ?? 0
  data[at + 22] = m?.remoteOut ?? 0
  data[at + 23] = m?.clients?.supplied ?? 0
  data[at + 24] = item == null ? 0 : b!.plant!.made[item]
  data[at + 25] = Number(!!t)
  data[at + 26] = t?.last ?? 0
  data[at + 27] = t?.units ?? 10
  data[at + 28] = t?.months ?? 0
  data[at + 29] = t?.profit ?? 0
  data[at + 30] = Number(t?.turnover != null)
  data[at + 31] = t?.turnover ?? 0
  data[at + 32] = 0
  data[at + 33] = 0
  data[at + 34] = 0
  at += siteWords
  if (kind)
    for (const l of p.lots) {
      const e = l.employer,
        a = p.accounts?.[l.owner]
      data[at] = Number(!!l.owner)
      data[at + 1] = l.units
      data[at + 2] = l.weight ?? l.units
      data[at + 3] = Number(!!l.stopped)
      data[at + 4] = Number(l.method === '省電力')
      data[at + 5] = e?.strike ?? 0
      data[at + 6] = Number(!!e)
      data[at + 7] = Number(!!e?.arrears)
      data[at + 8] = Number(!!l.operating)
      data[at + 9] = e?.payroll ?? 0
      data[at + 10] = a?.sales ?? 0
      data[at + 11] = a?.margin ?? 0
      data[at + 12] = l.made
      data[at + 13] = l.sales
      data[at + 14] = l.result
      data[at + 15] = 0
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
