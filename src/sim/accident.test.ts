import { expect, it } from 'vitest'
import { createWorld, intervene } from './index'

it('never repairs a closed yard by accident', () => {
  const w = createWorld(1),
    b = w.bases.b0
  const yard = b.facilities[5]
  yard.level = 0
  const energy = b.stock.energy
  for (let i = 0; i < 30; i++) intervene(w, { kind: 'accident', target: b.id })
  expect(yard.level).toBe(0)
  expect(w.commands).toHaveLength(30)
  expect(b.stock.energy).toBeLessThan(energy)
  expect(b.facilities.slice(0, 5).every((site) => site.level >= 1)).toBe(true)
})
