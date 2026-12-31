import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { writeCash, writePayroll, postCash, postPayroll } from './businessWasm'
import { firmBranches, type Branch } from './firmBranches'
import { startEmployer } from './servicePlots'
import type { Workshop } from './plots'
import type { Base, Business } from './types'

type Live = ReturnType<typeof liveWorld>
type Firm = {
  b: Base
  name: string
  x: Business
  collected?: number
  plan?: number
  factory?: {
    overhead: number
    opportunity: boolean
    protectedOrder: boolean
    wanted: boolean
    yard: boolean
    hearing: () => void
    quote: () => number
  }
  basic?: { item: number; infrastructure: boolean; trial: number }
}

const reasons = [
  '',
  '',
  '共用インフラの維持',
  '採算の見込みで試験操業',
  '採算確保',
  '継続赤字で減産',
  '運転資金不足で休止',
  '内部留保で操業継続',
  '受注・物流復旧を優先',
  '需要回復で試験操業',
  '資金枯渇で閉鎖審査中',
  '黒字転換で増産',
  '受注があり操業を維持',
]
export const goodsJobs = new WeakMap<() => void, Firm>()
const firmWords = 53,
  accountWords = 35,
  lotWords = 38
type Account = {
  site: Base
  shop: Business
  weight: number
  plot?: Workshop
  first: number
}

export function settleBooks(live: Live, firms: Firm[]) {
  if (!firms.length) return
  const payrolls = new Map<Base, number>()
  let branches = 0,
    lots = 0
  function account(
    site: Base,
    shop: Business,
    weight: number,
    name?: string,
  ): Account {
    if (!payrolls.has(site)) payrolls.set(site, payrolls.size)
    const p = name ? site.plots?.[name] : undefined
    const plot = p && p.item >= 0 ? p : undefined
    const first = lots
    if (plot && plot.lots.length > 1) lots += plot.lots.length
    return { site, shop, weight, plot, first }
  }
  const records = firms.map(({ b, x, name, factory }) => {
    const list = factory?.yard ? undefined : firmBranches(b, name)
    const split = list?.some(({ site }) => {
      const p = site.plots?.[name]
      return p && p.item >= 0 && p.lots.length > 1
    })
    const main = account(b, x, 1, list || factory?.yard ? undefined : name)
    const sites = split
      ? list!.map(({ site, shop, weight }: Branch) =>
          account(site, shop, weight, name),
        )
      : []
    branches += sites.length
    return { main, sites }
  })
  const head = 4 + 4 * payrolls.size
  const local = head + firmWords * firms.length
  const start = local + accountWords * branches
  function write(
    d: Float64Array,
    k: number,
    { site, shop: x, weight, plot: p, first }: Account,
    collected = 0,
    plan = 0,
    reset = false,
  ) {
    const n = p && p.lots.length > 1 ? p.lots.length : 0
    d.set(
      [
        payrolls.get(site)!,
        first,
        n,
        weight,
        x.profit,
        x.revenue ?? 0,
        x.capacity ?? 0,
        x.cost ?? 0,
        p?.active ?? 0,
        p ? (site.plant?.made[p.item] ?? 0) : 0,
        +!!p?.accounts,
        x.soldCost ?? 0,
        p?.ownerLoss ?? 0,
      ],
      k,
    )
    writeCash(d, k + 13, site, x, collected, plan)
    if (reset) d[k + 33] = jobFields.payroll(x) ?? 0
    if (!n || !p) return
    let i = start + lotWords * first
    for (const l of p.lots) {
      const a = p.accounts?.[l.owner]
      const exists = +!!l.employer
      const e = (l.employer ??= startEmployer())
      d.set(
        [
          l.units,
          l.weight ?? l.units,
          +!!l.stopped,
          +!l.owner,
          +(l.method === '省電力'),
          e.strike ?? 0,
          exists,
          l.premium ?? 0,
          a?.sales ?? 0,
          a?.margin ?? 0,
          a?.stockChange ?? 0,
          e.losses,
          0,
          0,
          0,
          0,
        ],
        i,
      )
      i = writeCash(d, i + 16, site, e)
    }
  }
  const data = live.ledger(208, start + lotWords * lots, (d) => {
    d.set([payrolls.size, firms.length, branches, lots])
    for (const [b, i] of payrolls) writePayroll(d, 4 + 4 * i, b)
    let j = local
    for (const [i, job] of firms.entries()) {
      const k = head + firmWords * i
      const { b, x, factory: f, basic: t } = job
      const { main, sites } = records[i]
      write(
        d,
        k,
        main,
        job.collected,
        f?.quote() ?? job.plan,
        !!main.plot || (!f?.yard && !firmBranches(b, job.name)),
      )
      const p = b.plant,
        item = t?.item ?? -1
      d.set(
        [
          sites.length,
          f ? 1 : t ? 2 : 0,
          x.losses,
          x.rate,
          +(jobFields.state(x) === '休止'),
          f?.overhead ?? 0,
          t ? t.trial : +!!f?.opportunity,
          +!!f?.protectedOrder,
          +!!f?.wanted,
          +!!t?.infrastructure,
          x.grant?.rate !== 1
            ? 0
            : x.grant.reason === '臨時公営'
              ? 2
              : x.grant.reason === '待機'
                ? 3
                : 1,
          x.utility?.minimumRate ?? 0,
          x.utility?.requirement ?? 0,
          p?.price[item] ?? 0,
          p?.unitCost?.[item] ?? p?.price[item] ?? 0,
          p?.target[item] ?? 0,
          p?.stock[item] ?? 0,
          0,
        ],
        k + 35,
      )
      for (const entry of sites) {
        write(d, j, entry, 0, 0, true)
        j += accountWords
      }
    }
  })
  for (const [b, i] of payrolls) postPayroll(data, 4 + 4 * i, b)
  function post(
    k: number,
    entry: Account,
    job: Firm,
    branch: boolean,
    aggregate = false,
  ) {
    const { site, shop: x, plot: p, first } = entry
    if (branch) {
      x.cost = data[k + 7]
      x.profit = data[k + 4]
      x.capacity = data[k + 6]
      x.subsidy = data[k + 18]
    }
    postCash(data, k + 13, site, x, job.x, job.b)
    if (
      aggregate ||
      branch ||
      p ||
      (!job.factory?.yard && !firmBranches(job.b, job.name))
    )
      jobFields.setPay(x, 'disbursed', data[k + 33])
    if (!p) return
    if (p.lots.length === 1) {
      p.lots[0].employer = undefined
      return
    }
    let i = start + lotWords * first
    for (const l of p.lots) {
      const e = l.employer!
      jobFields.setWorkers(e, data[i + 28])
      e.disbursed = e.payroll = data[i + 16]
      l.made = data[i + 12]
      e.revenue = l.sales = data[i + 8]
      e.profit = l.result = data[i + 13]
      e.cost = data[i + 15]
      e.stockChange = data[i + 20]
      e.capacity = data[i + 14]
      e.subsidy = data[i + 21]
      e.losses = data[i + 11]
      jobFields.setState(e, l.stopped ? '休止' : e.losses >= 3 ? '減産' : '稼働')
      e.arrears = data[i + 22]
      e.delinquent = data[i + 23]
      i = postCash(data, i + 16, site, e, job.x, job.b)
    }
  }
  let j = local
  for (const [i, job] of firms.entries()) {
    const k = head + firmWords * i
    const { main, sites } = records[i]
    post(k, main, job, false, sites.length > 0)
    for (const branch of sites) {
      post(j, branch, job, true)
      j += accountWords
    }
    if (!job.factory && !job.basic) continue
    const x = job.x,
      reason = data[k + 52]
    x.losses = data[k + 37]
    x.rate = data[k + 38]
    if (reason)
      x.reason =
        reason === 1
          ? '期限付き公共サービス・' + x.grant!.reason
          : reasons[reason]
    if (reason === 10) job.factory!.hearing()
    else jobFields.setState(x, x.rate === 0 ? '休止' : x.rate < 1 ? '減産' : '稼働')
  }
}
