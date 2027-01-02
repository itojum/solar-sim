import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { layOutWorld } from './shapes'
import { intervene } from './commands'

it('地球25か国で年度末直前の保存から共通教育の判定を再現する', () => {
  const w = createWorld(2026, 'countries')
  const id = Object.values(w.factions).find((f) => f.countryId === 'sa')!.id
  intervene(w, { kind: 'stopCommonEducation', target: id })
  for (let i = 0; i < 359; i++) step(w)
  const restored = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(restored)
  step(w)
  step(restored)
  expect(w.culturalEvolution?.day).toBe(w.day)
  expect(w.commonEducation?.[id]).toBeUndefined()
  expect(restored.educationOptOut?.[id]).toBe(true)
  expect(restored.commonEducation).toEqual(w.commonEducation)
  expect(restored.culturalEvolution).toEqual(w.culturalEvolution)
  for (const b of Object.values(w.bases)) {
    expect(restored.bases[b.id].cultures).toEqual(b.cultures)
  }
}, 60000)
