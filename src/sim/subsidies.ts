import { utilityBid, type SupplyReview } from './utilityService'
import { YEAR, resources } from './core'
import { factoryItems, lifeSupport } from './factories'
import { basicItems } from './basicCatalog'
import type { World, Base, Faction, Business } from './types'

type Application = {
  base: Base
  shop: Business
  purpose: Purpose
  request: number
  utility?: ReturnType<typeof utilityBid>
}
type Pool = {
  war: boolean
  output: number
  receipts: number
  tiers: Application[][]
}
// The monthly kernel runs before every invoice is booked. Its individual
// bids can remain valid even when the national allocation has to change.
export type SubsidyForecast = {
  begin(w: World): boolean
  claim(b: Base, f: Faction, name: string, slot: number, shop: Business, pool: Pool): boolean
  settle(f: Faction, limit: number, pool: Pool): boolean
}
const dt = 30 / YEAR

// A national envelope for the 30-day period, not a subsidy per settlement.
// Before the first tax return, use measured output and payroll withholding.
function ceiling(f: Faction, pool: Pool) {
  const last = f.budget
  const output = last
    ? last.trend * dt
    : Math.max(pool.output, (f.accounts?.gdp ?? 0) * dt)
  const receipts = last
    ? (last.revenue - (last.investmentIncome ?? 0)) * dt
    : pool.receipts
  const debt = (last?.debt ?? 0) / Math.max(1, last?.trend ?? 0)
  const pressure = 1 + 0.45 * debt + (last?.stress ? 0.5 : 0)
  return Math.max(0, Math.min(output * 0.012, receipts * 0.065) / pressure)
}

export type Purpose =
  'public' | 'strategic' | 'frontier' | 'jobs' | 'industry' | 'recovery'
export const strategic = new Set([
  '造船所',
  '半導体工場',
  '電子部品工場',
  '推進器工場',
  '船体部材工場',
  '航法装置工場',
  '兵器工場',
  '弾薬工場',
  '核燃料工場',
  '生命維持装置工場',
])
// One claim per operating site. Overlapping mandates fund only the strongest
// eligible claim, never several payments against the same loss.
function apply(
  b: Base,
  f: Faction,
  name: string,
  slot: number,
  pool: Pool,
  supply: SupplyReview,
  forecast?: SubsidyForecast,
) {
  const x = b.businesses?.[name]
  if (!x) return
  x.subsidy = 0
  x.grant = undefined
  if (x.state === '閉鎖' || !(x.profit < 0)) return
  if (slot === 0 || slot === 2 || slot === 3) {
    const utility = utilityBid(supply, b, f, x, slot)
    if (utility) {
      pool.tiers[0].push({
        base: b,
        shop: x,
        purpose: 'public',
        request: utility.contract.request,
        utility,
      })
      return
    }
  }
  if (x.state === '休止') return
  if (forecast?.claim(b, f, name, slot, x, pool)) return
  const deficit = Math.max(0, -x.profit - 0.15 * x.reserves)
  if (!deficit) return
  const losses = x.losses + 1
  const stage =
    losses <= 3
      ? 1
      : losses <= 6
        ? 0.7
        : losses <= 12
          ? 0.4
          : losses <= 24
            ? 0.2
            : 0
  const air = lifeSupport(b, name)
  const vital = air || (!b.unmanned && (slot === 0 || slot === 2 || slot === 3))
  const infra = slot >= 0 && slot !== 5 && !basicItems(name).length
  const resource = resources[slot]
  const cover = resource
    ? b.stock[resource] / Math.max(1e-6, b.reserves[resource])
    : air && b.plant
      ? b.plant.stock[5] / Math.max(1e-6, b.plant.target[5])
      : 1
  const danger =
    vital && (cover < 0.35 || (b.basicCoverage ?? 1) < 0.85 || !!b.blockade)
  const frontier = b.status === 'settling' || b.status === 'recovering'
  let purpose: Purpose = 'public',
    rate = 0,
    tier = 2
  if (danger) {
    rate = Math.max(0.55, stage)
    tier = 0
  } else if (vital || infra) {
    if (vital && cover > 0.9 && x.reserves >= -x.profit) return
    // Non-commercial infrastructure has no sales by design. Loss duration
    // alone cannot distinguish waste from a continuing service obligation.
    rate = infra
      ? 0.16 + 0.29 * stage
      : Math.max(cover < 0.88 ? 0.28 : 0.12, 0.8 * stage)
    tier = 1
  }
  if (!danger && frontier && !b.unmanned) {
    const ramp =
      (0.35 + 0.003 * f.values.expansion) *
      Math.max(0.2, 1 - (b.stability ?? 0) / 100)
    if (ramp > rate) {
      rate = ramp
      purpose = 'frontier'
      tier = 1
    }
  }
  if (!vital && !infra && stage > 0) {
    const demand = (x.revenue ?? 0) > 0 || !!x.workers
    const defense = slot === 4 || strategic.has(name)
    if (defense && (demand || pool.war || b.blockade || b.shipOrders?.length)) {
      const offer =
        stage * (0.24 + 0.003 * f.values.military + (pool.war ? 0.3 : 0))
      if (offer > rate) {
        rate = offer
        purpose = 'strategic'
        tier = pool.war ? 1 : 2
      }
    }
    const unemployment = b.labor?.unemployment ?? 0
    if (unemployment > 0.06 && x.payroll && losses <= 12) {
      const offer =
        Math.min(0.65, (unemployment - 0.06) * 5) *
        Math.min(1, x.payroll / deficit) *
        stage
      if (offer > rate) {
        rate = offer
        purpose = 'jobs'
      }
    }
    if (f.duties && b.plant) {
      for (const i of factoryItems(name)) {
        const dependency = f.duties.dependency[i] ?? 0
        if (dependency < 0.3 || !(b.plant.made[i] > 0)) continue
        const offer = stage * dependency * (0.65 - 0.003 * f.values.trade)
        if (offer > rate) {
          rate = offer
          purpose = 'industry'
        }
      }
    }
    if (losses <= 6 && (x.revenue ?? 0) > 0 && x.profit >= -0.5 * x.revenue!) {
      const offer = 0.25 * stage
      if (offer > rate) {
        rate = offer
        purpose = 'recovery'
      }
    }
  }
  if (!rate) return
  pool.tiers[tier].push({ base: b, shop: x, purpose, request: deficit * rate })
}

// Priority by need; within each tier every site receives the same fraction
// of its claim. Depleting the treasury cannot privilege the first base ID.
export function allocateSubsidies(w: World, bases: Base[], forecast?: SubsidyForecast) {
  if (!forecast?.begin(w)) forecast = undefined
  const supply: SupplyReview = { world: w }
  const groups: Record<string, Pool> = {}
  for (const b of bases) {
    b.subsidy = 0
    if (b.status === 'abandoned') continue
    const f = w.factions[b.ownerId]
    const pool = (groups[f.id] ??= {
      war: w.wars.some((x) => x.attacker === f.id || x.defender === f.id),
      output: 0,
      receipts: 0,
      tiers: [[], [], []],
    })
    if (!f.budget && b.plant) {
      const p = b.plant
      for (let i = 0; i < p.made.length; i++)
        pool.output += p.price[i] * (p.made[i] - p.inputs[i])
      pool.receipts += b.labor?.incomeTax ?? 0
    }
    for (let j = 0; j < b.facilities.length; j++) {
      const site = b.facilities[j]
      if (!site?.level) continue
      apply(b, f, j === 5 ? '造船所' : site.type, j, pool, supply, forecast)
    }
    for (const name of b.factories ?? []) apply(b, f, name, -1, pool, supply, forecast)
  }
  for (const id in groups) {
    const f = w.factions[id],
      pool = groups[id]
    const limit = ceiling(f, pool)
    if (forecast?.settle(f, limit, pool)) continue
    const allocations: Partial<Record<Purpose, number>> = {}
    let remaining = limit,
      requested = 0
    for (const tier of pool.tiers) {
      let total = 0
      let obligations = 0
      for (const { request, utility } of tier) {
        total += request
        if (utility) obligations += request
      }
      const cashShare = obligations
        ? (f.budget!.reserves * 0.01) / obligations
        : 1
      requested += total
      const fraction = total > 0 ? Math.min(1, remaining / total) : 0
      // Unused cash-limited funding stays available to peers in this tier.
      const general =
        cashShare < fraction && total > obligations
          ? Math.min(
              1,
              (remaining - cashShare * obligations) / (total - obligations),
            )
          : fraction
      for (const { base, shop, purpose, request, utility } of tier) {
        shop.subsidy = Math.min(
          remaining,
          request * (utility ? Math.min(cashShare, fraction) : general),
        )
        if (utility && shop.subsidy > 0) {
          const { contract } = utility
          contract.paid = shop.subsidy
          shop.utility = contract
          // Record only the share actually disbursed to each branch.
          if (utility.branches)
            for (const part of utility.branches)
              part.shop.utility = {
                ...contract,
                request: request * part.weight,
                paid: contract.paid * part.weight,
                requirement: contract.requirement * part.weight,
              }
          shop.grant = {
            reason: contract.kind,
            rate: contract.paid / request,
            request,
            paid: contract.paid,
          }
        }
        allocations[purpose] = (allocations[purpose] ?? 0) + shop.subsidy
        base.subsidy = (base.subsidy ?? 0) + shop.subsidy
        remaining -= shop.subsidy
      }
    }
    f.subsidyBudget = {
      allocations,
      limit,
      requested,
      paid: limit - remaining,
      opening: !f.budget,
    }
  }
}
