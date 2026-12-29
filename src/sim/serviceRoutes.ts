import { remoteRate } from './businessOffice'
import { marketAccess } from './tradeAccess'
import type { Base, World } from './types'

// A propagation delay depends only on the bodies and date. Do not cache
// active sites, work availability or access policy across service markets.
type Session = {
  world: World
  day: number
  rates: Map<string, Map<string, number>>
}
let current: Session | undefined
export function withServiceRoutes(w: World, run: () => void) {
  const prior = current
  current = { world: w, day: w.day, rates: new Map() }
  try {
    run()
  } finally {
    current = prior
  }
}

export function serviceRoutes(sites: Base[], w?: World) {
  const countries = new Map<string, number>()
  const bodies = new Map<string, number>()
  const anchors: Base[] = []
  for (const b of sites) {
    if (!countries.has(b.ownerId)) countries.set(b.ownerId, countries.size)
    if (!bodies.has(b.bodyId)) {
      bodies.set(b.bodyId, bodies.size)
      anchors.push(b)
    }
  }
  const links = new Float64Array(countries.size ** 2 + bodies.size ** 2)
  if (!w) {
    links.fill(1)
    return { countries, bodies, links }
  }
  const rates =
    current?.world === w && current.day === w.day ? current.rates : undefined
  let i = 0
  for (const from of countries.keys())
    for (const to of countries.keys()) {
      const access = marketAccess(w, from, to)
      links[i++] = +(access !== '全面禁輸' && access !== '経済制裁')
    }
  // Remote calls are round trips. The two directions have identical delay.
  for (const [a, from] of anchors.entries()) {
    let row = rates?.get(from.bodyId)
    if (rates && !row) rates.set(from.bodyId, (row = new Map()))
    for (let b = 0; b < a; b++) {
      const to = anchors[b]
      const known =
        row?.get(to.bodyId) ?? rates?.get(to.bodyId)?.get(from.bodyId)
      const value = known ?? remoteRate(from, to, w.day)
      if (known === undefined) row?.set(to.bodyId, value)
      links[i + a * anchors.length + b] = links[i + b * anchors.length + a] =
        value
    }
    links[i + a * anchors.length + a] = 1
  }
  return { countries, bodies, links }
}
