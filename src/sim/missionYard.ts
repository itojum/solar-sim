import { methodTech } from './methods'
import { missionWork, quoteYard } from './yardBusiness'
import { takeParts } from './dockParts'
import { canBuild } from './shipyard'
import type { Base, World, Faction } from './types'

// A specialised hull is built for a specific mission. Materials and the
// first available berth are committed before passengers leave the census.
// Plan the actual Lambert departure from the completion date.
export function readyDay(
  w: World,
  b: Base,
  f: Faction,
  kind: 'warship' | 'colony' | 'passenger',
) {
  if (b.unmanned || (b.buildUntil ?? 0) > w.day) return
  const yard = quoteYard(w, b)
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
export function commission(
  b: Base,
  mass: number,
  ready: number,
  pay: () => boolean,
) {
  if (!canBuild(b, mass) || !pay()) return false
  takeParts(b, mass)
  missionWork(b, mass)
  b.buildUntil = ready
  return true
}
