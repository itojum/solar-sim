import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { registerIdentity, restoreIdentities } from './companyNames'
import type { Company } from './companies'
import { localBrands } from '../data/companyNames'
import { regions } from '../data/regions'

it('names every city without consuming simulation randomness, including archived firms on load', () => {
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
  const previous = structuredClone(w)
  restoreIdentities(previous)
  expect(previous.companies).toEqual(w.companies)
})
it('migrates old worlds deterministically, retaining the founder after a city rename', () => {
  const w = coldWorld(1)
  w.bases.b0.name = '大阪'
  w.companies = {
    co0: {
      home: 'b0',
      id: 'co0',
      specialty: '半導体工場',
      country: 'f0',
    } as Company,
  }
  const copy = structuredClone(w)
  restoreIdentities(w)
  restoreIdentities(copy)
  expect(copy.companies).toEqual(w.companies)
  expect(w.companies.co0.identity?.name).toMatch(/電機$/)
  w.bases.b0.name = 'パリ'
  restoreIdentities(w)
  expect(copy.companies).toEqual(w.companies)
})
