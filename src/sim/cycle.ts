import { engine } from '../wasm/engine'
import { cycleLedger } from './nationalWasm'
import { record } from './core'
import type { World } from './types'

export type Cycle = {
  flows: number[]
  averages: number[]
  level: 0 | 1 | 2
  peak: number
  day?: number
  recessions: number
  collapses: number
}
export function newCycle(): Cycle {
  return {
    flows: [],
    averages: [],
    level: 0,
    peak: 0,
    recessions: 0,
    collapses: 0,
  }
}
export function observeCycle(c: Cycle, real: number) {
  c.flows.push(real)
  if (c.flows.length < 12) return
  if (c.flows.length > 12) c.flows.shift()
  const mean = c.flows.reduce((a, b) => a + b, 0) / 12
  const peak = Math.max(mean, ...c.averages)
  c.averages.push(mean)
  if (c.averages.length > 60) c.averages.shift()
  if (c.level && mean >= c.peak) {
    c.level = 0
    c.peak = 0
    return '景気回復'
  }
  if (peak <= 0) return
  if (mean <= peak * 0.7 && c.level !== 2) {
    c.level = 2
    c.peak = Math.max(c.peak, peak)
    c.collapses++
    return '経済崩壊'
  }
  if (mean <= peak * 0.9 && !c.level) {
    c.level = 1
    c.peak = Math.max(c.peak, peak)
    c.recessions++
    return '不況'
  }
}
export function closeCycles(w: World) {
  const events = engine?.world && cycleLedger(w, engine.world)
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto || !f.accounts) continue
    let change = events?.get(id)
    if (!events) {
      const c = (f.cycle ??= newCycle())
      if (c.day === w.day) continue
      c.day = w.day
      change = observeCycle(c, f.accounts.real)
    }
    if (!change) continue
    const signs = [
      f.bank?.crisis ? '銀行危機' : '',
      w.wars.some((r) => r.attacker === id || r.defender === id)
        ? '交戦中'
        : '',
    ].filter(Boolean)
    record(
      w,
      'development',
      f.name +
        'の' +
        change +
        (signs.length ? '（同時期に' + signs.join('・') + '）' : ''),
      [id],
    )
  }
}
