import { expect, it } from 'vitest'
import {
  choose,
  createWorld,
  evidence,
  observe,
  report,
  step,
} from '../../scripts/probe214'
import { createWorld as regular, step as advance, coldWorld } from './index'
import { found } from './economy'
import { abandon } from './stability'
import type { Ship } from './types'
import { arrivals, expand } from './logistics'
import { fundSettlers } from './siteFixture'
import { material } from './materialId'
import { monthlyRepairBill } from './facilities'

function fixture() {
  const w = Object.assign(coldWorld(2026), {
    retry214: createWorld(2026, 'trial').retry214,
  })
  const b = found(w, w.factions.f0, 'colony', 'moon', '旧港', 8500)
  const s = {
    ownerId: 'f0',
    originId: 'b0',
    route: { to: 'moon' },
    id: 's100',
    passengers: 8500,
  } as Ship
  return { w, b, s, study: observe(w) }
}
it('keeps launch failures separate from withdrawals and only the last observed conditions', () => {
  const { w, b, s, study } = fixture()
  study.dispatch(s, 300)
  study.land(s)
  expect(report(w)).toMatchObject({
    failed: 1,
    withdrawals: 0,
    lostAboard: 8500,
  })
  expect(evidence(b).unknown).toBe(true)
  for (let i = 0; i < 20; i++) {
    s.id = 's' + i
    if (i) s.targetId = b.id
    study.dispatch(s, 400)
    study.land(s, b)
    w.day += 30
    b.stock.energy = 0
    study.evacuate(b, 8500)
    b.population = 0
    study.withdraw(b)
    study.withdraw(b)
  }
  expect(report(w)).toMatchObject({
    landed: 20,
    withdrawals: 20,
    again: 19,
    retryWithdrawal: 1,
    evacuated: 170000,
    days: 600,
    power: 20,
  })
  expect(Object.keys(w.retry214.previous)).toEqual([b.id])
  expect(Object.keys(w.retry214.rows)).toEqual(['f0|moon'])
  expect(w.retry214.flights).toEqual({})
  expect(w.retry214.active).toEqual({})
})
it('keeps the original manifest without evidence or a feasible quote for the same stores', () => {
  const { b } = fixture()
  b.grid!.tech = 2
  const last = evidence(b)
  const base = { price: 100, days: 840 }
  expect(choose(b, last, 1000, 1, () => base)).toBeUndefined()
  last.power = true
  expect(choose(b, last, 1000, 1, () => undefined)).toBeUndefined()
  expect(
    choose(b, last, 1000, 1, (p) =>
      p.fuel ? { price: 111, days: 840 } : base,
    ),
  ).toBeUndefined()
  expect(
    choose(b, last, 1000, 1, (p) => (p.fuel ? { price: 95, days: 600 } : base)),
  ).toBeUndefined()
  expect(
    choose(b, last, 1000, 1, (p) => (p.fuel ? { price: 110, days: 840 } : base))
      ?.fuel,
  ).toBeGreaterThan(0)
})
it('matches the installed plant and credits existing reactor inventory', () => {
  const { b } = fixture()
  const last = { ...evidence(b), power: true }
  const plan = () => choose(b, last, 1000, 1, () => ({ price: 1, days: 840 }))
  b.grid!.tech = 1
  expect(plan()).toBeUndefined()
  b.grid!.tech = 3
  b.plant!.stock[39] = 0
  b.grid!.nuclear = 0
  const rods = plan()!.core!
  expect(rods).toBeGreaterThan(0)
  b.plant!.stock[39] = rods / 2
  expect(plan()?.core).toBeCloseTo(rods / 2)
  b.grid!.nuclear = rods / 2
  expect(plan()).toBeUndefined()
  b.grid!.tech = 5
  expect(plan()?.water).toBeGreaterThan(0)
})
it('buys and carries the overhaul only once and preserves the in-flight plan on resume', () => {
  const { w, b, s, study } = fixture()
  const f = w.factions.f0,
    o = w.bases.b0
  b.stock.energy = 0
  b.grid!.tech = 3
  b.grid!.nuclear = 0
  b.plant!.stock[39] = 0
  b.damage = 0.8
  study.dispatch(s, 1e12)
  study.land(s, b)
  abandon(w, b, '退避')
  w.day += 800
  fundSettlers(f, o)
  const stock = o.plant!.stock
  stock[material] = 1e6
  stock[39] = 1e3
  const due = monthlyRepairBill(b, f)
  const before = f.settlementBill ?? 0
  for (
    let i = 0;
    i < 300 && !Object.values(w.ships).some((x) => x.kind === 'colony');
    i++
  )
    expand(w, f, [o, b])
  const ship = Object.values(w.ships).find((x) => x.kind === 'colony')!
  expect(ship.targetId).toBe(b.id)
  const flight = w.retry214.flights[ship.id]
  expect(flight.parts).toBeCloseTo(7 * due)
  expect(ship.core).toBeGreaterThan(0)
  expect(1e3 - stock[39]).toBeCloseTo(ship.core!)
  expect((f.settlementBill ?? 0) - before).toBeCloseTo(flight.bill)
  expect(1e6 - stock[material]).toBeCloseTo(ship.kit! + flight.parts + 7 * due)
  const existing = b.plant!.stock[material]
  ship.colonyChance = 1
  w.day = ship.route!.arrive
  const saved = JSON.parse(JSON.stringify(w))
  observe(saved)
  for (const x of [w, saved]) {
    arrivals(x)
    arrivals(x)
    const actualDue = monthlyRepairBill(
      { ...x.bases[b.id], damage: 0.8 },
      x.factions.f0,
    )
    expect(x.bases[b.id].damage).toBeCloseTo(
      Math.max(0, 0.8 - (0.01 * flight.parts) / actualDue),
    )
    expect(x.bases[b.id].plant.stock[material] - existing).toBeCloseTo(7 * due)
    expect(x.bases[b.id].grid.nuclear).toBeCloseTo(ship.core!)
    expect(report(x).reopened).toBe(1)
  }
  expect(JSON.parse(JSON.stringify(w))).toEqual(
    JSON.parse(JSON.stringify(saved)),
  )
})
it('leaves the control world unchanged and reattaches monitoring on resume', () => {
  const control = createWorld(0, 'base')
  const w = regular(0)
  const saved = JSON.parse(JSON.stringify(control))
  for (let i = 0; i < 30; i++) {
    step(control)
    step(saved)
    advance(w)
  }
  const { retry214, ...rest } = control
  expect(retry214.trial).toBe(false)
  expect(JSON.stringify(w) === JSON.stringify(rest)).toBe(true)
  expect(JSON.parse(JSON.stringify(control))).toEqual(
    JSON.parse(JSON.stringify(saved)),
  )
})
