import { expect, it } from 'vitest'
import { createWorld } from './index'
import { manualShift, recruit } from './labor'
import { laborEfficiency } from './staffingFactor'
import { layOutWorld } from './shapes'

it('uses available crews only when the alternative wins and keeps the installed blueprint', () => {
  const w = createWorld(168),
    b = w.bases.b0,
    x = b.businesses!.農場
  const a = b.academy!
  b.equipment!.農場.levels.automation = 5
  a.engineers = 0
  x.state = '稼働'
  b.plant!.stock[3] = 0
  expect(manualShift(b, '農場', x, 5)).toBe(true)
  recruit(b, 5)
  expect(x.manualShift).toBe(true)
  expect(b.equipment!.農場.levels.automation).toBe(5)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  expect(copy.bases.b0.businesses.農場.manualShift).toBe(true)
  expect(laborEfficiency(copy.bases.b0, '農場')).toBe(
    laborEfficiency(b, '農場'),
  )
  a.engineers = 1e7
  a.skilled = 1e7
  expect(manualShift(b, '農場', x, 5)).toBe(false)
  a.engineers = 0
  a.skilled = 0
  expect(manualShift(b, '農場', x, 5)).toBe(false)
})
