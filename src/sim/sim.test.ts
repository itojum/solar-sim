import { found } from './economy'
import { declareWar, conflicts } from './politics'
import { arrivals } from './logistics'
import { describe, it, expect, vi } from 'vitest'
import {
  coldWorld,
  createWorld,
  step,
  intervene,
  stats,
  type Command,
  type World,
} from './index'

function advance(w: World, days: number) {
  for (let i = 0; i < days; i++) step(w)
}

describe('deterministic history', () => {
  it('creates and advances the same world from the same seed', async () => {
    // 試験用の複製（src/test/worlds.ts）を通さず、生成から2回計算する。
    const sim = await vi.importActual<typeof import('./index')>('./index')
    const [first, other] = [sim.createWorld(456), sim.createWorld(456)]
    expect(other).toEqual(first)
    expect(sim.createWorld(457)).not.toEqual(first)
    // 年をまたぐ進行は replay.test.ts で確かめる。
    advance(first, 90)
    advance(other, 90)
    expect(other).toEqual(first)
  })
  it('replays commands across a mid-campaign JSON round trip', () => {
    const first = createWorld(2026)
    // 開拓の進んだ世界での保存と再開は properties.test.ts、3年にわたる再開は
    // longRun.test.ts で確かめる。
    advance(first, 400)
    const saved: World = JSON.parse(JSON.stringify(first))
    const commands: Command[] = [
      { kind: 'migration', target: 'b0' },
      { kind: 'insight', target: 'f0', tech: 'life' },
      { kind: 'birth', target: 'f1', role: '提督' },
      { kind: 'accident', target: 'b1' },
      { kind: 'hostility', target: 'f2', other: 'f0' },
      { kind: 'flare' },
    ]
    for (const c of commands) {
      intervene(first, c)
      advance(first, 60)
    }
    for (const c of first.commands) {
      advance(saved, c.day! - saved.day)
      intervene(saved, c)
    }
    advance(saved, first.day - saved.day)
    advance(first, 360)
    advance(saved, 360)
    expect(first.chronicle.filter((e) => e.byPlayer)).toHaveLength(
      commands.length,
    )
    expect(JSON.parse(JSON.stringify(first))).toEqual(
      JSON.parse(JSON.stringify(saved)),
    )
  }, 180000)
  it('updates local seasons, damage, production and population independently', () => {
    const w = createWorld(2026)
    const b = w.bases.b0,
      initial = stats(w, b.ownerId)
    const initialTemp = b.weather.temp
    advance(w, 181)
    expect(b.weather.temp).toBeGreaterThan(initialTemp)
    expect(stats(w, b.ownerId)[1]).not.toBe(initial[1])
    const beforeAccident = b.damage
    intervene(w, { kind: 'accident', target: b.id })
    const damage = b.damage
    expect(damage).toBeCloseTo(
      Math.min(1, beforeAccident + (b.institutions?.safety ? 0.28 : 0.39)),
    )
    advance(w, 120)
    expect(b.damage).toBeLessThan(damage)
    const before = stats(w, b.ownerId)[0]
    intervene(w, { kind: 'plague', target: b.id })
    expect(stats(w, b.ownerId)[0]).toBeLessThan(before)
  })
})

// Successful occupations require a non-capital colony, sufficient military
// strength and a completed siege. Natural wars may end in withdrawal instead.
it('records blockade, capture and peace for a successful siege of a non-capital colony', () => {
  const w = coldWorld(2026),
    attacker = w.factions.f0,
    defender = w.factions.f1
  const target = found(w, defender, 'colony', 'moon', '月面港', 20000)
  declareWar(w, attacker, [w.bases.b0], target, '航路の支配権')
  const war = w.wars[0]
  expect(war).toBeDefined()
  const ship = w.ships[war.shipId]
  w.day = ship.route!.arrive
  arrivals(w)
  ship.strength = 1e4
  for (let i = 0; i < 12 && w.wars.length; i++) {
    w.day += 30
    conflicts(w)
  }
  expect(target.ownerId).toBe(attacker.id)
  expect(target.blockade).toBeUndefined()
  expect(
    w.chronicle
      .map((e) => e.kind)
      .filter((k) => ['war', 'blockade', 'capture', 'peace'].includes(k)),
  ).toEqual(['war', 'blockade', 'capture', 'peace'])
})
