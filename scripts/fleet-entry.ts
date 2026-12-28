// Offline observer. Never add a daily world scan to a worker.
import { step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { upgradeResearchSave } from '../src/sim/researchSave'
import { hasParts, rebuildMass } from '../src/sim/dockParts'
import { yardCapacity } from '../src/sim/shipyard'
import type { Save } from '../src/worker/types'

export function audit(save: Save, days: number) {
  const w = save.world
  layOutWorld(w)
  upgradeResearchSave(w, save.version)
  type Hull = { kind: string; ship?: string }
  const counts: Record<
    string,
    {
      opening: number
      added: number
      lost: number
      removed: number
      closing: number
    }
  > = {}
  const last: Record<string, unknown> = {}
  const sites: Record<
    string,
    {
      paired: number
      reviews: number
      stocked: number
      staffed: number
      electronics: number
      delivered: number
      firstLaunch?: number
      firstRestart?: number
      fuelEmpty: number
      foodEmpty: number
    }
  > = {}
  const closed = new Set<string>()
  let prior = new Map<string, Hull>()
  const previousTargets = new Map<string, string>()
  const start = w.day
  for (let day = 0; day <= days; day++) {
    const before = w.chronicle.length
    if (day) step(w)
    const current = new Map<string, Hull>()
    const add = (key: string, kind: string, ship?: string) => {
      if (current.has(key)) throw Error('船体IDの重複 ' + key)
      current.set(key, { kind, ship })
      const row = (counts[kind] ??= {
        opening: 0,
        added: 0,
        lost: 0,
        removed: 0,
        closing: 0,
      })
      if (!day) row.opening++
      else if (!prior.has(key)) row.added++
      if (day === days) row.closing++
    }
    const eventLoss = new Set<string>()
    for (let i = before; i < w.chronicle.length; i++) {
      const e = w.chronicle[i]
      if (e.kind === 'crisis' && /遭難|移民船と物資を喪失/.test(e.text))
        for (const id of e.actors) eventLoss.add(id)
    }
    for (const b of Object.values(w.bases)) {
      for (const h of b.parked ?? []) add(h.hullId, 'freighter')
      for (const o of b.shipOrders ?? [])
        if (o.service) add(o.hull.hullId, 'freighter')
      const yard = b.businesses?.造船所
      if (b.yardActivity?.quoted === w.day || b.dispatchHold?.day === w.day)
        last[b.id] = {
          day: w.day,
          name: b.name,
          quote: b.yardActivity?.quoted,
          hold:
            b.dispatchHold?.day === w.day ? b.dispatchHold.reason : undefined,
          state: yard?.state,
          workers: yard?.workers,
          profit: yard?.profit,
          parts: !!b.plant && hasParts(b, rebuildMass),
          slips: yardCapacity(b, w.day),
          queue: b.shipOrders?.length ?? 0,
          maintenance: b.maintenancePaid,
          tech: w.factions[b.ownerId].tech.shipbuilding,
          cash: yard?.reserves,
          fuel: b.stock.fuel,
        }
      if (
        (b.bodyId !== 'moon' && b.bodyId !== 'mars') ||
        b.status === 'abandoned' ||
        !b.plant
      )
        continue
      const s = (sites[b.id] ??= {
        paired: 0,
        reviews: 0,
        stocked: 0,
        staffed: 0,
        electronics: 0,
        delivered: 0,
        fuelEmpty: 0,
        foodEmpty: 0,
      })
      if (day && w.accountsDay === w.day) {
        s.reviews++
        if (b.plant.stock[9] > 0 && b.plant.stock[18] > 0) s.paired++
        if (hasParts(b, rebuildMass)) s.stocked++
        if (yard?.workers) s.staffed++
        s.electronics += b.plant.made[24]
        if (!b.stock.fuel) s.fuelEmpty++
        if (!b.stock.food && !b.plant.stock[31]) s.foodEmpty++
      }
      if (yard?.state === '閉鎖') closed.add(b.id)
      if (day && !s.firstRestart && yard?.state === '稼働' && closed.has(b.id))
        s.firstRestart = w.day
    }
    for (const s of Object.values(w.ships)) {
      const hull = s.freighter?.hullId ?? s.delivery?.hull.hullId
      add(
        hull ?? s.id,
        hull
          ? 'freighter'
          : s.evacuation
            ? 'evacuation'
            : s.travel
              ? 'passenger'
              : s.kind,
        s.id,
      )
      const row = sites[s.originId!]
      if (row && s.freighter?.leg === 'outbound' && s.route?.depart === w.day)
        row.firstLaunch ??= w.day
    }
    for (const h of w.freightHistory ?? []) {
      if (h.day !== w.day) continue
      if (!h.arrived) eventLoss.add(h.id)
      else if (h.received && prior.get(h.hullId ?? h.id)?.ship === h.id) {
        const dest = previousTargets.get(h.id)
        if (dest && sites[dest]) sites[dest].delivered++
      }
    }
    previousTargets.clear()
    for (const s of Object.values(w.ships))
      if (s.targetId) previousTargets.set(s.id, s.targetId)
    for (const [id, h] of prior)
      if (!current.has(id)) {
        if (h.ship && eventLoss.has(h.ship)) counts[h.kind].lost++
        else counts[h.kind].removed++
      }
    prior = current
  }
  for (const c of Object.values(counts))
    if (c.opening + c.added - c.removed - c.lost !== c.closing)
      throw Error('船舶残高が不一致')
  return { start, end: w.day, counts, sites, last }
}
