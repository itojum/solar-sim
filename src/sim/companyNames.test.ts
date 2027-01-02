import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { registerIdentity } from './companyNames'
import type { Company } from './companies'
import { localBrands } from '../data/companyNames'
import { regions } from '../data/regions'

it('names every city without consuming simulation randomness, including archived firms', () => {
  const w = coldWorld(2026),
    rng = w.rngState
  const all: Record<string, Company> = {}
  w.companies = all
  const b = w.bases.b0
  for (const region of Object.values(regions))
    for (const { name } of region.cities) {
      expect(localBrands[name]).toBeDefined()
      b.name = name
      for (let n = 0; n < 8; n++) {
        const id = 'co' + Object.keys(all).length
        const f = (all[id] = {
          id,
          home: b.id,
          country: b.ownerId,
          specialty: '電子部品工場',
          closed: n === 0 ? w.day : undefined,
        } as Company)
        registerIdentity(w, f)
        expect(f.identity?.city).toBe(name)
        expect(f.identity?.reading).toBeTruthy()
        expect(f.identity?.founder).toBeTruthy()
      }
    }
  expect(new Set(Object.values(all).map((f) => f.identity?.name)).size).toBe(
    Object.keys(all).length,
  )
  expect(w.rngState).toBe(rng)
})
