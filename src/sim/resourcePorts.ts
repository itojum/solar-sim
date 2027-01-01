import { orbitalRadius } from '../orbit/kepler'
import { baseIndex } from './baseIndex'
import { resources } from './core'
import { marketLimit } from './shortlist'
import type { Base, Goods, World } from './types'

type Range = { start: number; end: number }
type Directory = {
  ports: Base[]
  ranges: Map<string, Range>
  order: Map<Base, number>
  posting?: World['markets']
  leaders?: (Range | undefined)[]
}

// Membership is invalidated by baseIndex. Never cache a live balance, a
// blockade or an origin's export rights: those can change between orders.
const directories = new WeakMap<Base[], Directory>()

function directory(w: World) {
  const { all, byBody } = baseIndex(w)
  let index = directories.get(all)
  if (index) return index
  const ports: Base[] = []
  const ranges = new Map<string, Range>()
  const order = new Map<Base, number>()
  for (let i = 0; i < all.length; i++) order.set(all[i], i)
  const bodies = [...byBody.keys()].sort((a, b) => orbitalRadius(a) - orbitalRadius(b))
  for (const body of bodies) {
    const start = ports.length
    for (const b of byBody.get(body)!) if (b.kind !== 'station') ports.push(b)
    ranges.set(body, { start, end: ports.length })
  }
  index = { ports, ranges, order }
  directories.set(all, index)
  return index
}

// Published markets are replaced as a unit. The highest bid can only be
// useful outside the origin if it beats the local price.
function leaders(index: Directory, markets: NonNullable<World['markets']>) {
  if (index.posting === markets && index.leaders) return index.leaders
  index.posting = markets
  index.leaders = resources.map(r => {
    if (r === 'energy') return
    let best: Range | undefined
    let price = 0
    for (const [id, range] of index.ranges) {
      const m = markets[id]
      if (range.start === range.end || !m || m.demand[r] <= 0 || m.prices[r] <= price) continue
      best = range
      price = m.prices[r]
    }
    return best
  })
  return index.leaders
}

export function resourcePorts(w: World, origin: Base, period: number, available: readonly unknown[], local: Goods) {
  const index = directory(w)
  const { ports, ranges, order } = index
  const own = ranges.get(origin.bodyId)!
  const skip = own.end - own.start
  const count = ports.length - skip
  if (!count) return []
  const at = (i: number) => ports[i < own.start ? i : i + skip]
  const original = (a: Base, b: Base) => order.get(a)! - order.get(b)!
  if (count <= marketLimit) return Array.from({ length: count }, (_, i) => at(i)).sort(original)

  // A moving window of eight gives each port eight consecutive chances
  // to meet the independent distant-route survey schedule.
  const phase = period + Number(origin.id.slice(1))
  const selected = new Set<Base>()
  for (let i = 0; i < marketLimit / 2; i++) selected.add(at((phase + i) % count))
  if (w.markets) {
    const top = leaders(index, w.markets)
    for (let i = 0; i < top.length; i++) {
      const range = top[i]
      if (!available[i] || !range || range === own) continue
      const b = ports[range.start + phase % (range.end - range.start)]
      const r = resources[i]
      if (w.markets[b.bodyId].prices[r] > local[r]) selected.add(b)
    }
  }

  // Merge the two neighbouring runs. At most 16 distinct positions are
  // read even if the rotating window already contains the closest ports.
  const radius = orbitalRadius(origin.bodyId)
  let left = own.start - 1, right = own.end
  while (selected.size < marketLimit) {
    if (right === ports.length || (left >= 0 &&
        radius - orbitalRadius(ports[left].bodyId) <= orbitalRadius(ports[right].bodyId) - radius))
      selected.add(ports[left--])
    else selected.add(ports[right++])
  }
  return [...selected].sort(original)
}
