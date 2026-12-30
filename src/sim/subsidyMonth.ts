import data from '../data/economy.json'
import { efficiencyGrade } from '../data/efficiency'
import { basicItems } from './basicCatalog'
import { resources, YEAR } from './core'
import { retail } from './cpi'
import { factoryItems, lifeSupport } from './factories'
import { firmBranches } from './firmBranches'
import { rations } from './materialId'
import { methodTech } from './methods'
import { strategic, type Purpose, type SubsidyForecast } from './subsidies'
import type { Base, Business, Faction, World } from './types'
import type { UtilityContract } from './utilityService'

const purposes: Purpose[] = [
  'public',
  'strategic',
  'frontier',
  'jobs',
  'industry',
  'recovery',
]
const kinds: UtilityContract['kind'][] = ['最低購入保証', '待機', '臨時公営']
type Part = { shop: Business; k: number }
type Utility = { shop: Business; owner: string; k: number; parts: Part[] }

// Country, Site, Good and Claim in subsidyMonth.zig.
const countryWords = 29, siteWords = 14, goodWords = 3, claimWords = 21
export const yardWords = 10

function postBudget(f: Faction, out: Float64Array, k: number) {
  const allocations: Partial<Record<Purpose, number>> = {}
  for (let j = 0; j < 6; j++) {
    const code = out[k + 17 + j]
    if (!code) break
    allocations[purposes[code - 1]] = out[k + 23 + code - 1]
  }
  f.subsidyBudget = {
    allocations,
    limit: out[k + 14],
    requested: out[k + 15],
    paid: out[k + 16],
    opening: !out[k + 2],
  }
}

export function subsidyMonth(w: World, bases: Base[], early = false, output?: Float64Array) {
  const rows: number[] | Float64Array = output ?? []
  const day = w.day
  let used = 0
  const positions = new Map<Business, number>()
  const groups = new Map<Faction, Base[]>()
  const budgets = new Map<Faction, number>()
  const sites = new Map<Base, number>()
  const utilities: Utility[] = []
  for (const b of bases) {
    if (b.status === 'abandoned') continue
    const f = w.factions[b.ownerId]
    const group = groups.get(f)
    if (group) group.push(b)
    else groups.set(f, [b])
  }

  // Index ships only if there is a utility loss. Zig chooses which
  // arrivals fall within the horizon and combines equal-day loads.
  let ships: Map<string, World['ships'][string][]> | undefined
  function inbound(id: string) {
    if (!ships) {
      ships = new Map()
      for (const key in w.ships) {
        const s = w.ships[key]
        if (
          !s.targetId ||
          s.kind !== 'cargo' ||
          s.travel ||
          s.returning ||
          !s.route
        )
          continue
        const list = ships.get(s.targetId)
        if (list) list.push(s)
        else ships.set(s.targetId, [s])
      }
    }
    return ships.get(id)
  }
  function utility(b: Base, f: Faction, name: string, x: Business, i: number) {
    const p = b.plant!,
      r = resources[i]
    const branches = firmBranches(b, name)
    const parts: Part[] = []
    utilities.push({ shop: x, owner: f.id, k: used, parts })
    rows[used++] = x.arrears ?? 0
    rows[used++] = x.rate
    rows[used++] = b.labor?.reference ?? x.wage ?? 0
    rows[used++] = data.resources[r].demand
    rows[used++] = retail[i]
    rows[used++] = b.households?.basicScale ?? 1
    rows[used++] = p.used[i]
    rows[used++] = p.spoiled?.[i] ?? 0
    rows[used++] = p.stock[rations]
    rows[used++] = b.balance[r]
    rows[used++] = p.price[i]
    rows[used++] = p.freight?.[i] ?? 0
    rows[used++] = branches?.length || 1
    for (let j = 0; j < 6; j++) rows[used++] = 0
    function branch(site: Base, shop: Business, weight: number) {
      const list = inbound(site.id)
      if (branches) parts.push({ shop, k: used })
      rows[used++] = weight
      rows[used++] = shop.utility?.until ?? -1
      rows[used++] = +(shop.utility?.owner === f.id)
      rows[used++] = list?.length ?? 0
      if (list)
        for (const s of list) {
          rows[used++] = s.route!.arrive
          rows[used++] = s.cargo[r]
          rows[used++] = +(s.route!.from === s.route!.to)
        }
    }
    if (branches?.length)
      for (const part of branches) branch(part.site, part.shop, part.weight)
    else branch(b, x, 1)
  }

  function claim(
    b: Base,
    f: Faction,
    site: number,
    name: string,
    slot: number,
  ) {
    const x = b.businesses?.[name]
    if (!x) return
    const p = b.plant,
      r = resources[slot]
    const air = lifeSupport(b, name)
    // The catalogue assigns at most one good to each facility.
    const i = factoryItems(name)[0]
    const k = used
    positions.set(x, k)
    rows[used++] = 0
    rows[used++] = site
    rows[used++] = slot
    rows[used++] = x.state === '閉鎖' ? 0 : x.state === '休止' ? 1 : 2
    rows[used++] = x.profit
    rows[used++] = x.reserves
    rows[used++] = x.losses
    rows[used++] = x.revenue ?? 0
    rows[used++] = x.workers ?? 0
    rows[used++] = x.payroll ?? 0
    rows[used++] = +air
    rows[used++] = basicItems(name).length
    rows[used++] = +strategic.has(name)
    rows[used++] = r ? b.stock[r] : air && p ? p.stock[5] : 1
    rows[used++] = r ? b.reserves[r] : air && p ? p.target[5] : 1
    rows[used++] = f.duties?.dependency[i] ?? 0
    rows[used++] = p?.made[slot >= 0 ? slot : i] ?? 0
    for (let j = 0; j < 4; j++) rows[used++] = 0
    // Early production has no final utility invoices or supply levels.
    // Recheck those contracts at allocation, including regional branches.
    if (
      !early &&
      (slot === 0 || slot === 2 || slot === 3) &&
      x.profit < 0 &&
      p &&
      f.budget &&
      !w.utilityControl
    ) {
      const start = used
      utility(b, f, name, x, slot)
      rows[k + 17] = used - start
    }
  }

  if (groups.size) {
    rows[used++] = day
    rows[used++] = YEAR
  }
  for (const [f, group] of groups) {
    const k = used,
      budget = f.budget
    budgets.set(f, k)
    rows[used++] = group.length
    rows[used++] = 0
    rows[used++] = +!!budget
    rows[used++] = f.accounts?.gdp ?? 0
    rows[used++] = budget?.trend ?? 0
    rows[used++] = budget?.revenue ?? 0
    rows[used++] = budget?.investmentIncome ?? 0
    rows[used++] = budget?.debt ?? 0
    rows[used++] = +!!budget?.stress
    rows[used++] = budget?.reserves ?? 0
    rows[used++] = f.values.expansion
    rows[used++] = f.values.military
    rows[used++] = f.values.trade
    rows[used++] = +w.wars.some((x) => x.attacker === f.id || x.defender === f.id)
    for (let j = 0; j < 15; j++) rows[used++] = 0
    for (const b of group) {
      sites.set(b, used)
      rows[used++] = 0
      rows[used++] = +!!b.unmanned
      rows[used++] = b.basicCoverage ?? 1
      rows[used++] = +!!b.blockade
      rows[used++] = +(b.status === 'settling' || b.status === 'recovering')
      rows[used++] = b.stability ?? 0
      rows[used++] = +!!b.shipOrders?.length
      rows[used++] = b.labor?.unemployment ?? 0
      rows[used++] = b.kind === 'colony' ? 2 : b.kind === 'city' ? 1 : 0
      rows[used++] = b.population
      rows[used++] = +(b.status === 'evacuating')
      rows[used++] = b.damage
      rows[used++] = b.distance
      rows[used++] = b.plant ? (b.labor?.incomeTax ?? 0) : 0
    }
    if (!budget)
      for (const b of group) {
        const p = b.plant
        if (!p) continue
        rows[k + 1] += p.made.length
        for (let i = 0; i < p.made.length; i++) {
          rows[used++] = p.price[i]
          rows[used++] = p.made[i]
          rows[used++] = p.inputs[i]
        }
      }
    const size = used
    rows[used++] = 0
    for (const [j, b] of group.entries()) {
      for (let i = 0; i < b.facilities.length; i++) {
        const facility = b.facilities[i]
        if (facility?.level)
          claim(b, f, j, i === 5 ? '造船所' : facility.type, i)
      }
      for (const name of b.factories ?? []) claim(b, f, j, name, -1)
    }
    rows[size] = used - size - 1
  }

  function post(out: Float64Array) {
    for (const b of bases) {
      const k = sites.get(b)
      b.subsidy = k === undefined ? 0 : out[k]
    }
    for (const [x, k] of positions) {
      x.subsidy = out[k]
      x.grant = undefined
    }
    for (const { shop, owner, k, parts } of utilities) {
      if (!out[k + 13]) continue
      const request = out[k - 1],
        paid = shop.subsidy!
      const contract: UtilityContract = {
        minimumRate: out[k + 15],
        kind: kinds[out[k + 13] - 1],
        owner,
        day: w.day,
        until: out[k + 14],
        request,
        paid,
        next: out[k + 17] || undefined,
        requirement: out[k + 16],
      }
      shop.utility = contract
      for (const { shop: local, k: at } of parts)
        local.utility = {
          ...contract,
          request: out[at],
          paid: out[at + 1],
          requirement: out[at + 2],
        }
      shop.grant = { reason: contract.kind, rate: out[k + 18], request, paid }
    }
    for (const [f, k] of budgets) postBudget(f, out, k)
  }

  // The pooled market has not yet combined its dock orders. Use the same
  // site order as yardOrders, including docks without an active branch.
  // The current invoice and any repairs are still inside closeMarkets.
  function yard(
    b: Base,
    members: Base[] | undefined,
    label: number,
    data: Float64Array,
    at: number,
  ) {
    const shop = b.businesses?.造船所
    const site = sites.get(b), claim = shop && positions.get(shop)
    data[at] = -1
    if (site === undefined || claim === undefined || !shop || label < 0 ||
        !b.facilities[5]?.level || rows[claim + 2] !== 5) return
    let sales = 0, cost = 0, ordered = false
    if (members) {
      for (const member of members) {
        if (!member.facilities[5]?.level) continue
        if (member.shipOrders?.length) ordered = true
        if (member.yardActivity) {
          sales += member.yardActivity.sales
          cost += member.yardActivity.cost
        }
      }
    } else {
      sales = b.yardActivity?.sales ?? 0
      cost = b.yardActivity?.cost ?? 0
      ordered = !!b.shipOrders?.length
    }
    data[at] = claim
    data[at + 1] = site
    data[at + 2] = label
    data[at + 3] = b.facilities[5].level
    data[at + 4] = efficiencyGrade(methodTech(b, '造船所', w.factions[b.ownerId]).automation)
    data[at + 5] = shop.rate
    data[at + 6] = sales
    data[at + 7] = cost
    data[at + 8] = +!!shop.newHire
    data[at + 9] = +ordered
  }

  let consumed = false
  function forecast(out: Float64Array): SubsidyForecast {
    function claimsAt(country: number) {
      return country + countryWords + siteWords * out[country] + goodWords * out[country + 1]
    }
    function siteAt(country: number, k: number) {
      return country + countryWords + siteWords * out[k + 1]
    }
    return {
      begin(world) {
        if (!early || consumed || world !== w || out.length !== used ||
            w.day !== day || w.day !== out[0] || out[1] !== YEAR) return false
        consumed = true
        return true
      },
      // Factory accounts replace opening figures in this same Wasm row.
      // Compare against that projection, never the pre-production copy.
      // Current utility bids, closures and idle firms were handled first.
      claim(b, f, name, slot, x, pool) {
        const k = positions.get(x), country = budgets.get(f), site = sites.get(b)
        if (k === undefined || country === undefined || site === undefined) return false
        const start = claimsAt(country)
        if (k <= start || k > start + out[start] || site !== siteAt(country, k) ||
            out[k + 2] !== slot || out[k + 3] !== 2 || out[k + 4] !== x.profit ||
            out[k + 5] !== x.reserves || out[k + 6] !== x.losses ||
            out[k + 7] !== (x.revenue ?? 0) || out[k + 8] !== (x.workers ?? 0) ||
            out[k + 9] !== (x.payroll ?? 0)) return false
        const air = lifeSupport(b, name), resource = resources[slot]
        const item = factoryItems(name)[0], p = b.plant
        if (out[k + 10] !== +air || out[k + 11] !== basicItems(name).length ||
            out[k + 12] !== +strategic.has(name) ||
            out[k + 13] !== (resource ? b.stock[resource] : air && p ? p.stock[5] : 1) ||
            out[k + 14] !== (resource ? b.reserves[resource] : air && p ? p.target[5] : 1) ||
            out[k + 15] !== (f.duties?.dependency[item] ?? 0) ||
            (out[k + 15] >= 0.3 && out[k + 16] !== (p?.made[item] ?? 0))) return false
        if (out[site + 1] !== +!!b.unmanned || out[site + 2] !== (b.basicCoverage ?? 1) ||
            out[site + 3] !== +!!b.blockade ||
            out[site + 4] !== +(b.status === 'settling' || b.status === 'recovering') ||
            out[site + 5] !== (b.stability ?? 0) || out[site + 6] !== +!!b.shipOrders?.length ||
            out[site + 7] !== (b.labor?.unemployment ?? 0) ||
            out[country + 10] !== f.values.expansion || out[country + 11] !== f.values.military ||
            out[country + 12] !== f.values.trade || out[country + 13] !== +pool.war) return false
        const tier = out[k + 18]
        if (tier === -1) return true
        const purpose = purposes[out[k + 19] - 1], request = out[k + 20]
        if (!pool.tiers[tier] || !purpose || !(request > 0)) return false
        pool.tiers[tier].push({ base: b, shop: x, purpose, request })
        return true
      },
      // Check every request, including those paid zero. Matching the sum
      // alone would miss a withdrawal offset by a new application or a
      // different rounding order among peers. Post nothing until all pass.
      settle(f, limit, pool) {
        const country = budgets.get(f)
        if (country === undefined || out[country + 14] !== limit ||
            out[country + 2] !== +!!f.budget) return false
        const size = claimsAt(country), end = size + 1 + out[size]
        const seen = [0, 0, 0]
        for (let k = size + 1; k < end; k += claimWords) {
          const tier = out[k + 18]
          if (tier === -1) continue
          const bid = pool.tiers[tier]?.[seen[tier]++]
          if (!bid || bid.utility || positions.get(bid.shop) !== k ||
              sites.get(bid.base) !== siteAt(country, k) || bid.request !== out[k + 20] ||
              !(bid.request > 0) || bid.purpose !== purposes[out[k + 19] - 1]) return false
        }
        for (let i = 0; i < seen.length; i++)
          if (seen[i] !== pool.tiers[i].length) return false
        for (const tier of pool.tiers)
          for (const { shop, base } of tier) {
            shop.subsidy = out[positions.get(shop)!]
            base.subsidy = out[sites.get(base)!]
          }
        postBudget(f, out, country)
        return true
      },
    }
  }
  if (output && used > output.length) throw new RangeError('月次融資・補助金の作業領域が不足しています')
  return { rows: output ? output.subarray(0, used) : rows, positions, post, forecast, yard }
}
