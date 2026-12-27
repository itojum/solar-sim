import {
  createWorld as initial,
  step as advance,
  type Base,
  type World,
  type War,
} from '../src/sim'
import { layOutWorld } from '../src/sim/shapes'
import { buyMaterial } from '../src/sim/building'
import { repairUnits } from '../src/sim/facilities'
import { material } from '../src/sim/materialId'
import type { Budget } from '../src/sim/budget'
export { bodyNames } from '../src/sim'
type Claim = {
  id: string
  host: string
  payer: string
  recipient: string
  end: number
  remaining: number
  floor?: number
}
type Model = World & {
  peaceStudy?: {
    mode: string
    claims: Claim[]
    prewar?: Record<string, number>
  }
}
function snapshot(w: World, b: Base) {
  return {
    day: w.day,
    damage: b.damage,
    jobs: b.labor?.employed ?? 0,
    pop: b.population,
    debt: w.factions[b.ownerId].budget?.debt ?? 0,
    arrears: Object.values(b.businesses ?? {}).reduce(
      (n, x) => n + (x.arrears ?? 0),
      0,
    ),
  }
}
type Scene = ReturnType<typeof snapshot>
type Episode = {
  before: Scene
  peace?: Scene
  after?: Scene
  name: string
  id: string
  pair: string
  restart?: number
  evac: number
}
function counters() {
  return {
    matched: {} as Record<string, ReturnType<typeof outcomes>>,
    events: [] as Episode[],
    open: {} as Record<string, Episode>,
    spent: 0,
    orders: 0,
    transferred: 0,
    received: 0,
    rewar: 0,
    peak: 0,
  }
}
let log = counters()
export function createWorld(seed: number, mode: string) {
  const w: Model = initial(seed)
  log = counters()
  if (mode !== 'base') w.peaceStudy = { mode, claims: [] }
  return w
}
export function transfer(from: Budget, to: Budget, claim: Claim, day: number) {
  if (from === to || day > claim.end) return 0
  const amount = Math.max(
    0,
    Math.min(
      claim.remaining,
      from.revenue / 1200,
      (from.reserves - from.spending / 12) * 0.05,
    ),
  )
  from.reserves -= amount
  to.reserves += amount
  claim.remaining -= amount
  return amount
}
export function rebuild(w: World, b: Base, floor = 0) {
  const p = b.plant,
    f = w.factions[b.ownerId]
  if (
    !p?.warrant ||
    p.warrant.owner !== b.ownerId ||
    !p.buildGrant ||
    b.kit ||
    b.damage <= floor ||
    b.blockade ||
    !b.population ||
    b.status === 'abandoned'
  )
    return
  const repair = Math.min(0.012, b.damage - floor)
  const monthly = repairUnits(b, f)
  const units = (repair / 0.012) * monthly
  // Keep next month's routine maintenance ahead of extraordinary work.
  const available = Math.min(units, p.stock[material] - monthly)
  if (!(available > 0)) return
  const balance = p.buildGrant,
    orders = p.publicOrders ?? 0
  const filled =
    (buyMaterial(w, b, f, { district: true }, available) * available) / units
  const spent = balance - p.buildGrant,
    received = (p.publicOrders ?? 0) - orders
  if (Math.abs(spent - received) > 1e-6) throw Error('unmatched works order')
  log.spent += spent
  log.orders += received
  b.damage = Math.max(floor, b.damage - repair * filled)
}
export function review(w: Model) {
  const s = w.peaceStudy
  if (!s || s.mode === 'choice') return
  s.claims = s.claims.filter((c) => c.end >= w.day)
  for (const c of s.claims) {
    // First payment at the next closing; 24 instalments at most.
    if (w.day <= c.end - 720) continue
    const b = w.bases[c.id]
    if (s.mode === 'rebuild') {
      if (b?.ownerId === c.host) rebuild(w, b, c.floor)
      continue
    }
    const a = w.factions[c.payer],
      d = w.factions[c.recipient]
    if (
      !a?.budget ||
      !d?.budget ||
      a.mergedInto ||
      d.mergedInto ||
      w.wars.some((x) => pair(x) === [a.id, d.id].sort().join('|'))
    )
      continue
    const before = a.budget.reserves,
      after = d.budget.reserves
    transfer(a.budget, d.budget, c, w.day)
    const paid = before - a.budget.reserves,
      received = d.budget.reserves - after
    if (Math.abs(paid - received) > 1e-6) throw Error('unmatched reparations')
    log.transferred += paid
    log.received += received
  }
}
const pair = (a: War) => [a.attacker, a.defender].sort().join('|')
// Recovery policy must not depend on a diagnostic counter that is lost
// when a save is restored in another process.
export function warDamage(
  w: Model,
  shipId: string,
  damage: number,
  peace = false,
) {
  const study = w.peaceStudy
  if (!study || study.mode === 'reparations') return undefined
  const book = (study.prewar ??= {})
  const floor = book[shipId] ?? damage
  if (peace) delete book[shipId]
  else book[shipId] = floor
  return floor
}
export function step(w: Model) {
  const previous = w.wars.slice()
  advance(w)
  const t = performance.now()
  for (const a of w.wars) {
    const b = w.bases[a.targetId]
    warDamage(w, a.shipId, b.damage)
    if (log.open[a.shipId]) continue
    if (log.events.some((e) => e.pair === pair(a) && e.peace)) log.rewar++
    const e = {
      before: snapshot(w, b),
      id: b.id,
      name: b.name,
      pair: pair(a),
      evac: 0,
    }
    log.open[a.shipId] = e
    log.events.push(e)
  }
  for (const a of previous) {
    if (w.wars.includes(a)) continue
    const b = w.bases[a.targetId],
      e = log.open[a.shipId]
    if (e) e.peace = snapshot(w, b)
    delete log.open[a.shipId]
    const won = a.siege >= 100
    const payer = won ? a.defender : a.attacker,
      recipient = won ? a.attacker : a.defender
    if (!w.peaceStudy) continue
    const claim = {
      id: b.id,
      host: b.ownerId,
      payer,
      recipient,
      end: w.day + 720,
      floor: warDamage(w, a.shipId, b.damage, true),
      remaining: Math.max(0, (w.factions[payer].budget?.revenue ?? 0) * 0.02),
    }
    if (w.peaceStudy.mode === 'choice') {
      if (e) matched(w, e, claim)
    } else {
      if (w.peaceStudy.mode === 'rebuild')
        w.peaceStudy.claims = w.peaceStudy.claims.filter((c) => c.id !== b.id)
      w.peaceStudy.claims.push(claim)
    }
  }
  if (w.accountsDay === w.day) {
    review(w)
    for (const e of log.events) {
      if (e.after) continue
      const b = w.bases[e.id]
      if (!e.peace) continue
      const now = snapshot(w, b)
      if (
        e.restart === undefined &&
        w.day > e.peace.day &&
        recovered(b, e.before)
      )
        e.restart = w.day - e.peace.day
      if (w.day - e.peace.day >= 720) e.after = now
    }
  }
  if (log.events.some((e) => !e.after))
    for (const ship of Object.values(w.ships)) {
      if (ship.evacuation && ship.route?.depart === w.day) {
        const e = log.events.findLast((x) => x.id === ship.originId && !x.after)
        if (e) e.evac += ship.passengers ?? 0
      }
    }
  log.peak = Math.max(log.peak, performance.now() - t)
}
export function report(w: Model) {
  const { events, spent, orders, transferred, received, rewar, peak } = log
  const completed = events.filter((e) => e.after),
    restart = completed.filter((e) => e.restart !== undefined)
  const cr = w.usdPerCr ?? 1
  const sums = (phase: 'before' | 'peace' | 'after') =>
    completed.reduce(
      (s, e) => {
        const r = e[phase]!
        return [
          s[0] + r.damage,
          s[1] + r.jobs,
          s[2] + r.pop,
          s[3] + r.debt * cr,
          s[4] + r.arrears * cr,
        ]
      },
      [0, 0, 0, 0, 0],
    )
  return {
    matched: log.matched,
    wars: events.length,
    completed: completed.length,
    rewar,
    spent: spent * cr,
    orders: orders * cr,
    transferred: transferred * cr,
    received: received * cr,
    evac: events.reduce((s, e) => s + e.evac, 0),
    restarted: restart.length,
    meanDays: restart.length
      ? restart.reduce((s, e) => s + e.restart!, 0) / restart.length
      : null,
    before: sums('before'),
    peace: sums('peace'),
    after: sums('after'),
    example: completed.find((e) => e.name.includes('イパネマ')) ?? completed[0],
    peak,
  }
}

function outcomes() {
  return {
    n: 0,
    restarted: 0,
    totalDays: 0,
    unrecoveredDays: 0,
    damage: 0,
    jobs: 0,
    pop: 0,
    debtCr: 0,
    arrearsCr: 0,
    evac: 0,
    war: 0,
    paidCr: 0,
    active: 0,
  }
}
// A separate run for matched comparisons. Only this settlement receives
// treatment, so subsequent wars cannot select a different study population.
function matched(w: Model, e: Episode, claim: Claim) {
  const saved = JSON.stringify(w)
  const parent = log
  try {
    for (const mode of ['base', 'rebuild', 'reparations']) {
      const copy: Model = JSON.parse(saved)
      layOutWorld(copy)
      copy.peaceStudy = { mode, claims: mode === 'base' ? [] : [{ ...claim }] }
      const row = (parent.matched[mode] ??= outcomes())
      log = counters()
      let restart: number | undefined
      let war = false
      for (let day = 1; day <= 720; day++) {
        advance(copy)
        if (copy.wars.some((a) => pair(a) === e.pair)) war = true
        for (const s of Object.values(copy.ships))
          if (
            s.evacuation &&
            s.originId === e.id &&
            s.route?.depart === copy.day
          )
            row.evac += s.passengers ?? 0
        if (copy.accountsDay !== copy.day) continue
        review(copy)
        const b = copy.bases[e.id]
        if (restart === undefined && recovered(b, e.before)) restart = day
      }
      const b = copy.bases[e.id],
        end = snapshot(copy, b),
        cr = copy.usdPerCr ?? 1
      row.n++
      if (restart !== undefined) {
        row.restarted++
        row.totalDays += restart
      }
      row.unrecoveredDays += restart ?? 720
      row.damage += end.damage
      row.jobs += end.jobs
      row.pop += end.pop
      row.debtCr += end.debt * cr
      row.arrearsCr += end.arrears * cr
      row.war += Number(war)
      row.paidCr += (log.spent + log.transferred) * cr
      row.active += Number(log.spent + log.transferred > 0)
    }
  } finally {
    log = parent
  }
}
function recovered(b: Base, before: Scene) {
  return (
    b.damage <= before.damage + 0.01 &&
    (b.labor?.employed ?? 0) >= before.jobs * 0.95 &&
    !b.blockade &&
    b.population > 0
  )
}
