import { shipyardLevel } from './industry'
import { methodTech } from './methods'
import { missionWork, quoteYard } from './yardBusiness'
import { hasParts, takeParts } from './dockParts'
import { canBuild, yardCapacity } from './shipyard'
import { marketAccess } from './tradeAccess'
import type { Base, World, Faction } from './types'

// A specialised hull is built for a specific mission. Materials and the
// first available berth are committed before passengers leave the census.
// Plan the actual Lambert departure from the completion date.
export function readyDay(
  w: World,
  b: Base,
  f: Faction,
  kind: 'warship' | 'colony' | 'passenger',
  inspectOnly = false,
) {
  if (b.unmanned || (b.buildUntil ?? 0) > w.day) return
  const yard = inspectOnly ? shipyardLevel(b) : quoteYard(w, b)
  if (!yard) return
  const days = kind === 'warship' ? 240 : kind === 'colony' ? 120 : 45
  return (
    w.day +
    Math.ceil(
      days /
        (yard * (1 + 0.14 * (methodTech(b, '造船所', f).shipbuilding - 1))),
    )
  )
}
// The yard that builds a settlers' ship for this port: its own dock, or one of
// another town on the same body that has the parts and a free slip.
const settlerHull = 250
export function colonyYard(
  w: World,
  b: Base,
  f: Faction,
  retry?: { skip: Base; latest: number; mass: (yard: Base) => number },
) {
  const own = readyDay(w, b, f, 'colony')
  if (
    own &&
    b !== retry?.skip &&
    own <= (retry?.latest ?? Infinity) &&
    canBuild(b, retry?.mass(b) ?? settlerHull)
  )
    return { yard: b, ready: own }
  const open = (y: Base) => {
    const access = marketAccess(w, y.ownerId, b.ownerId)
    return access !== '全面禁輸' && access !== '経済制裁'
  }
  let best: { yard: Base; ready: number } | undefined
  if (!b.ring && b.kind !== 'station')
    for (const id in w.bases) {
      const y = w.bases[id]
      if (
        y === b ||
        y === retry?.skip ||
        y.bodyId !== b.bodyId ||
        y.ring ||
        y.blockade ||
        (!retry && !hasParts(y, settlerHull)) ||
        !open(y)
      )
        continue
      const ready = readyDay(w, y, w.factions[y.ownerId], 'colony')
      if (
        ready &&
        (y.shipOrders?.length ?? 0) < yardCapacity(y, w.day) &&
        ready < (best?.ready ?? Infinity) &&
        (!retry || (ready <= retry.latest && canBuild(y, retry.mass(y))))
      )
        best = { yard: y, ready }
    }
  return (
    best ??
    (!retry && own && (b.shipOrders?.length ?? 0) < yardCapacity(b, w.day)
      ? { yard: b, ready: own }
      : undefined)
  )
}
export function commission(
  b: Base,
  mass: number,
  ready: number,
  pay: () => boolean,
) {
  return canBuild(b, mass) && lay(b, mass, ready, pay)
}
// Liners are built one after another in the mission berth. A freighter on
// the other slip does not turn their customer away.
export function commissionLiner(
  b: Base,
  mass: number,
  ready: number,
  pay: () => boolean,
) {
  return mass > 0 && !!b.plant && hasParts(b, mass) && lay(b, mass, ready, pay)
}
function lay(b: Base, mass: number, ready: number, pay: () => boolean) {
  if (!pay()) return false
  takeParts(b, mass)
  missionWork(b, mass)
  b.buildUntil = ready
  return true
}
