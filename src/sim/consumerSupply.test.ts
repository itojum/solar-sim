import { expect, it } from 'vitest'
import { domestic, normal, products } from './products'
it('provides upstream capacity without increasing subsistence demand', () => {
  expect([domestic[30], domestic[32]]).toEqual([0.08, 0.08])
  expect(normal[30]).toBeGreaterThanOrEqual(1.7 * domestic[30])
  expect(normal[32]).toBeGreaterThanOrEqual(1.55 * domestic[32])
  const cloth = products[30].recipe.find(([i]) => i === 29)!
  expect(normal[29]).toBeGreaterThanOrEqual(normal[30] * cloth[1])
})
