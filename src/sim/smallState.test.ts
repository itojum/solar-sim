import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { creditMonth, openBank } from './credit'
import { fundAcademies } from './labs'
import { researchCapacity } from './technology'
import { dissolveStates, dependency } from './sovereignty'
import { deployment } from './logistics'
import { START_DAY } from './core'

it('keeps residents sovereign during contraction and restores training on regrowth', () => {
  const w = coldWorld(168),
    a = w.factions.f1,
    home = w.bases[a.capitalId]
  const homes = Object.values(w.bases).filter((b) => b.ownerId === a.id)
  for (const b of homes) b.population = 0
  home.population = 276
  dissolveStates(w)
  expect(a.mergedInto).toBeUndefined()
  expect(deployment(w, a, homes, 'moon')).toBeUndefined()
  expect(dependency(w, a.id, 'f0').reason).not.toBe('両国に居住者が必要')
  fundAcademies(w)
  const small = researchCapacity(a, homes).head
  expect(small).toBeLessThanOrEqual(276)
  home.population = 0
  fundAcademies(w)
  expect(researchCapacity(a, homes).head).toBe(0)
  expect(dependency(w, a.id, 'f0').reason).toBe('両国に居住者が必要')
  home.population = 100000
  fundAcademies(w)
  expect(researchCapacity(a, homes).head).toBeGreaterThan(small)
})

it('assigns living firms to the heir and transfers even exhausted banks once', () => {
  const w = coldWorld(168),
    a = w.factions.f1,
    b = w.factions.f0
  a.parentId = b.id
  for (const x of Object.values(w.bases))
    if (x.ownerId === a.id) x.population = 0
  a.bank = { ...openBank(), deposits: 10, equity: -10 }
  b.bank = { ...openBank(), cash: 100, equity: 100 }
  const firm = {
    id: 'a',
    home: a.capitalId,
    country: a.id,
    specialty: '採掘場',
    cash: 1,
    capital: 1,
    invested: 0,
    received: 0,
    fees: 0,
    purchases: 0,
    branches: [],
    history: [],
  }
  w.companies = { a: firm, c: { ...firm, id: 'c', closed: w.day } }
  dissolveStates(w)
  expect(a.mergedInto).toBe(b.id)
  expect(firm.country).toBe(b.id)
  expect(w.companies.c.country).toBe(a.id)
  expect(firm.cash).toBe(1)
  w.day = START_DAY + 90
  creditMonth(w)
  expect(a.bank.deposits).toBe(0)
  expect(a.bank.equity).toBe(0)
  expect(b.bank!.deposits).toBeGreaterThanOrEqual(10)
})
