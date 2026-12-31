import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import data from '../data/economy.json'
import { basicItems } from './basicCatalog'
import { resources, YEAR } from './core'
import { retail } from './cpi'
import { factoryItems, lifeSupport } from './factories'
import { firmBranches } from './firmBranches'
import { rations } from './materialId'
import { strategic, type Purpose } from './subsidies'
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

export function subsidyMonth(w: World, bases: Base[]) {
  const rows: number[] = []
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
    utilities.push({ shop: x, owner: f.id, k: rows.length, parts })
    rows.push(
      x.arrears ?? 0,
      x.rate,
      b.labor?.reference ?? jobFields.wage(x) ?? 0,
      data.resources[r].demand,
      retail[i],
      b.households?.basicScale ?? 1,
      p.used[i],
      p.spoiled?.[i] ?? 0,
      p.stock[rations],
      b.balance[r],
      p.price[i],
      p.freight?.[i] ?? 0,
      branches?.length || 1,
      0,
      0,
      0,
      0,
      0,
      0,
    )
    function branch(site: Base, shop: Business, weight: number) {
      const list = inbound(site.id)
      if (branches) parts.push({ shop, k: rows.length })
      rows.push(
        weight,
        shop.utility?.until ?? -1,
        +(shop.utility?.owner === f.id),
        list?.length ?? 0,
      )
      if (list)
        for (const s of list)
          rows.push(
            s.route!.arrive,
            s.cargo[r],
            +(s.route!.from === s.route!.to),
          )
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
    const k = rows.length
    positions.set(x, k)
    rows.push(
      0,
      site,
      slot,
      jobFields.state(x) === '閉鎖' ? 0 : jobFields.state(x) === '休止' ? 1 : 2,
      branchFacts.profit(x),
      x.reserves,
      branchFacts.losses(x),
      branchFacts.revenue(x) ?? 0,
      jobFields.workers(x) ?? 0,
      jobFields.payroll(x) ?? 0,
      +air,
      basicItems(name).length,
      +strategic.has(name),
      r ? b.stock[r] : air && p ? p.stock[5] : 1,
      r ? b.reserves[r] : air && p ? p.target[5] : 1,
      f.duties?.dependency[i] ?? 0,
      p?.made[slot >= 0 ? slot : i] ?? 0,
      0,
      0,
      0,
      0,
    )
    // Omit optional contract history when the claim cannot need it.
    if (
      (slot === 0 || slot === 2 || slot === 3) &&
      branchFacts.profit(x) < 0 &&
      p &&
      f.budget &&
      !w.utilityControl
    ) {
      const start = rows.length
      utility(b, f, name, x, slot)
      rows[k + 17] = rows.length - start
    }
  }

  if (groups.size) rows.push(w.day, YEAR)
  for (const [f, group] of groups) {
    const k = rows.length,
      budget = f.budget
    budgets.set(f, k)
    rows.push(
      group.length,
      0,
      +!!budget,
      f.accounts?.gdp ?? 0,
      budget?.trend ?? 0,
      budget?.revenue ?? 0,
      budget?.investmentIncome ?? 0,
      budget?.debt ?? 0,
      +!!budget?.stress,
      budget?.reserves ?? 0,
      f.values.expansion,
      f.values.military,
      f.values.trade,
      +w.wars.some((x) => x.attacker === f.id || x.defender === f.id),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    )
    for (const b of group) {
      sites.set(b, rows.length)
      rows.push(
        0,
        +!!b.unmanned,
        b.basicCoverage ?? 1,
        +!!b.blockade,
        +(b.status === 'settling' || b.status === 'recovering'),
        b.stability ?? 0,
        +!!b.shipOrders?.length,
        b.labor?.unemployment ?? 0,
        b.kind === 'colony' ? 2 : b.kind === 'city' ? 1 : 0,
        b.population,
        +(b.status === 'evacuating'),
        b.damage,
        b.distance,
        b.plant ? (b.labor?.incomeTax ?? 0) : 0,
      )
    }
    if (!budget)
      for (const b of group) {
        const p = b.plant
        if (!p) continue
        rows[k + 1] += p.made.length
        for (let i = 0; i < p.made.length; i++)
          rows.push(p.price[i], p.made[i], p.inputs[i])
      }
    const size = rows.length
    rows.push(0)
    for (const [j, b] of group.entries()) {
      for (let i = 0; i < b.facilities.length; i++) {
        const facility = b.facilities[i]
        if (facility?.level)
          claim(b, f, j, i === 5 ? '造船所' : facility.type, i)
      }
      for (const name of b.factories ?? []) claim(b, f, j, name, -1)
    }
    rows[size] = rows.length - size - 1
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
    for (const [f, k] of budgets) {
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
  }
  return { rows, positions, post }
}
