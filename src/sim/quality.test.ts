import { expect, it } from 'vitest'
import { layOutWorld } from './shapes'
import { createWorld, step } from './index'
import { consumerIndex } from './cpi'
import { blend, grade, captureInputs, produceGrade, realUnits } from './quality'

it('values installed production and intact imported lots separately from consumed inputs', () => {
  const w = createWorld(77)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0,
    p = b.plant!
  p.quality = undefined
  const reference = consumerIndex(b)
  p.stock[32] = 3
  b.equipment!.家庭用品工場.levels.automation = 5
  expect(grade(b, 32)).toBeGreaterThan(1)
  expect(consumerIndex(b)).toBe(reference)
  produceGrade(b, p, 32, 1)
  const q = grade(b, 32)
  const mixed = (3 + q) / 4
  expect(consumerIndex(b)).toBeLessThan(reference)
  captureInputs(p)
  blend(p, 32, 4, 4, 1)
  expect(Number(p.quality?.[32])).toBeCloseTo((mixed + 1) / 2)
  p.made[32] = 1
  p.inputs[32] = 0.5
  expect(realUnits(p, 32)).toBeCloseTo(q - 0.5 * mixed)
})
it('resumes the same investment books and lot grades across serialization', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 182; i++) step(w)
  const save = JSON.parse(JSON.stringify(w))
  layOutWorld(save) // As loading a save does.
  for (let i = 0; i < 95; i++) {
    step(w)
    step(save)
  }
  expect(w.factions.f0.bank).toBeDefined()
  expect(JSON.stringify(save)).toBe(JSON.stringify(w))
}, 30000)
