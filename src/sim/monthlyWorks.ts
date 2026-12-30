import type { engine } from '../wasm/engine'
import type { Base, Business, Faction } from './types'
import type { District } from './regionalProduction'
import { homeCredit, projectCredit } from './credit'
import { kiln } from './factories'

type Job = NonNullable<Base['construction']>
type Monthly = NonNullable<typeof engine>['production']
const link = 5
const invoice = 20
const party = 4

function housing(c: Job) {
  return c.target === -1 || c.target === -4
}

export function worksWords(b: Base) {
  let size = 0
  for (const c of [b.homesite, b.slipway, b.construction])
    if (c) size += link + invoice + party * (housing(c) ? b.households?.groups.length ?? 0 : 1)
  return size
}

export function planWorks(
  market: Base, sites: Base[], district: District | undefined, f: Faction,
  monthly: Monthly, cash: (x: Business) => number,
  orders: { warehouses: Float64Array; order(c: Job): number },
) {
  const stock = orders.warehouses
  const data = monthly.remaining()
  const offsets = new Map<Job, number>()
  let used = 0
  function add(b: Base, site: number, job: Job, slip: boolean) {
    const home = housing(job)
    const name = home || job.target === -2 ? undefined
      : slip ? '造船所' : (b.facilities[job.target]?.type ?? job.name)
    const x = name && b.businesses?.[name]
    const groups = home ? b.households?.groups : undefined
    const count = groups?.length ?? (x ? 1 : 0)
    const credit = home ? homeCredit(b, f) : name ? projectCredit(b, f, name, false) : 0
    offsets.set(job, used)
    data[used++] = site
    data[used++] = orders.order(job)
    data[used++] = x ? cash(x) : -1
    data[used++] = count
    data[used++] = credit
    data[used + 7] = +home
    used += invoice
    if (groups) {
      for (const g of groups) {
        data[used++] = g.savings
        data[used++] = g.spent
        data[used++] = 1
        data[used++] = 0
      }
    } else if (x) {
      data[used++] = x.reserves
      data[used++] = x.capacity ?? 0
      data[used++] = +(x.state === '稼働' && !x.arrears)
      data[used++] = 0
    }
  }
  const p = market.plant!
  for (let i = 0; i < sites.length; i++) {
    const b = sites[i], a = b.plant!.warrant
    const k = 4 * i
    stock[k] = b.kit ?? 0
    stock[k + 1] = a && a.owner === p.warrant?.owner ? a.works : 0
    stock[k + 2] = !district ? p.buildGrant ?? 0 : district.worksTotal
      ? (p.buildGrant ?? 0) * district.works[i] / district.worksTotal : 0
    stock[k + 3] = 0
    if (b.blockade || b.status === 'declining' || b.status === 'evacuating' ||
        b.unrest >= 65 || (b.maintenancePaid ?? 1) < 1 ||
        (b.kit && b.factoryProjects?.some(x => x.name === kiln))) continue
    if (b.homesite) add(b, i, b.homesite, false)
    if (b.slipway && b.facilities[5]?.level) add(b, i, b.slipway, true)
    if (b.construction) add(b, i, b.construction, false)
  }
  const rows = monthly.allocate(used)
  return {
    rows,
    payment(job: Job) {
      const k = offsets.get(job)
      if (k === undefined) return
      return rows.subarray(k, k + link + invoice + party * rows[k + 3])
    },
  }
}

// Price and credit can change after another job uses the same bank. A
// household must also have exactly the savings used to apportion the bill.
export function payHomes(b: Base, row: Float64Array, bill: number, credit: number) {
  const groups = b.households?.groups ?? []
  if (row[link + 16] !== bill || !row[link + 7] || row[3] !== groups.length ||
      row[4] !== credit) return
  for (let j = 0, k = link + invoice; j < groups.length; j++, k += party)
    if (groups[j].savings !== row[k] || groups[j].spent !== row[k + 1]) return
  if (row[link + 8] > 0)
    for (let j = 0, k = link + invoice; j < groups.length; j++, k += party)
      groups[j].savings -= row[k + 3]
  return { own: row[link + 8], loan: row[link + 17] }
}

export function payUtility(x: Business | undefined, row: Float64Array, bill: number, loan: number) {
  const k = link + invoice
  if (!x || row[3] !== 1 || row[link + 7] || row[link + 16] !== bill || row[link + 17] !== loan ||
      x.reserves !== row[k] || (x.capacity ?? 0) !== row[k + 1] ||
      +(x.state === '稼働' && !x.arrears) !== row[k + 2]) return
  if (row[link + 8] > 0) {
    x.reserves -= row[k + 3]
    x.reinvested = (x.reinvested ?? 0) + row[k + 3]
  }
  return row[link + 8]
}
