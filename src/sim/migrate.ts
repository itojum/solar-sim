import { endMigration } from './movementHistory'
import { cancelOrders } from './recall'
import { invalidateBases } from './baseIndex'
import { equipColony } from './localTech'
import { onboard, releaseFuel } from './depot'
import { landSkills } from './labs'
import { isRouteSafe, plan, solarExclusionAU } from '../orbit'
import { dvLimit, record, baseline, techs } from './core'
import { revive } from './stability'
import { initStability } from './stability'
import { solveRoute, position, velocity, type Route } from '../orbit'
import { bodyNames, empty, resources, START_DAY } from './core'
import { mined, openDeposits, surveyDeposits } from './ore'
import { refresh } from './economy'
import { weather } from './weather'
import { kiln, registerFactories, facilityName } from './factories'
import { convertStores, materialUnits } from './building'
import { design } from './industrialPolicy'
import { rations } from './materialId'
import { foodUse, storeDays } from './spoilage'
import type { World } from './types'

// Preserve IDs, inventories, ownership, founding dates and passengers. Each
// preferred moon has enough sites for every legacy claim in its parent system.
const preferred: Record<string, string> = {
  jupiter: 'ganymede',
  saturn: 'titan',
  uranus: 'titania',
  neptune: 'triton',
}
const destination = (id: string) => preferred[id] ?? id

function migrateRoute(old: Route) {
  const from = destination(old.from)
  const to = destination(old.to)
  if (from === old.from && to === old.to) return old
  if (from === to)
    return {
      ...old,
      from,
      to,
      r1: position(from, old.depart),
      v1: velocity(from, old.depart),
    }
  // Refit the original transfer at the moon's endpoints. As in the route
  // planner, move the arrival date forward in case of degenerate geometry.
  for (
    let days = old.arrive - old.depart;
    days <= old.arrive - old.depart + 12;
    days++
  ) {
    const r = solveRoute(from, to, old.depart, days)
    if (r) return r
  }
  // Preserve the old physical trajectory in the exceptional case where no
  // solution is available. The local approach is implicit at arrival.
  return { ...old, from, to }
}

// Older colonies built straight from raw goods. Those without a kiln turn part
// of their stores into material of equal value once, and build one from it.
export function equipKilns(w: World) {
  if (w.kits) return
  w.kits = true
  for (const b of Object.values(w.bases)) {
    if (b.kind !== 'colony' || b.status === 'abandoned' || !b.plant) continue
    registerFactories(b, w.factions[b.ownerId])
    if (!b.factories!.includes(kiln))
      b.kit = convertStores(b, 1.03 * materialUnits(design(b, kiln).cost))
  }
}

// Early versions let nations settle on the giant planets themselves. A
// habitat in orbit around one is legitimate and stays where it is.
function claimsGiant(w: World) {
  return (
    Object.values(w.bases).some((b) => preferred[b.bodyId] && !b.ring) ||
    Object.values(w.ships).some(
      (s) => s.kind === 'colony' && !s.ring && s.route && preferred[s.route.to],
    )
  )
}

// Exports without a local maker were never cleared. Decades of them would
// come in as one month's sales, so the old count is dropped once.
export function dropUnpaidExports(w: World) {
  if (w.exportsPaid) return
  w.exportsPaid = true
  for (const b of Object.values(w.bases)) {
    const shipped = b.enterpriseStock?.shipped
    if (!shipped) continue
    for (let i = 0; i < shipped.length; i++) {
      const maker = b.businesses?.[facilityName(b, i) ?? '']
      if (!maker || maker.state === '閉鎖') shipped[i] = 0
    }
  }
}

// Makers used to write their goods off when a ship left. Give the cargoes that
// are still under way back to them. Their cost has been charged already.
export function bookCargoes(w: World) {
  if (w.cargoBooks) return
  w.cargoBooks = true
  const enter = (id: string | undefined, i: number, quantity: number) => {
    const b = w.bases[id ?? '']
    const s = b?.enterpriseStock
    if (!s || !(quantity > 0)) return
    s.aboard ??= Array(40).fill(0)
    s.transit ??= Array(40).fill(0)
    s.transitValue ??= Array(40).fill(0)
    s.aboard![i] += quantity
    const maker = b.businesses?.[facilityName(b, i) ?? '']
    if (maker && maker.state !== '閉鎖') s.transit![i] += quantity
  }
  for (const s of Object.values(w.ships)) {
    if (s.contract) enter(s.originId, s.contract.item, s.contract.quantity)
    if (s.quote)
      enter(s.originId, resources.indexOf(s.quote.resource), s.quote.quantity)
    for (const p of s.parcels ?? [])
      enter(s.originId, p.contract.item, p.contract.quantity)
  }
}

// Older worlds held up to three years of food that never spoiled. Keep the
// wanted store fresh: more would be a glut that cuts prices and harvests for
// years. Outside the cities the rest becomes preserved food.
export function stockPantries(w: World) {
  if (w.pantries) return
  w.pantries = true
  for (const b of Object.values(w.bases)) {
    if (b.unmanned || b.status === 'abandoned' || !b.plant) continue
    const old = b.stock.food
    const fresh = Math.min(old, Math.max(1, foodUse(b) * storeDays(b)))
    if (!(old > fresh)) continue
    b.stock.food = b.plant.stock[3] = fresh
    if (b.kind !== 'city') b.plant.stock[rations] += old - fresh
    // No loss for the farms, which did nothing wrong.
    const ledger = b.enterpriseStock
    if (ledger) {
      ledger.quantity[3] *= fresh / old
      ledger.value[3] *= fresh / old
    }
  }
}

// Older saves kept no record of mining. Assume that every body has been worked at
// today's rate since its first settlement, or since 2026 on the Earth.
export function estimateDeposits(w: World) {
  if (w.extraction) return
  const books = (w.extraction = openDeposits()!)
  const since: Record<string, number> = {}
  for (const b of Object.values(w.bases))
    if (b.bodyId !== 'earth')
      since[b.bodyId] = Math.min(since[b.bodyId] ?? w.day, b.founded)
  for (const b of Object.values(w.bases)) {
    if (!b.plant || b.deposit || b.ring || b.kind === 'station') continue
    const row = (books[b.bodyId] ??= Array<number>(15).fill(0))
    const months = (w.day - (since[b.bodyId] ?? START_DAY)) / 30
    for (const i of mined) row[i] += b.plant.made[i] * Math.max(0, months)
  }
  surveyDeposits(w)
}

export function migrateSettlements(w: World) {
  const changed = new Set<string>()
  const legacy = claimsGiant(w)
  for (const f of Object.values(w.factions)) {
    // Keep ongoing projects and progress from the regional preview.
    if (f.knowledge?.reason?.startsWith('地域重点・'))
      f.knowledge.reason = f.knowledge.reason.slice('地域重点・'.length)
    if (techs.some((t) => !f.tech[t])) {
      f.tech = { ...baseline(), ...f.tech }
      changed.add(f.id)
    }
  }
  for (const b of Object.values(w.bases)) {
    if (b.kind === 'colony' && !b.local) {
      // Legacy sites retain commissioned machines. Only upgrades need local training.
      equipColony(b, w.factions[b.ownerId].tech)
    }
    if (
      changed.has(b.ownerId) ||
      b.industry === undefined ||
      (!b.localLimits &&
        !b.unmanned &&
        b.kind !== 'station' &&
        !preferred[b.bodyId])
    )
      refresh(b, w.factions[b.ownerId])
    if (b.kind === 'colony' && b.status === undefined) {
      initStability(w, b)
      refresh(b, w.factions[b.ownerId])
    }
    const moon = b.ring ? undefined : preferred[b.bodyId]
    if (!moon) continue
    const old = bodyNames[b.bodyId]
    b.bodyId = moon
    invalidateBases(w)
    b.name = b.name.includes(old)
      ? b.name.replaceAll(old, bodyNames[moon])
      : bodyNames[moon] + '・' + b.name
    refresh(b, w.factions[b.ownerId])
    const { damage, climateSeed } = b
    weather(b, w.day)
    b.damage = damage
    b.climateSeed = climateSeed
  }
  if (!legacy) return
  for (const s of Object.values(w.ships)) {
    s.bodyId = destination(s.bodyId)
    if (s.route) {
      const updated = migrateRoute(s.route)
      if (updated !== s.route) {
        s.dvLeft = Math.max(0, s.dvLeft + s.route.dv - updated.dv)
        s.route = updated
      }
    }
  }
  for (const [pair, shipment] of Object.entries(w.flows)) {
    const updated = pair.split('|').map(destination).join('|')
    if (updated === pair) continue
    const total = (w.flows[updated] ??= empty())
    for (const r of resources) total[r] += shipment[r]
    delete w.flows[pair]
  }
  for (const event of w.chronicle) {
    if (!event.bodyId || !preferred[event.bodyId]) continue
    const moon = preferred[event.bodyId]
    event.text = event.text.replaceAll(bodyNames[event.bodyId], bodyNames[moon])
    event.bodyId = moon
  }
}

// Preserve already launched trajectories in legacy saves. Future departures
// must clear the same exclusion zone as newly planned journeys.
export function renewBookings(w: World, savedLimit?: number) {
  if (savedLimit === solarExclusionAU) return
  for (const s of Object.values(w.ships)) {
    const owner = w.factions[s.ownerId]
    const f = onboard(owner, s.engine)
    const route = s.route
    if (route && route.depart > w.day && !isRouteSafe(route)) {
      const replacement = plan(route.from, route.to, w.day, dvLimit(f))
      if (replacement) {
        s.route = replacement
        s.dvLeft = dvLimit(f) - replacement.dv
        delete s.checkedLeg
        delete s.risk
        delete s.failureDay
        record(
          w,
          'development',
          s.name + 'の出航予定を太陽から離れた航路に変更',
          [s.ownerId, s.id],
          route.from,
        )
      } else {
        const origin = s.originId
          ? w.bases[s.originId]
          : Object.values(w.bases).find(
              (b) => b.ownerId === s.ownerId && b.bodyId === route.from,
            )
        const port = origin ?? w.bases[owner.capitalId]
        if (s.passengers && port.status === 'abandoned') revive(w, port)
        endMigration(w, s, port)
        port.population += s.passengers
        landSkills(w, port, s)
        refresh(port, w.factions[port.ownerId])
        for (const r of resources)
          port.stock[r] = Math.min(port.reserves[r], port.stock[r] + s.cargo[r])
        const war = w.wars.find((x) => x.shipId === s.id)
        if (war) {
          w.wars = w.wars.filter((x) => x !== war)
          record(
            w,
            'peace',
            owner.name + 'が遠征計画を取りやめ停戦',
            [war.attacker, war.defender],
            route.from,
          )
        }
        cancelOrders(w, s, port)
        releaseFuel(w, s)
        delete w.ships[s.id]
        record(
          w,
          'crisis',
          s.name + 'は太陽を避ける航路を確保できず運休',
          [s.ownerId, port.id],
          route.from,
        )
        continue
      }
    }
    const back = s.returnRoute
    const turnaround = s.freighter ? 1 : 14
    if (
      back &&
      (!isRouteSafe(back) ||
        (s.route && s.route.arrive + turnaround > back.depart))
    ) {
      const earliest = s.route
        ? s.route.arrive + turnaround
        : Math.max(w.day, s.stayUntil ?? w.day)
      s.returnRoute =
        plan(back.from, back.to, earliest, dvLimit(f)) ?? undefined
      if (s.stayUntil !== undefined)
        s.stayUntil = s.returnRoute?.depart ?? earliest
    }
  }
}
