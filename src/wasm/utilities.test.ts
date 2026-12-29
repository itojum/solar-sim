import { expect, it } from 'vitest'
import { coldWorld } from '../sim'
import { initializePlant } from '../sim/accounts'
import { rations } from '../sim/materialId'
import { testEngine } from '../test/wasm'
import { dailyBatch } from './utilities'

it('reads resident balances across deliveries, restored worlds and inactive shifts', () => {
  let w = coldWorld(2026)
  const first = w.bases.b0
  w.bases = { b0: first, b1: w.bases.b1 }
  initializePlant(w, first)
  first.plant!.stock[rations] = 12
  let plain = structuredClone(w)
  const live = testEngine().world!
  const batch = dailyBatch(live)!
  const control = dailyBatch(testEngine().world)!
  live.state.bind(w)
  for (let t = 1; t <= 7; t++) {
    if (t === 4) {
      w = JSON.parse(JSON.stringify(w))
      plain = JSON.parse(JSON.stringify(plain))
      live.state.bind(w)
    }
    for (const world of [w, plain]) {
      const b = world.bases.b0
      if (t === 2) {
        b.stock.food += 100
        b.balance.energy -= 2
        b.reserves.water += 100
      }
      if (t === 3) b.stock = { ...b.stock, water: 0 }
      if (t === 4 || t === 7) {
        b.stock.food = 0
        b.balance.food = -1e9
        b.plant!.stock[rations] = 12
      }
      if (t === 5) b.status = 'abandoned'
      if (t === 6) b.status = 'stable'
    }
    if (t === 3) live.state.bind(w)
    const b = w.bases.b0
    const address = live.state.resources(b.stock)
    expect(address).toBeGreaterThan(0)
    const bases = Object.values(w.bases)
    const reference = Object.values(plain.bases)
    if (t === 7) {
      bases.reverse()
      reference.reverse()
    }
    for (const [i, site] of bases.entries()) {
      const day = w.day + t
      control.prepare(reference, i, day)
      control.apply(reference[i], day)
      batch.prepare(bases, i, day)
      batch.apply(site, day)
    }
    expect(live.state.address(b.plant!.stock)).toBeGreaterThan(0)
    if (t === 4 || t === 7) expect(b.plant!.stock[rations]).toBe(0)
    expect(JSON.stringify(bases)).toBe(JSON.stringify(reference))
    expect(live.state.resources(b.stock)).toBe(address)
  }
})
