import { baseIndex, onSurface, regionKey } from './baseIndex'
import { resources } from './core'
import type { Base, World } from './types'

// A site's stock is a share of the regional store. Never persist a second
// running balance. Daily consumption, arrivals and changes of owner are live.
export function surfaceStores(w: World, owner: string, body: string) {
  const sites = baseIndex(w).byRegion.get(regionKey(owner, body))
  return sites?.filter((b) => onSurface(b) && b.status !== 'abandoned') ?? []
}

export function onHand(sites: readonly Base[], i: number) {
  let total = 0
  for (const b of sites) {
    total +=
      i < resources.length ? b.stock[resources[i]] : (b.plant?.stock[i] ?? 0)
  }
  return total
}
