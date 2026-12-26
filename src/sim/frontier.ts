import { pantry } from './spoilage'
import { asteroids } from '../data/asteroids'
import { environments } from '../data/environments'
import { orbitalRadius, systemOf } from '../orbit/kepler'
import { bodyNames, clamp, record, resources, START_DAY } from './core'
import type { Base, Faction, Goods, World } from './types'
import { abandon } from './stability'
import { shipyardLevel } from './industry'

// Explicit scenario assumptions. Long-term partial gravity outcomes in humans
// are unknown. These tuning values are not physiological thresholds.
export const gravityHypothesis = {
  targetG: 0.38,
  maximumRPM: 3,
  annualPenalty: 0.0015,
}
export function spinGravity(radius: number, rpm: number) {
  return (Math.max(0, radius) * ((rpm * Math.PI) / 30) ** 2) / 9.80665
}
export type Ring = {
  radius: number
  rpm: number
  shielding: number
  structure: number
  service: number
  yardDemand: number
  sponsor: string
}
export function newRing(seats: number, sponsor: string, level: number): Ring {
  const radius = level >= 5 ? 180 : 100
  return {
    radius,
    rpm: (Math.sqrt(5.4 / radius) * 30) / Math.PI,
    shielding: seats * 0.36,
    structure: seats * 0.48,
    service: 1,
    yardDemand: 0,
    sponsor,
  }
}
export function ringSeats(r: Ring) {
  return Math.floor(
    Math.min(
      r.shielding / 0.36,
      r.structure / 0.48,
      Math.PI * 2 * r.radius * 24,
    ) *
      Math.min(
        1,
        gravityHypothesis.maximumRPM / Math.max(0.01, r.rpm),
        spinGravity(r.radius, r.rpm) / gravityHypothesis.targetG,
      ) *
      r.service,
  )
}
export function gravityPenalty(b: Base) {
  const g = b.ring
    ? spinGravity(b.ring.radius, b.ring.rpm) * b.ring.service
    : (environments[b.bodyId]?.gravity ?? 9.81) / 9.80665
  return (
    gravityHypothesis.annualPenalty *
    clamp(1 - g / gravityHypothesis.targetG, 1)
  )
}
function consume(b: Base, cost: Partial<Goods>, reserve = 0) {
  for (const r of resources)
    if (cost[r] && b.stock[r] < cost[r]! + reserve * b.reserves[r]) return false
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i],
      used = cost[r] ?? 0
    b.stock[r] -= used
    if (b.meter) {
      b.meter.used[i] += used
      b.meter.inputs[i] += used
    }
  }
  return true
}
export function nearbyYards(homes: Base[], body: string) {
  let demand = 0
  for (const p of homes)
    if (!p.ring && systemOf(p.bodyId) === systemOf(body)) {
      const dock = shipyardLevel(p)
      if (dock) demand += dock * (1 + (p.shipOrders?.length ?? 0))
    }
  return demand
}
export function serviceRing(b: Base, homes: Base[]) {
  const r = b.ring!
  const seats = r.structure / 0.48
  r.yardDemand = nearbyYards(homes, b.bodyId)
  const power = seats * 0.002
  const paid = consume(b, { energy: power, metal: seats * 0.0004 })
  const fraction = Math.min(
    paid ? 1 : 0,
    (b.stock.food + pantry(b)) / Math.max(1, b.population * 0.035),
    b.stock.water / Math.max(1, b.population * 0.054),
    b.maintenancePaid ?? 1,
    1 - b.damage,
  )
  r.service = clamp(r.service + (fraction - r.service) * 0.3, 1)
  if (
    r.service < 0.92 ||
    !r.yardDemand ||
    b.status !== 'stable' ||
    b.blockade ||
    b.population < seats * 0.66
  )
    return
  const plus = Math.min(
    160,
    Math.floor(r.yardDemand * 55),
    Math.floor(Math.PI * 2 * r.radius * 24 - seats),
  )
  if (
    plus > 0 &&
    consume(
      b,
      { metal: plus * 0.84, energy: plus * 0.15, fuel: plus * 0.025 },
      0.25,
    )
  ) {
    r.structure += plus * 0.48
    r.shielding += plus * 0.36
    b.capacity += plus
  }
}

export type Deposit = {
  grade: number
  remaining: number
  initial: number
  method: '採掘' | '現地精錬' | '鉱石曳航' | '撤退'
  margin: number
  freight: number
  weak: number
}
function trueGrade(seed: number, id: string) {
  const x =
    Math.imul(seed ^ Math.imul(id.charCodeAt(0), 2654435761), 2246822519) >>> 0
  return asteroids[id].grade * (0.68 + (0.64 * x) / 4294967296)
}
export function deposit(seed: number, id: string): Deposit {
  const grade = trueGrade(seed, id)
  const initial = asteroids[id].ore * grade
  return {
    grade,
    remaining: initial,
    initial,
    method: '採掘',
    margin: 0,
    freight: 0,
    weak: 0,
  }
}
// Preselect supply opportunities before asking the Lambert solver. Prices,
// route costs and margins here use the same internal currency per metal unit.
export function extractionPlan(
  grade: number,
  bid: number,
  freight: number,
  power: number,
  level: number,
) {
  const extraction = 0.22 + 0.19 / grade
  const choices: { method: Deposit['method']; cost: number }[] = [
    { method: '採掘', cost: extraction + 0.16 * power + freight * 1.18 },
    { method: '鉱石曳航', cost: extraction + 0.04 * power + freight / grade },
  ]
  if (level >= 4)
    choices.push({
      method: '現地精錬',
      cost: extraction + 0.07 + 0.23 * power + freight,
    })
  const best = choices.reduce((a, b) => (a.cost <= b.cost ? a : b))
  const margin = bid - best.cost
  return {
    margin,
    freight,
    method: margin > 0 ? best.method : ('撤退' as const),
  }
}
export function prospect(
  w: World,
  f: Faction,
  home: Base,
  id: string,
  dv?: number,
  days = 0,
) {
  const c = f.prospects?.[id] ?? 0
  const grade = asteroids[id].grade * (1 - c) + trueGrade(w.seed, id) * c
  const distance = Math.abs(orbitalRadius(home.bodyId) - orbitalRadius(id))
  const freight =
    ((dv ?? 4 + distance * 4) * 0.068) / (0.5 + f.tech.propulsion * 0.31) +
    days * 0.00032
  const bid = w.markets?.[home.bodyId]?.prices.metal ?? 2.1
  return extractionPlan(
    grade,
    bid,
    freight,
    w.markets?.[id]?.prices.energy ?? 0.55,
    f.tech.mining,
  )
}
function manageMine(w: World, b: Base, f: Faction, homes: Base[]) {
  const d = b.deposit!
  let best: ReturnType<typeof prospect> | undefined
  for (const port of homes) {
    if (port === b || port.unmanned || port.status === 'abandoned') continue
    const quote = prospect(w, f, port, b.bodyId)
    if (!best || quote.margin > best.margin) best = quote
  }
  if (best) Object.assign(d, best)
  else d.method = '撤退'
  if (d.remaining <= 0) d.method = '撤退'
  d.weak = d.method === '撤退' ? d.weak + 1 : 0
  if (!d.remaining || d.weak >= 12)
    abandon(w, b, !d.remaining ? '採算鉱量の枯渇' : '輸送費込みの採算悪化')
}
export function reviewFrontier(w: World, f: Faction, homes: Base[]) {
  const month = Math.floor((w.day - START_DAY) / 30)
  for (const b of homes) {
    if (b.status === 'abandoned') continue
    if (b.ring) serviceRing(b, homes)
    if (b.deposit && b.unmanned) manageMine(w, b, f, homes)
  }
  if (f.tech.mining < 2 || month % 6 || !homes.length) return
  const p = homes.find(
    (b) =>
      !b.unmanned &&
      !b.blockade &&
      b.status !== 'abandoned' &&
      b.population > 1000,
  )
  if (!p) return
  const studies = (f.prospects ??= {})
  for (const id in asteroids) {
    if ((studies[id] ?? 0) >= 1) continue
    if (!consume(p, { energy: 48, metal: 8, fuel: 2 }, 0.25)) return
    const progress = (studies[id] = Math.min(
      1,
      (studies[id] ?? 0) + 0.04 * f.tech.mining,
    ))
    if (progress === 1)
      record(
        w,
        'development',
        f.name + 'が' + bodyNames[id] + 'の鉱床探査を完了',
        [f.id],
        id,
      )
  }
}
