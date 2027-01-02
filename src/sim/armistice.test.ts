import { it, expect } from 'vitest'
import { coldWorld, relationKey } from './index'
import { YEAR } from './core'
import { agreeArmistice, allowExpedition, influence } from './armistice'
import { openUnionLedger, restoreUnionLedger } from './unionLedger'
import type { World, War } from './types'

function setup() {
  const w = coldWorld(2026)
  for (const [i, code] of ['fr', 'de', 'it', 'es'].entries())
    w.factions['f' + i].countryId = code
  openUnionLedger(w)
  const b = w.bases.b1
  b.cityId = 'de-berlin'
  return { w, b }
}
it('欧州の局地戦は180日後に第三国が承認し、火星は域外', () => {
  const { w, b } = setup()
  expect(allowExpedition(w, 'f0', { ...b, bodyId: 'mars' })).toBe(true)
  expect(allowExpedition(w, 'f0', b)).toBe(false)
  w.day += 179
  expect(allowExpedition(w, 'f0', b)).toBe(false)
  expect(w.unionLedger!.mediations).toHaveLength(1)
  w.day++
  expect(allowExpedition(w, 'f0', b)).toBe(false)
  for (const id of ['f2', 'f3']) {
    w.relations[relationKey('f0', id)] = 20
    w.relations[relationKey('f1', id)] = -50
  }
  expect(allowExpedition(w, 'f0', b)).toBe(true)
})
it('火星の停戦は両国と火星だけを拘束し、復元後も満了日から解除する', () => {
  const { w, b } = setup()
  b.bodyId = 'mars'
  const war = {
    attacker: 'f0',
    defender: 'f1',
    started: w.day - 30,
    shipId: 's90',
    targetId: b.id,
  } as War
  agreeArmistice(w, war)
  agreeArmistice(w, war)
  const saved = JSON.parse(JSON.stringify(w)) as World
  restoreUnionLedger(saved)
  expect(
    saved.unionLedger!.unions.filter((u) => u.name.includes('停戦')),
  ).toHaveLength(1)
  expect(allowExpedition(saved, 'f0', b)).toBe(false)
  expect(
    allowExpedition(saved, 'f1', { ...b, ownerId: 'f0', kind: 'station' }),
  ).toBe(false)
  expect(allowExpedition(saved, 'f2', b)).toBe(true)
  expect(allowExpedition(saved, 'f0', { ...b, bodyId: 'moon' })).toBe(true)
  saved.day += 4 * YEAR
  expect(allowExpedition(saved, 'f0', b)).toBe(true)
})
it('調停中の脱退で30日の猶予を飛ばせない', () => {
  const { w, b } = setup()
  const u = w.unionLedger!.unions.find((u) => u.id === 'EU')!
  u.clauses = [{ ...u.clauses[0], name: '30日の調停' }]
  expect(allowExpedition(w, 'f0', b)).toBe(false)
  u.members[0].until = w.day
  expect(allowExpedition(w, 'f0', b)).toBe(false)
  w.day += 30
  expect(allowExpedition(w, 'f0', b)).toBe(true)
})
it('分母がない拠出は等分しGDPと人口の配点を守る', () => {
  const map = influence(
    ['a', 'b'],
    new Map([['a', 1]]),
    new Map([['b', 1]]),
    new Map(),
  )
  expect([...map.values()]).toEqual([55, 45])
})
