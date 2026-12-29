import { engine } from '../wasm/engine'
import type { liveWorld } from '../wasm/live'
import { record, YEAR } from './core'
import { repairUnits } from './facilities'
import { material } from './materialId'
import { buyMaterial } from './building'
import type { Base, War, World } from './types'

const duration = 24 * 30
const monthlyRepair = 0.012

export type PeaceTerms = {
  baseId: string
  host: string
  payer: string
  recipient: string
  start: number
  end: number
  limit: number
  paid: number
  spent: number
  floor: number
  remainingDamage: number
  lastRepair?: number
  lastPayment?: number
}

// Open only on actual peace (including a fleet lost in transit).
// A legacy war has no reliable pre-war baseline. Do not infer damage.
export function agreePeace(w: World, war: War, attackerWon: boolean) {
  const b = w.bases[war.targetId]
  const payer = attackerWon ? war.defender : war.attacker
  const recipient = attackerWon ? war.attacker : war.defender
  const floor = war.prewarDamage ?? b.damage
  const limit = Math.max(0, (w.factions[payer].budget?.revenue ?? 0) * 0.02)
  const remainingDamage = Math.max(0, b.damage - floor)
  if (!limit && !remainingDamage) return ''
  const terms = (w.postwar ??= [])
  for (const old of terms) if (old.baseId === b.id) old.remainingDamage = 0
  terms.push({
    baseId: b.id,
    host: b.ownerId,
    payer,
    recipient,
    start: w.day,
    end: w.day + duration,
    limit,
    paid: 0,
    spent: 0,
    floor,
    remainingDamage,
  })
  return (
    (limit
      ? '。' + w.factions[payer].name + 'が支払能力に応じて最大24期の賠償'
      : '') + (remainingDamage ? '。' + b.name + 'の復興を公共工事に追加' : '')
  )
}

function eligible(w: World, b: Base) {
  if (
    !b.population ||
    b.unmanned ||
    b.blockade ||
    b.kit ||
    b.status === 'abandoned' ||
    b.plant?.warrant?.owner !== b.ownerId
  )
    return
  return w.postwar?.find(
    (c) =>
      c.baseId === b.id &&
      c.host === b.ownerId &&
      c.start < w.day &&
      w.day <= c.end &&
      c.lastRepair !== w.day &&
      c.remainingDamage > 0 &&
      b.damage > c.floor,
  )
}
function target(b: Base, c: PeaceTerms) {
  return Math.min(monthlyRepair, c.remainingDamage, b.damage - c.floor)
}
// Submit a real public bid even in a city with no other building projects.
export function reconstructionOrder(w: World, b: Base) {
  const c = eligible(w, b)
  return c
    ? (repairUnits(b, w.factions[b.ownerId]) * target(b, c)) / monthlyRepair
    : 0
}

// After routine upkeep, ahead of new projects. buyMaterial posts a single
// warrant debit, matched by the public order and released at this closing.
export function reconstruct(w: World, b: Base) {
  const p = b.plant,
    c = eligible(w, b)
  if (!p || !c || !(p.buildGrant! > 0)) return
  const f = w.factions[b.ownerId]
  const monthly = repairUnits(b, f)
  const units = Math.min(
    (monthly * target(b, c)) / monthlyRepair,
    p.stock[material] - monthly,
  )
  if (!(units > 0)) return
  const before = p.warrant!.civil ?? 0
  const filled = buyMaterial(w, b, f, { district: true }, units)
  const cost = (p.warrant!.civil ?? 0) - before
  if (!(cost > 0)) return
  const fixed = (monthlyRepair * units * filled) / monthly
  c.lastRepair = w.day
  c.spent += cost
  b.damage = Math.max(c.floor, b.damage - fixed)
  c.remainingDamage = Math.max(0, c.remainingDamage - fixed)
}

function finish(w: World, c: PeaceTerms) {
  const cr = w.usdPerCr ?? 1
  const b = w.bases[c.baseId]
  const money = (v: number) =>
    Math.round(v * cr).toLocaleString('ja-JP') + ' Cr'
  record(
    w,
    'diplomacy',
    b.name +
      'の講和条件が満了。復興工事費 ' +
      money(c.spent) +
      '、' +
      w.factions[c.payer].name +
      'から' +
      w.factions[c.recipient].name +
      'への賠償 ' +
      money(c.paid),
    [c.host, c.payer, c.recipient, c.baseId].filter(
      (id, i, ids) => ids.indexOf(id) === i,
    ),
    b.bodyId,
  )
  w.chronicle[w.chronicle.length - 1].peaceTotals = {
    spent: c.spent,
    paid: c.paid,
  }
}

// All budgets have closed. Reserve new procurement escrow as well as one
// month's outlays. Incoming reparations cannot fund another treaty this month.
export function settlePeace(w: World) {
  if (!w.postwar?.length) return
  if (engine?.world) return postwarLedger(w, w.postwar, engine.world)
  const room = new Map<string, number>()
  for (const c of w.postwar) {
    const g = w.factions[c.payer]?.budget
    if (!g || room.has(c.payer)) continue
    let free = g.reserves - g.spending / 12
    for (const id in w.bases) {
      const a = w.bases[id].plant?.warrant
      if (a?.owner === c.payer) free -= a.arms + a.works
    }
    room.set(c.payer, Math.max(0, Math.min(g.revenue / 1200, free * 0.05)))
  }
  w.postwar = w.postwar.filter((c) => {
    const b = w.bases[c.baseId]
    if (b.ownerId !== c.host || b.status === 'abandoned') c.remainingDamage = 0
    else
      c.remainingDamage = Math.min(
        c.remainingDamage,
        Math.max(0, b.damage - c.floor),
      )
    const a = w.factions[c.payer],
      d = w.factions[c.recipient]
    const from = a.budget,
      to = d.budget
    if (
      w.day > c.start &&
      w.day <= c.end &&
      c.lastPayment !== w.day &&
      from &&
      to &&
      !a.mergedInto &&
      !d.mergedInto &&
      !from.finance?.missed &&
      !w.wars.some(
        (x) =>
          (x.attacker === a.id && x.defender === d.id) ||
          (x.attacker === d.id && x.defender === a.id),
      )
    ) {
      const budget = room.get(c.payer) ?? 0
      const paid = Math.min(c.limit - c.paid, budget)
      if (paid > 0) {
        c.paid += paid
        c.lastPayment = w.day
        room.set(c.payer, budget - paid)
        from.reserves -= paid
        to.reserves += paid
        const annual = (paid * YEAR) / 30
        from.reparationsPaid = (from.reparationsPaid ?? 0) + annual
        to.reparationsReceived = (to.reparationsReceived ?? 0) + annual
        from.spending += annual
        from.balance -= annual
        to.revenue += annual
        to.balance += annual
      }
    }
    if (w.day < c.end) return true
    finish(w, c)
    return false
  })
  if (!w.postwar.length) w.postwar = undefined
}

function postwarLedger(
  w: World,
  terms: PeaceTerms[],
  live: ReturnType<typeof liveWorld>,
) {
  const ids = new Map<string, number>()
  for (const c of terms) {
    if (!ids.has(c.payer)) ids.set(c.payer, ids.size)
    if (!ids.has(c.recipient)) ids.set(c.recipient, ids.size)
  }
  const rows = [w.day, ids.size, 0]
  for (const id of ids.keys()) {
    const f = w.factions[id],
      b = f.budget
    rows.push(
      b?.reserves ?? 0,
      b?.spending ?? 0,
      b?.revenue ?? 0,
      b?.balance ?? 0,
      b?.reparationsPaid ?? 0,
      b?.reparationsReceived ?? 0,
      +!!(b && !f.mergedInto),
      +!!b?.finance?.missed,
      0,
    )
  }
  for (const b of Object.values(w.bases)) {
    const a = b.plant?.warrant
    if (!a || !ids.has(a.owner)) continue
    rows.push(ids.get(a.owner)!, a.arms, a.works)
    rows[2]++
  }
  const start = rows.length
  for (const c of terms) {
    const b = w.bases[c.baseId]
    const war = w.wars.some(
      (x) =>
        (x.attacker === c.payer && x.defender === c.recipient) ||
        (x.attacker === c.recipient && x.defender === c.payer),
    )
    rows.push(
      ids.get(c.payer)!,
      ids.get(c.recipient)!,
      c.start,
      c.end,
      c.limit,
      c.paid,
      +(b.ownerId === c.host && b.status !== 'abandoned'),
      b.damage,
      c.floor,
      c.remainingDamage,
      +(c.lastPayment === w.day),
      +war,
    )
  }
  const result = live.ledger(116, rows.length, (d) => d.set(rows))
  for (const [id, i] of ids) {
    const b = w.factions[id].budget
    if (!b) continue
    const k = 3 + 9 * i
    b.reserves = result[k]
    b.spending = result[k + 1]
    b.revenue = result[k + 2]
    b.balance = result[k + 3]
    if (result[k + 4]) b.reparationsPaid = result[k + 4]
    if (result[k + 5]) b.reparationsReceived = result[k + 5]
  }
  w.postwar = terms.filter((c, i) => {
    const k = start + 12 * i
    c.paid = result[k + 5]
    c.remainingDamage = result[k + 9]
    if (result[k + 10]) c.lastPayment = w.day
    if (w.day < c.end) return true
    finish(w, c)
    return false
  })
  if (!w.postwar.length) w.postwar = undefined
}
