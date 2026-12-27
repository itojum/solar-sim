import { START_DAY } from './core'
import type { Base, Faction } from './types'

// Never use the owner for a site's calendar: conquest must not produce a
// second closing. Leave day zero for shared markets and national accounts.
export function settlementDay(b: Base) {
  return 1 + (Number(b.id.slice(1)) % 29)
}

export function localClosing(b: Base, elapsed: number) {
  return elapsed >= 30 && elapsed % 30 === settlementDay(b)
}

// Monthly national turns already fall on different days. Stagger the month
// too, without accidentally locking a country out of its turn.
export function diplomaticInterval(day: number, f: Faction, homes: Base[]) {
  if (
    homes.some((b) => b.blockade || b.unrest > 42 || b.status === 'evacuating')
  )
    return 1
  return (Math.floor((day - START_DAY) / 30) + Number(f.id.slice(1))) % 6 === 0
    ? 6
    : 0
}
