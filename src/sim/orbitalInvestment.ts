import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { payOrbitService } from './orbitalOperator'
import { orbitAccess } from './orbitalAccess'
import { staffOrbit } from './orbitalHabitat'
import type { OrbitalDepot } from './orbitalDepot'
import type { Base, World } from './types'

const uses = {
  商社: '交易',
  造船所: '造船支援',
  採掘場: '採掘管理',
  太陽光パネル群: '発電',
  研究所: '研究',
  防衛: '警戒',
  住宅: '住宅',
}
type Tenant = keyof typeof uses
export type OrbitInvestment = {
  review: number
  tenant?: Tenant
  payer?: 'public' | 'private'
  installed: Tenant[]
  conversions: number
  defaults: number
  receipts: number
  committed: number
  margin: number
}

export function orbitUse(d: OrbitalDepot) {
  if (d.retired) return '放棄'
  if (!d.habitat?.people) return '無人集積所'
  const tenant = d.investment?.tenant
  return tenant ? '有人港・' + uses[tenant] : '有人港'
}

export function startInvestment(w: World, p: Base) {
  const d = w.orbitalDepots?.[p.id]
  if (
    !d ||
    d.retired ||
    d.investment ||
    w.bases[p.id] !== p ||
    p.ownerId !== d.ownerId
  )
    return false
  d.investment = {
    review: w.day,
    installed: [],
    conversions: 0,
    defaults: 0,
    receipts: 0,
    committed: 0,
    margin: 0,
  }
  reviewInvestment(w, d, p)
  return true
}

// Monthly order for a staffed module. One active lease, idle modules can
// be reused. Forecast only a small share of the ground firm's last profit.
export function reviewInvestment(w: World, d: OrbitalDepot, p: Base) {
  const a = d.investment
  if (!a || a.review > w.day || d.retired) return
  a.review = w.day + 30
  const f = w.factions[d.ownerId]
  const previous = a.tenant
  const old = previous && p?.businesses?.[previous]
  if (
    a.payer === 'private' &&
    (!old || jobFields.state(old) === '閉鎖' || old.reserves <= 0)
  )
    a.defaults++
  delete a.tenant
  delete a.payer
  a.margin = 0
  if (d.habitat) d.habitat.offer.jobs = 0
  if (
    !p ||
    p.ownerId !== d.ownerId ||
    p.status === 'abandoned' ||
    p.blockade ||
    !f.budget ||
    !orbitAccess(w, d, p.ownerId) ||
    (d.serviceUntil ?? 0) <= w.day ||
    d.habitat?.arrears
  )
    return
  const bids: {
    tenant: Tenant
    score: number
    fee: number
    jobs: number
    public: boolean
  }[] = []
  for (const tenant of Object.keys(uses) as Tenant[]) {
    const shop = p.businesses?.[tenant]
    if (!shop || jobFields.state(shop) !== '稼働' || branchFacts.profit(shop) <= 0)
      continue
    const jobs = Math.min(20, Math.floor((jobFields.jobs(shop) ?? 0) * 0.01))
    if (!jobs) continue
    // A small module cannot claim the profit of an entire planetary industry.
    const share = jobs / Math.max(1, jobFields.jobs(shop) ?? 0)
    const fee = Math.min(
      branchFacts.profit(shop) * share * 0.05,
      shop.reserves * 0.1,
    )
    // Include commissioning and monthly inputs at the sponsor's prices.
    const price = p.plant!.price
    const setup = a.installed.includes(tenant) ? 0 : 2 * price[1]
    const monthly =
      jobs * (0.3 + 0.06 * price[0] + 0.03 * price[3]) + price[1] + 2 * price[2]
    const score = fee - monthly - setup / 12
    if (score > 0) bids.push({ tenant, score, fee, jobs, public: false })
  }
  const policy: [Tenant, number, boolean][] = [
    [
      '防衛',
      f.values.military,
      w.wars.some((x) => x.attacker === f.id || x.defender === f.id),
    ],
    ['研究所', f.values.science, !!jobFields.workers(p.businesses?.研究所)],
    ['住宅', f.values.welfare, p.population >= p.capacity],
  ]
  for (const [tenant, priority, needed] of policy)
    if (needed && priority >= 70 && f.budget.reserves >= 36)
      bids.push({
        tenant,
        score: (priority - 60) / 10,
        fee: 0,
        jobs: 10,
        public: true,
      })
  for (const bid of bids.sort((a, b) => b.score - a.score)) {
    const { tenant, fee, jobs } = bid
    const metal = a.installed.includes(tenant) ? 0 : 2
    if (d.stock.metal < metal) continue
    d.stock.metal -= metal
    if (
      (d.habitat?.people ?? 0) < jobs &&
      !staffOrbit(w, p, { jobs, wage: 0.35, rent: 0.05 })
    ) {
      d.stock.metal += metal
      continue
    }
    if (!d.habitat) {
      d.stock.metal += metal
      continue
    }
    d.habitat.offer = { jobs, wage: 0.35, rent: 0.05 }
    if (metal) a.installed.push(tenant)
    if (previous && previous !== tenant) a.conversions++
    const serviceFee = bid.public
      ? 0
      : payOrbitService(w, d, fee, p.businesses![tenant])
    a.receipts += fee
    a.committed += metal * p.plant!.price[1]
    a.margin = fee - serviceFee - jobs * 0.3
    a.tenant = tenant
    a.payer = bid.public ? 'public' : 'private'
    return
  }
}
