import { resources } from './core'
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
  if (
    !p ||
    w.utilityControl ||
    b.kind !== 'colony' ||
    b.unmanned ||
    !b.population ||
    b.status === 'evacuating' ||
    b.status === 'abandoned' ||
    b.damage >= 0.65 ||
    !f.budget ||
    f.budget.stress ||
    !(f.budget.reserves > 0) ||
    !(x.workers && x.workers > 0) ||
    x.arrears ||
    x.state === '閉鎖' ||
    !b.facilities[i]?.level
  )
    return
  const branches = firmBranches(b, b.facilities[i].type)
  if (branches?.length && branches.length > 1) return
  const site = branches?.[0]?.site ?? b
  const shop = branches?.[0]?.shop ?? x
  const last = shop.utility
  const active = last && last.owner === f.id && w.day < last.until
  if (!active && (x.losses < 3 || (last && w.day < last.until + 360))) return
  const r = resources[i]
  const required = Math.max(
    ((30 * b.population) / 1000) * data.resources[r].demand,
    p.used[i],
  )
  const stock = b.stock[r] + (i === 3 ? p.stock[31] : 0)
  if (stock >= 0.35 * b.reserves[r] || !(required > 0)) return
  const supply = inbound(book, site.id, i)
  const days = (30 * stock) / required
  if (supply && supply.day <= w.day + days && supply.quantity >= required)
    return
  const gap = Math.max(0, -x.profit)
  const ceiling = Math.min(gap, f.budget.reserves * 0.01)
  if (!(ceiling > 0) || x.reserves >= 3 * gap) return
  const wage = b.labor?.reference ?? x.wage ?? 0
  const evacuation = (wage * b.population * 0.25) / 6
  const importCost =
    i === 2 || b.blockade
      ? Infinity
      : required * (p.price[i] + (p.freight?.[i] ?? 0))
  const alternative = Math.min(evacuation, importCost)
  const made = p.made[i]
  const standby = Math.min(gap, 0.5 * (x.payroll ?? 0))
  const guarantee = Math.min(required, made) * p.price[i]
  let kind: UtilityContract['kind']
  let request: number
  if (supply && supply.day <= w.day + 30 && days >= 15 && standby > 0) {
    kind = '待機'
    request = standby
  } else if (guarantee >= gap) {
    kind = '最低購入保証'
    request = gap
  } else if (made > 0 && days < 30) {
    kind = '臨時公営'
    request = gap
  } else return
  if (request > ceiling || !(request < alternative)) return
  const contract: UtilityContract = {
    kind,
    owner: f.id,
    day: w.day,
    until: active ? last.until : w.day + 180,
    request,
    paid: 0,
    next: supply?.day,
    requirement: required,
  }
  return { contract, shop }
}
