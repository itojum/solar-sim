import { afterEach, expect, it, vi } from 'vitest'
import { initialPolicy } from './policy'

afterEach(() => {
  vi.unstubAllGlobals()
})
it('runs through events by default and migrates previous stops once', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
  })
  expect(initialPolicy()).toEqual({})
  values.set(
    'solarPolicy',
    JSON.stringify({ war: 'stop', independence: 'stop', crisis: 'slow' }),
  )
  expect(initialPolicy()).toEqual({ crisis: 'slow' })
  values.set('solarPolicyV2', JSON.stringify({ war: 'stop' }))
  expect(initialPolicy()).toEqual({ war: 'stop' })
})
