import { baseIndex } from './baseIndex'
import { START_DAY } from './core'
import { marketLimit, shortlist } from './shortlist'
import type { Base, World } from './types'

// A source body occupies one contiguous interval. Skip even a very large
// home market without inspecting its cities on each national planning day.
type Directory = {
  ports: Base[]
  ranges: Map<string, [number, number]>
  order: Map<Base, number>
}
const directories = new WeakMap<Base[], Directory>()
const surveyLimit = 2 * marketLimit

export function remoteSettlements(w: World, body: string, country: string) {
  const { all, byBody } = baseIndex(w)
  let directory = directories.get(all)
  if (!directory) {
    const ports: Base[] = []
    const ranges = new Map<string, [number, number]>()
    const order = new Map<Base, number>()
    for (let i = 0; i < all.length; i++) order.set(all[i], i)
    for (const [id, sites] of byBody) {
      const start = ports.length
      for (const b of sites)
        if (b.kind !== 'station' && !b.unmanned) ports.push(b)
      ranges.set(id, [start, ports.length])
    }
    directory = { ports, ranges, order }
    directories.set(all, directory)
  }
  const { ports, ranges, order } = directory
  const [start, end] = ranges.get(body)!
  const count = ports.length - (end - start)
  const phase = Math.floor((w.day - START_DAY) / 30) + (Number(country.slice(1)) || 0)
  const result: Base[] = []
  for (let i = 0; i < Math.min(count, surveyLimit); i++) {
    const slot = count <= surveyLimit ? i : (phase + i) % count
    result.push(ports[slot < start ? slot : slot + end - start])
  }
  return result.sort((a, b) => order.get(a)! - order.get(b)!)
}

export type Host = {
  b: Base
  appeal: number
  free: number
  intake: number
  access: number
}

// Rank once for all ports on a body, before the first booking. Shortlists
// contain references to the shared, mutable intake and housing ledger.
export function rankHosts(hosts: Host[], retain?: string[]) {
  if (hosts.length <= marketLimit / 2) {
    if (retain) for (const h of hosts) retain.push(h.b.id)
    return
  }
  if (hosts.length <= marketLimit && !retain) return
  const capacity = (h: Host) => Math.min(h.free, h.intake) * h.access
  const ranked = hosts.slice().sort((a, b) =>
    capacity(b) - capacity(a) || b.appeal - a.appeal)
  if (retain) {
    // Preserve settlement order for ties when the next booking rechecks
    // only the leaders. Never persist mutable capacity or admission data.
    const leaders = new Set(ranked.slice(0, marketLimit / 2))
    for (const h of hosts) if (leaders.has(h)) retain.push(h.b.id)
  }
  if (hosts.length <= marketLimit) return
  const order = new Map(hosts.map((h, i) => [h, i]))
  return (day: number, port: string) =>
    shortlist(ranked, day, port).sort((a, b) => order.get(a)! - order.get(b)!)
}
