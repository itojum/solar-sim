import * as jobFields from './workplaceColumns'
import { baseIndex } from './baseIndex'
import { localTech } from './localTech'
import { environments } from '../data/environments'
import { record, resources } from './core'
import { shipyardLevel } from './industry'
import { workRate } from './construction'
import type { Base, Faction, World } from './types'

import { projects, type Project } from '../data/engineering'
export const landWait = '居住区の拡張・用地確保待ち'
export type Climate = {
  oxygen: number
  nitrogen: number
  water: number
  warming: number
}
export type Works = {
  installed: Record<Project, number>
  owner: string
  condition: number
  localControl: number
  ringSeats: number
  orbitalMW: number
  release?: number
  job?: Project
  done: number
  spent: number
  reason: string
  units: number
  transport: number
  power: number
  metal: number
}
type Bill = [number, number][]
// Local prices include freight from previous imports. Do not create a
// fictitious transfer, reserve a second cargo, or use undelivered inputs.
function pay(b: Base, bill: Bill, investment = false) {
  const p = b.plant!,
    s = b.businesses?.[b.facilities[2]?.type]
  let cost = 0
  for (const [id, quantity] of bill) {
    const keep = id < 5 ? 0.14 * b.reserves[resources[id]] : 0
    if (p.stock[id] < quantity + keep) return -1
    cost += quantity * (p.unitCost?.[id] ?? p.price[id])
  }
  if (
    !s ||
    jobFields.state(s) === '閉鎖' ||
    jobFields.state(s) === '休止' ||
    s.arrears ||
    s.reserves < cost
  )
    return -2
  s.reserves -= cost
  if (investment) p.privateOrders = (p.privateOrders ?? 0) + cost
  s.reinvested = (s.reinvested ?? 0) + cost
  for (const [id, quantity] of bill) {
    p.stock[id] -= quantity
    if (id < 5) b.stock[resources[id]] = p.stock[id]
    p.used[id] += quantity
    if (!investment) {
      p.inputs[id] += quantity
      p.inputLots?.push(2, id, quantity)
    }
  }
  return cost
}

// Monthly physical delivery of advanced alloys, buffer cells and reactor fuel.
// The radiator stays installed when service is missed, but usable area falls.
function serviceGrid(b: Base) {
  const g = b.grid!,
    p = b.plant!
  const n = Math.max(0.01, b.industry ?? 0.01)
  if (g.tech >= 3 && (g.tech < 5 || b.kind === 'city')) {
    const order = Math.min(
      p.stock[39],
      Math.max(0, b.normalEnergy * 0.0008 - g.nuclear),
    )
    // Transfer to the on-site reactor inventory. Cost is charged through
    // electricity production costs only as each fuel rod is consumed.
    if (order > 0) {
      p.stock[39] -= order
      p.used[39] += order
      p.inputs[39] += order
      p.inputLots?.push(2, 39, order)
      g.nuclear += order
    }
  }
  if (g.material < Math.min(g.tech, 4) && g.maintenance > 0.8) {
    const item = g.material === 1 ? 10 : g.material === 2 ? 16 : 9
    if (
      pay(
        b,
        [
          [item, 0.002 * n],
          [22, 0.001 * n],
          [2, 0.13 * n],
        ],
        true,
      ) >= 0
    )
      g.material++
  }
  const regular =
    g.material === 1 ||
    pay(b, [
      [1, 0.003 * n * g.material],
      [2, 0.012 * n * g.material],
      [22, 0.00005 * n],
    ]) >= 0
  g.maintenance = Math.max(
    0.32,
    Math.min(1, g.maintenance + (regular ? 0.04 : -0.01)) *
      (0.99 + 0.01 * (b.maintenancePaid ?? 1)),
  )
}

function next(b: Base, f: Faction, x: Works): Project | undefined {
  const t = localTech(b, f),
    m = x.installed,
    env = environments[b.bodyId]
  const ground =
    !b.ring &&
    b.kind === 'colony' &&
    env &&
    (env.medium === 'rock' || env.medium === 'ice')
  const orbital =
    t.energy >= 3 &&
    t.shipbuilding >= 3 &&
    Boolean(b.ring || b.facilities[5]?.level)
  if (ground && t.terraform >= 2 && m.dome < 1) return 'dome'
  if (orbital && m.orbit < 1) return 'orbit'
  if (ground && m.dome && t.terraform >= 4 && m.local < 1) return 'local'
  if (b.ring && orbital && t.life >= 4 && m.ring < 1) return 'ring'
  if (
    ground &&
    m.local &&
    t.terraform >= 5 &&
    env.gravity > 1 &&
    env.pressure < 1 &&
    m.global <= m.local
  )
    return 'global'
  if (
    orbital &&
    t.energy === 5 &&
    t.shipbuilding === 5 &&
    m.orbit >= 2 &&
    m.swarm < m.orbit &&
    (b.grid?.au ?? 9) < 2
  )
    return 'swarm'
  if (orbital && m.orbit < projects.orbit.max) return 'orbit'
  if (ground && t.terraform >= 2 && m.dome < projects.dome.max) return 'dome'
  if (ground && m.dome && t.terraform >= 4 && m.local < projects.local.max)
    return 'local'
  if (b.ring && orbital && t.life >= 4 && m.ring < projects.ring.max)
    return 'ring'
  if (
    ground &&
    m.local &&
    t.terraform >= 5 &&
    env.gravity > 1 &&
    env.pressure < 1 &&
    m.global < projects.global.max
  )
    return 'global'
  if (
    orbital &&
    m.orbit &&
    t.energy === 5 &&
    t.shipbuilding === 5 &&
    m.swarm < projects.swarm.max &&
    (b.grid?.au ?? 9) < 2
  )
    return 'swarm'
}

export const projectScale: Record<Project, number> = {
  dome: 1,
  local: 2,
  global: 5,
  orbit: 2,
  ring: 6,
  swarm: 10,
}
export function develop(w: World, b: Base, f: Faction) {
  if (!b.grid || !b.plant || b.status === 'abandoned') return
  serviceGrid(b)
  if (
    !b.works &&
    (b.unmanned ||
      b.kind === 'station' ||
      (b.kind === 'city'
        ? localTech(b, f).energy < 3 || localTech(b, f).shipbuilding < 3
        : localTech(b, f).terraform < 2 && localTech(b, f).energy < 3))
  )
    return
  const x: Works = (b.works ??= {
    owner: b.ownerId,
    condition: 1,
    localControl: 0,
    orbitalMW: 0,
    ringSeats: 0,
    installed: { dome: 0, local: 0, global: 0, orbit: 0, ring: 0, swarm: 0 },
    done: 0,
    spent: 0,
    reason: '計画を検討中',
    units: Math.max(0.05, Math.sqrt(b.industry ?? 1)),
    transport: 0,
    power: 0,
    metal: 0,
  })
  const m = x.installed,
    n = x.units
  if (x.owner !== b.ownerId) {
    x.owner = b.ownerId
    record(
      w,
      'development',
      b.name + 'の建設事業を承継',
      [b.ownerId, b.id],
      b.bodyId,
    )
  }
  const built =
    m.dome + m.local + 2 * m.global + 2 * m.orbit + 6 * m.ring + 10 * m.swarm
  if (built) {
    // Only the operable fraction receives upkeep. The disconnected part
    // still deteriorates, so a total outage cannot repair the installation.
    const connected = Math.max(0, 1 - b.damage)
    const maintenance = n * built * connected
    const paid =
      maintenance > 0 &&
      !b.blockade &&
      pay(b, [
        [1, 0.0008 * maintenance],
        [2, 0.003 * maintenance],
        [4, 0.0001 * maintenance],
      ]) >= 0
    x.condition = Math.min(
      1,
      Math.max(0, x.condition + (paid ? 0.016 * connected - 0.004 : -0.004)),
    )
  }
  const active = x.condition * (1 - b.damage)
  x.localControl = active * (m.dome * 0.19 + m.local * 0.72)
  x.orbitalMW = active * n * (m.orbit * 0.12 + m.swarm * 1.2)
  x.ringSeats = Math.floor(active * n * m.ring * 350)
  if (m.global) {
    const q = m.global * n * active
    x.release =
      q > 0 &&
      !b.blockade &&
      pay(b, [
        [2, 0.32 * q],
        [0, 0.03 * q],
        [5, 0.001 * q],
        [6, 0.002 * q],
      ]) >= 0
        ? q
        : 0
  }
  x.job ??= next(b, f, x)
  const job = x.job
  if (!job) {
    x.reason = '次期計画の技術・立地条件待ち'
    return
  }
  const def = projects[job]
  const remote = job === 'orbit' || job === 'ring' || job === 'swarm'
  if (
    (job === 'global' && localTech(b, f).terraform < 5) ||
    (job === 'local' && localTech(b, f).terraform < 4) ||
    (job === 'dome' && localTech(b, f).terraform < 2) ||
    (remote &&
      (localTech(b, f).shipbuilding < 3 || localTech(b, f).energy < 3)) ||
    (job === 'ring' && localTech(b, f).life < 4) ||
    (job === 'swarm' &&
      (localTech(b, f).shipbuilding < 5 || localTech(b, f).energy < 5))
  ) {
    x.reason = '失伝した設計技術の再取得待ち'
    return
  }
  if (
    b.blockade ||
    b.unmanned ||
    b.damage > 0.25 ||
    b.status === 'evacuating'
  ) {
    x.reason = '封鎖・退避・復旧待ち'
    return
  }
  if (
    !b.ring &&
    remote &&
    (!shipyardLevel(b) || (b.shipOrders?.length ?? 0) >= b.facilities[5].level)
  ) {
    x.reason = '軌道へ搬出する造船所が必要'
    return
  }
  if (!b.population || !b.academy?.engineers) {
    x.reason = '現地の技術者不足'
    return
  }
  if ((b.maintenancePaid ?? 1) < 0.85 || x.condition < 0.6) {
    x.reason = '既設設備の保守を優先'
    return
  }
  const surface = m.dome + 2 * m.local + 3 * m.global
  const area = 8 + 4 * (b.habitat?.level ?? 1) + Math.floor(Math.log2(1 + n))
  if (
    !remote &&
    surface + (job === 'global' ? 3 : job === 'local' ? 2 : 1) > area
  ) {
    x.reason = landWait
    return
  }
  const work = Math.min(
    workRate(b) * (b.construction ? 0.5 : 1),
    def.months - x.done,
  )
  const size = n * work * projectScale[job]
  // Siting and launch mass compete against the current physical inventory.
  const lift = remote
    ? size * (0.006 + 0.001 * environments[b.bodyId].gravity)
    : size * 0.002
  const bill: Bill = [
    [1, 0.04 * size],
    [2, 0.18 * size],
    [4, lift],
    [16, 0.0007 * size],
  ]
  if (remote) bill.push([23, 0.0003 * size])
  if (job === 'global' || job === 'local' || job === 'dome')
    bill.push([0, 0.04 * size], [5, 0.0004 * size], [6, 0.0007 * size])
  const paid = pay(b, bill, true)
  if (paid < 0) {
    x.reason =
      paid === -1 ? '建材・補給物資の入荷待ち' : '発電事業者の資金不足・休業'
    return
  }
  x.done += work
  x.spent += paid
  x.transport += lift
  x.power += 0.18 * size
  x.metal += 0.04 * size
  x.reason = '建設中'
  if (x.done + 1e-8 >= def.months) {
    m[job]++
    x.done = 0
    delete x.job
    x.reason = 'モジュール供用開始'
    record(
      w,
      'development',
      b.name + 'で' + def.name + ' 第' + m[job] + '区画が稼働',
      [b.ownerId, b.id],
      b.bodyId,
    )
  }
}

// Area-averaged increments above the original environment. One step per
// celestial body, then a copy to each site (including after JSON restore).
export function climateMonth(w: World) {
  const worlds: Record<string, Climate> = {}
  for (const id in w.bases) {
    const b = w.bases[id],
      x = b.works
    if (!x?.installed.global && !b.climate) continue
    const env = environments[b.bodyId]
    const c = (worlds[b.bodyId] ??= {
      ...(b.climate ?? { oxygen: 0, nitrogen: 0, water: 0, warming: 0 }),
    })
    if (
      !x?.installed.global ||
      b.status === 'abandoned' ||
      !b.plant ||
      b.blockade
    )
      continue
    const q = x.release ?? 0
    x.release = 0
    if (q <= 0) continue
    const gravity = env.gravity / 9.81
    c.oxygen += q * 0.001 * gravity * 1e-7
    c.nitrogen += q * 0.002 * gravity * 1e-7
    c.water += q * 0.03
    c.warming += q * 0.00003
  }
  for (const body in worlds) {
    const c = worlds[body],
      env = environments[body]
    const escape = Math.min(0.3, 0.00009 / Math.max(0.01, env.gravity))
    c.oxygen *= 1 - escape * 1.15
    c.nitrogen *= 1 - escape
    c.water *= 1 - escape * 1.6
    c.warming *= 0.999
    for (const b of baseIndex(w).byBody.get(body) ?? []) {
      if (!b.ring && b.kind === 'colony') b.climate = { ...c }
    }
  }
}
