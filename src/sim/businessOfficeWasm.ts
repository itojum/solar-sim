import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base, World } from './types'
import { staffingRatio } from './automation'
import { consumerIndex } from './cpi'
import { payLocals } from './invoices'
import { methodAutomation, retrofitRate } from './methods'
import { serviceRoutes } from './serviceRoutes'
import {
  cashWords,
  payrollWords,
  writeCash,
  postCash,
  writePayroll,
  postPayroll,
} from './businessWasm'

type Live = ReturnType<typeof liveWorld>
const width = 31
export function matchOffices(live: Live, w: World, sites: Base[]) {
  if (!sites.length) return
  const { countries, bodies, links } = serviceRoutes(sites, w)
  const start = 2 + links.length
  const data = live.ledger(175, start + sites.length * width, (rows) => {
    rows[0] = countries.size
    rows[1] = bodies.size
    rows.set(links, 2)
    let k = start
    for (const b of sites) {
      const o = b.businessOffice!,
        x = b.businesses?.オフィス,
        m = b.serviceMarket?.情報通信
      const power = b.stock.energy > 0
      const active = x && jobFields.state(x) !== '閉鎖' && b.labor && power
      rows[k] = countries.get(b.ownerId)!
      rows[k + 1] = bodies.get(b.bodyId)!
      rows[k + 2] = o.demand
      rows[k + 3] = o.extra ?? 0
      rows[k + 4] = consumerIndex(b)
      rows[k + 5] = m?.need ?? 0
      rows[k + 6] = m?.served ?? 0
      rows[k + 7] = Number(power && !b.blockade)
      rows[k + 8] = jobFields.wage(x) || b.labor?.reference || 0
      rows[k + 9] = jobFields.hours(x) ?? 40
      rows[k + 10] = retrofitRate(b, 'オフィス')
      rows[k + 11] = x?.expansion ?? 0
      rows[k + 12] = staffingRatio('オフィス', methodAutomation(b, 'オフィス', 1))
      rows[k + 13] = x?.robots?.share ?? 0
      rows[k + 14] = active ? (jobFields.workers(x) ?? 0) : 0
      rows[k + 15] = jobFields.trainedLimit(x) ?? Infinity
      rows[k + 16] = b.plots?.オフィス?.active ?? 1
      rows[k + 17] = jobFields.strike(x) ?? 0
      rows[k + 18] = b.damage
      k += width
    }
  })
  let k = start
  for (const b of sites) {
    const o = b.businessOffice!
    o.capacity = data[k + 19]
    o.sales = data[k + 20]
    o.purchases = data[k + 21]
    o.remoteSales = data[k + 22]
    o.remotePurchases = data[k + 23]
    o.exports = data[k + 24]
    o.imports = data[k + 25]
    o.outputVolume = data[k + 26]
    o.inputVolume = data[k + 27]
    payLocals(b, data[k + 29])
    k += width
  }
}

const reasons = [
  '企業の発注待ち',
  '赤字でシフト縮小',
  '受注が対応力を超過',
  '企業の業務を受託',
]
export function settleOffices(
  live: Live,
  staffed: Base[],
  supplies: number,
  clients: boolean,
) {
  if (!staffed.length) return
  const data = live.ledger(
    176,
    1 + staffed.length * (11 + cashWords + payrollWords),
    (rows) => {
      rows[0] = supplies
      let k = 1
      for (const b of staffed) {
        const x = b.businesses!.オフィス,
          o = b.businessOffice!
        rows[k] = o.demand
        rows[k + 1] = o.sales
        rows[k + 2] = o.remoteSales
        rows[k + 3] = clients ? (x.clientCost ?? 0) : 0
        rows[k + 4] = x.losses
        k = writeCash(rows, k + 11, b, x)
        k = writePayroll(rows, k, b)
      }
    },
  )
  let k = 1
  for (const b of staffed) {
    const x = b.businesses!.オフィス
    x.newHire = undefined
    x.revenue = data[k + 1]
    x.cost = data[k + 6]
    x.capacity = data[k + 7]
    x.profit = data[k + 8]
    payLocals(b, data[k + 5])
    x.losses = data[k + 4]
    x.rate = data[k + 9]
    jobFields.setState(x, !x.rate ? '休止' : x.rate < 1 ? '減産' : '稼働')
    x.reason = reasons[data[k + 10]]
    k = postCash(data, k + 11, b, x)
    k = postPayroll(data, k, b)
  }
}
