import { expect, it } from 'vitest'
import { createWorld, step, intervene } from './index'
import { readyDay } from './missionYard'
import { yardCapacity } from './shipyard'
import { YEAR } from './core'
import { forces } from './occupationCatalog'
import { layOutWorld } from './shapes'
import {
  fleetConstraint,
  maintainFleet,
  orderWarship,
  fleetSummary,
} from './standingFleet'

it('建造資金と就役後の各期の支払余力を分ける', () => {
  const room = Array<number>(12).fill(3)
  expect(fleetConstraint(100, 80, room, 4)).toBe('維持費不足')
  expect(fleetConstraint(100, 80, room, 2)).toBeUndefined()
  expect(fleetConstraint(70, 80, room, 2)).toBe('建造費不足')
  room[11] = 1
  expect(fleetConstraint(100, 80, room, 2)).toBe('維持費不足')
})

// 設備があっても初期決算で造船所が休止することがある。
function workingPort(w: ReturnType<typeof createWorld>) {
  const b = Object.values(w.bases).find(
    (b) =>
      b.ownerId === 'f0' &&
      (b.shipOrders?.length ?? 0) < yardCapacity(b, w.day) &&
      readyDay(w, b, w.factions.f0, 'warship', true),
  )
  if (!b) throw Error('稼働中の米国の造船所が必要です')
  return b
}

function fixture() {
  const w = createWorld(2026, 'countries')
  for (let i = 0; i < 30; i++) step(w)
  const b = workingPort(w)
  const f = w.factions[b.ownerId]
  const budget = f.budget!
  budget.balance = budget.reserves = 1e10
  b.occupations!.employed[forces] = 1000
  return { w, b, f, budget }
}

it('発注時の資金・物資・軍務人員・船台を同時に検査し失敗時は引き落とさない', () => {
  const { w, b, budget } = fixture()
  const stock = { ...b.stock }
  const parts = [...b.dockParts!]
  budget.balance = 0
  expect(orderWarship(w, b, 10)).toBe('維持費不足')
  expect(budget.reserves).toBe(1e10)
  budget.balance = 1e10
  budget.reserves = 0
  expect(orderWarship(w, b, 10)).toBe('建造費不足')
  b.occupations!.employed[forces] = 0
  expect(orderWarship(w, b, 10)).toBe('人員不足')
  expect(b.stock).toEqual(stock)
  b.occupations!.employed[forces] = 1000
  budget.reserves = 1e10
  const warrant = b.plant!.warrant!
  warrant.arms = budget.reserves
  expect(orderWarship(w, b, 10)).toBe('建造費不足')
  warrant.arms = 0
  for (const port of Object.values(w.bases))
    if (port.ownerId === b.ownerId) port.stock.metal = 0.2 * port.reserves.metal
  expect(orderWarship(w, b, 10)).toBe('物資不足')
  expect(b.dockParts).toEqual(parts)
}, 60000)

it('船台と初月を前払いし、決算・保存をまたいで維持、予備役化、退役する', () => {
  const { w, b, f, budget } = fixture()
  expect(orderWarship(w, b, 10)).toBe('発注済み')
  const first = f.fleet!.bill
  expect(first).toBeGreaterThan(0)
  expect(budget.reserves).toBe(1e10 - first)
  expect(b.buildUntil).toBe(f.fleet!.hulls[0].ready)
  expect(orderWarship(w, b, 10)).toBe('船台不足')
  for (let i = 0; i < 30; i++) step(w)
  expect(f.budget!.fleetSpending).toBeCloseTo((first * YEAR) / 30)
  expect(f.fleet!.bill).toBe(0)
  const saved = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(saved)
  const owner = saved.factions[f.id]
  expect(owner.fleet).toEqual(f.fleet)
  const fleet = owner.fleet!
  const h = fleet.hulls[0]
  saved.bases[b.id].occupations!.employed[forces] = 1000
  owner.budget!.reserves = 1e10
  saved.day = h.ready
  maintainFleet(saved, owner)
  expect(h.state).toBe('現役')
  expect(fleet.bill).toBe(0)
  saved.day += 30
  maintainFleet(saved, owner)
  const paid = fleet.bill
  expect(paid).toBeGreaterThan(0)
  maintainFleet(saved, owner)
  expect(fleet.bill).toBe(paid)
  owner.budget!.reserves = 0
  const advance = () => {
    saved.day += 30
    maintainFleet(saved, owner)
  }
  advance()
  expect(h.state).toBe('稼働制限')
  advance()
  expect(h.state).toBe('予備役')
  expect(fleet.hulls).toHaveLength(1)
  advance()
  advance()
  advance()
  expect(fleet.hulls).toHaveLength(0)
  expect(fleet.retired).toBe(1)
}, 60000)

it('介入は母港と所有国を確認し、成功時だけ発注を記録する', () => {
  const w = createWorld(2026, 'countries')
  const order = { kind: 'orderWarship', target: 'b0', other: 'f0' } as const
  expect(intervene(w, order)).toContain('決算')
  for (let i = 0; i < 30; i++) step(w)
  const cmd = { ...order, target: workingPort(w).id }
  expect(intervene(w, { ...cmd, other: 'f1' })).toContain('所有国')
  expect(intervene(w, cmd)).toBeUndefined()
  const fleet = w.factions.f0.fleet!
  expect(fleetSummary(fleet).counts.建造中).toBe(1)
  expect(intervene(w, cmd)).toContain('船台不足')
  expect(w.commands).toEqual([{ ...cmd, day: w.day }])
}, 60000)
