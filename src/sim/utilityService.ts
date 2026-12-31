import * as jobFields from './workplaceColumns'
import { decisionRow } from './firmDecisions'
import * as branchFacts from './branchFacts'
import { resources } from './core'
import { usage } from './households'
import { rations } from './materialId'
import { firmBranches } from './firmBranches'
import data from '../data/economy.json'
import type { Base, Business, Faction, World } from './types'

export type UtilityContract = {
  owner: string
  kind: '最低購入保証' | '待機' | '臨時公営'
  until: number
  day: number
  paid: number
  request: number
  next?: number
  minimumRate?: number
  requirement: number
}
type Shipment = { day: number; quantity: number }
export type SupplyReview = { world: World; inbound?: Map<string, Shipment[]> }

// Only distressed employers incur this lookup. Build the manifest index
// once in the shared closing, never once per base or per operator.
function inbound(book: SupplyReview, id: string, i: number) {
  const w = book.world
  if (!book.inbound) {
    const cache = (book.inbound = new Map<string, Shipment[]>())
    for (const key in w.ships) {
      const s = w.ships[key]
      if (
        !s.targetId ||
        s.kind !== 'cargo' ||
        s.travel ||
        s.returning ||
        !s.route ||
        s.route.arrive <= w.day ||
        s.route.arrive > w.day + 180
      )
        continue
      for (const j of [0, 2, 3]) {
        if (j === 2 && s.route.from !== s.route.to) continue
        const n = s.cargo[resources[j]]
        if (!(n > 0)) continue
        let row = cache.get(s.targetId)
        if (!row) cache.set(s.targetId, (row = []))
        const old = row[j]
        if (!old || s.route.arrive < old.day)
          row[j] = { day: s.route.arrive, quantity: n }
        else if (old.day === s.route.arrive) old.quantity += n
      }
    }
  }
  return book.inbound.get(id)?.[i]
}

// Support buys an obligation from a working operator. It creates no
// goods, hiring, plant, salvage value or second revenue entry.
export function utilityBid(
  book: SupplyReview,
  b: Base,
  f: Faction,
  x: Business,
  i: number,
) {
  const w = book.world
  const p = b.plant
  const row = decisionRow(x)
  if (
    !p ||
    w.utilityControl ||
    (b.kind !== 'colony' && b.kind !== 'city') ||
    (i !== 0 && i !== 2 && i !== 3) ||
    b.unmanned ||
    !b.population ||
    b.status === 'evacuating' ||
    b.status === 'abandoned' ||
    b.damage >= 0.65 ||
    !f.budget ||
    f.budget.stress ||
    !(f.budget.reserves > 0) ||
    !((row ? row.columns.workers[row.id] : (jobFields.workers(x) ?? 0)) > 0) ||
    x.arrears ||
    jobFields.state(x) === '閉鎖' ||
    !b.facilities[i]?.level
  )
    return
  const gap = -(row ? row.columns.profit[row.id] : branchFacts.profit(x))
  const ceiling = Math.min(gap, f.budget.reserves * 0.01)
  if (!(ceiling > 0)) return
  const branches = firmBranches(b, b.facilities[i].type)
  // Regional books schedule one rate for all branches. A second office
  // is not an alternative supplier when the whole firm is losing money.
  const shop = branches?.[0]?.shop ?? x
  let last = shop.utility
  if (branches)
    for (const part of branches)
      if (part.shop.utility && (!last || part.shop.utility.until > last.until))
        last = part.shop.utility
  const active = last && last.owner === f.id && w.day < last.until
  // Founding voyages store their one-way duration in days. Cover at
  // most one resupply journey, capped by the colony's 960-day stores.
  const remote = b.kind === 'colony' && b.distance > 180
  const term = remote ? Math.min(960, 30 * Math.ceil(b.distance / 30)) : 180
  // Do not interrupt an affordable remote contract just because a
  // smaller monthly loss temporarily makes the cash runway look longer.
  if (!(active && remote) && x.reserves >= 3 * gap) return
  // The current (third) loss has not yet been posted by settleBasics.
  if (
    !active &&
    ((row ? row.columns.losses[row.id] : branchFacts.losses(x)) < 2 ||
      (last && w.day < last.until + 360))
  )
    return
  const r = resources[i]
  const required = Math.max(
    ((30 * b.population) / 1000) * data.resources[r].demand * usage(b, i),
    p.used[i] - (p.spoiled?.[i] ?? 0),
  )
  const stock = b.stock[r] + (i === 3 ? p.stock[rations] : 0)
  if (!(required > 0) || stock >= b.reserves[r]) return
  const days = (30 * stock) / required
  // If the plant closes now, can the buffer cover the contract
  // and the year before the next opportunity to sign a contract?
  const distant = stock >= 0.35 * b.reserves[r] && days >= term + 360
  // A remote outpost can eat through its landing cargo for years while
  // its only utility is liquidated. Retain a crew if stores are falling.
  if (
    distant &&
    (b.kind !== 'colony' || (b.balance[r] >= 0 && !active) || !(p.made[i] > 0))
  )
    return
  let supply = inbound(book, branches?.[0]?.site.id ?? b.id, i)
  if (branches)
    for (let j = 1; j < branches.length; j++) {
      const next = inbound(book, branches[j].site.id, i)
      if (!next) continue
      if (!supply || next.day < supply.day) supply = next
      else if (next.day === supply.day)
        supply = { day: next.day, quantity: next.quantity + supply.quantity }
    }
  if (supply && supply.day <= w.day + days && supply.quantity >= required)
    return
  // The admission check above guarantees a positive workforce.
  const payroll = row ? row.columns.payroll[row.id] : (jobFields.payroll(x) ?? 0)
  const wage = b.labor?.reference ??
    (row ? payroll / row.columns.workers[row.id] : (jobFields.wage(x) ?? 0))
  const evacuation = (wage * b.population * 0.25) / 6
  const importCost =
    i === 2 || b.blockade
      ? Infinity
      : required * (p.price[i] + (p.freight?.[i] ?? 0))
  const alternative = Math.min(evacuation, importCost)
  const made = p.made[i]
  const standby = Math.min(gap, 0.5 * payroll)
  const guarantee = Math.min(required, made) * p.price[i]
  let kind: UtilityContract['kind']
  let request: number
  // A standby crew alone cannot fill an ongoing deficit. Prefer
  // purchasing actual supply on long routes with no timely relief.
  const bridge = remote && (b.balance[r] < 0 || active) && made > 0
  if (distant && !bridge && !(standby > 0)) return
  if (
    (distant && !bridge) ||
    (supply && supply.day <= w.day + 30 && days >= 15 && standby > 0)
  ) {
    kind = '待機'
    request = standby
  } else if (guarantee >= gap) {
    kind = '最低購入保証'
    request = gap
  } else if (bridge && standby > 0 && days >= 30) {
    kind = '待機'
    request = standby
  } else if (made > 0 && days < 30) {
    kind = '臨時公営'
    request = gap
  } else return
  if (request > ceiling || !(request < alternative)) return
  // Buy enough operating time to bridge six months, reserving one
  // month of demand. The physical production model still limits delivery.
  const rate = row ? row.columns.rate[row.id] : x.rate
  const minimumRate =
    kind === '待機'
      ? Math.max(0.2, rate)
      : kind === '臨時公営'
        ? 1
        : Math.min(
            1,
            Math.max(
              0.2,
              (rate *
                Math.max(bridge ? required : 0, (7 * required - stock) / 6)) /
                made,
            ),
          )
  const contract: UtilityContract = {
    minimumRate,
    kind,
    owner: f.id,
    day: w.day,
    until: active && last ? last.until : w.day + term,
    request,
    paid: 0,
    next: supply?.day,
    requirement: required,
  }
  return { contract, branches }
}
