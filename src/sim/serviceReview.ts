import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { writePayroll, writeCash, postPayroll, postCash } from './businessWasm'
import { retainContract } from './contractWork'
import { payLocals } from './invoices'
import { learnProcedures, type Landscape } from './serviceMethods'
import { startEmployer, type Employer } from './servicePlots'
import { services, supplies, type Service } from './services'
import type { Base, Business } from './types'
import type { Lot } from './plots'
type Provider = {
  name: Service
  x: Business
  lots?: (Lot & { employer?: Employer })[]
}
const reasons = [
  '家計の注文待ち',
  '採算悪化でシフトを縮小',
  '受注に対して人員不足',
  '家計の注文に対応',
]

export function settleServices(
  live: ReturnType<typeof liveWorld>,
  sites: Base[],
  fields: Landscape,
) {
  const ports: { b: Base; providers: Provider[] }[] = []
  let words = 1
  let shared = false
  for (const b of sites) {
    if (!b.serviceMarket || !b.businesses) continue
    const providers: Provider[] = []
    for (const name of services) {
      const x = b.businesses[name]
      if (!x || jobFields.state(x) === '閉鎖') continue
      const p = b.plots?.[name]
      const lots = p?.item === -1 && p.lots.length >= 2 ? p.lots : undefined
      if (x.newHire) {
        x.reserves = 0
        x.newHire = undefined
      }
      if (lots) shared = true
      providers.push({ name, x, lots })
      words += 47 + (lots?.length ?? 0) * 35
    }
    if (providers.length) {
      ports.push({ b, providers })
      words += 5
    }
  }
  if (!ports.length) return
  const data = live.ledger(shared ? 204 : 169, words, (r) => {
    r[0] = supplies
    let i = 1
    for (const { b, providers } of ports) {
      r[i++] = providers.length
      i = writePayroll(r, i, b)
      for (const { name, x, lots } of providers) {
        const m = b.serviceMarket![name],
          c = m.clients
        const limit =
          name === '教育・職業訓練'
            ? b.academy?.researchers
              ? (b.academy.spent ?? 0)
              : 0
            : Infinity
        r[i] = m.orders
        r[i + 1] = m.price
        r[i + 2] = m.served
        r[i + 3] = m.remoteIn
        r[i + 4] = m.remoteOut
        r[i + 5] = m.remoteIncome
        r[i + 6] = +!!c
        r[i + 7] = c?.sales ?? 0
        r[i + 8] = c?.budget ?? 0
        r[i + 9] = c?.bought ?? 0
        r[i + 10] = c?.supplied ?? 0
        r[i + 11] = c?.inquiries ?? 0
        r[i + 12] = limit
        r[i + 13] = x.clientCost ?? 0
        r[i + 14] = x.losses
        r[i + 15] = m.capacity
        r[i + 16] = lots?.length ?? 0
        i = writeCash(r, i + 25, b, x)
        if (lots)
          for (const lot of lots) {
            r[i + 6] = +!!lot.employer
            r[i + 7] = +!lot.owner
            const e = (lot.employer ??= startEmployer())
            r[i] = lot.units
            r[i + 1] = lot.weight ?? lot.units
            r[i + 2] = e.staffOnDuty
            r[i + 3] = lot.premium ?? 0
            r[i + 4] = e.losses
            r[i + 5] = +!!lot.stopped
            i = writeCash(r, i + 13, b, e)
          }
      }
    }
  })
  let i = 1
  for (const { b, providers } of ports) {
    i = postPayroll(data, i + 1, b)
    for (const { name, x, lots } of providers) {
      const k = i
      x.capacity = data[k + 19]
      x.revenue = data[k + 17]
      x.cost = data[k + 18]
      const research =
        name === '教育・職業訓練'
          ? retainContract(b, '受託研究', supplies * data[k + 7])
          : 0
      payLocals(b, supplies * x.revenue - research)
      x.profit = data[k + 20]
      i = postCash(data, k + 25, b, x)
      if (lots) {
        x.arrears = data[k + 31]
        x.delinquent = data[k + 32]
        jobFields.setPay(x, 'disbursed', data[k + 45])
        for (const lot of lots) {
          const e = lot.employer!
          e.revenue = lot.sales = data[i + 6]
          lot.made = data[i + 7]
          e.disbursed = e.payroll = data[i + 8]
          e.cost = data[i + 9]
          e.capacity = data[i + 10]
          e.profit = lot.result = data[i + 11]
          e.subsidy = data[i + 12]
          e.losses = data[i + 4]
          jobFields.setWorkers(e, data[i + 25])
          e.arrears = data[i + 19]
          e.delinquent = data[i + 20]
          jobFields.setState(e, lot.stopped ? '休止' : e.losses >= 3 ? '減産' : '稼働')
          i = postCash(data, i + 13, b, e, x)
        }
      }
      if (data[k + 15] > 0)
        learnProcedures(b, name, data[k + 24], fields?.[name])
      x.losses = data[k + 14]
      x.rate = data[k + 22]
      jobFields.setState(x, !data[k + 21] ? '休止' : x.rate < 1 ? '減産' : '稼働')
      x.reason = reasons[data[k + 23]]
    }
  }
}
