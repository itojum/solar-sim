import { afterEach, expect, it, vi } from 'vitest'
import { initialPolicy } from './policy'

afterEach(() => {
  vi.unstubAllGlobals()
})
it('runs through events by default and keeps the chosen stops', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
  })
  expect(initialPolicy()).toEqual({})
  values.set('solarPolicyV2', JSON.stringify({ war: 'stop' }))
  expect(initialPolicy()).toEqual({ war: 'stop' })
  values.set('solarPolicyV2', '{')
  expect(initialPolicy()).toEqual({})
})
