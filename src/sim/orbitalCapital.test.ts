import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import { buildOrbitalDepot, advanceOrbitalDepots } from './orbitalDepot'
import { distributeOrbit, liquidateOrbitalShares } from './orbitalAccess'
import { relationKey } from './core'
import { retireOrbit } from './orbitalHabitat'
import type { Company } from './companies'

function setup() {
  const { w, p, f } = orbitFixture()
  delete w.orbitalDepots
  const firm: Company = {
    id: 'co0',
    home: p.id,
    country: f.id,
    specialty: '商社',
    capital: 10000,
    cash: 1e6,
    invested: 0,
    received: 0,
    fees: 0,
    purchases: 0,
    branches: [{ base: p.id, name: '商社', cost: 1, losses: 0 }],
    history: [],
  }
  w.companies = { co0: firm }
  return { w, p, f, firm }
}

it('checks every subscriber before withdrawing stores and counts the public portion once', () => {
  const { w, p, f, firm } = setup()
  const stock = { ...p.stock },
    bill = f.settlementBill!
  const plan = { reserve: 100, companies: { co0: 50, co1: 25 } }
  expect(buildOrbitalDepot(w, p, plan)).toBeUndefined()
  expect(p.stock).toEqual(stock)
  expect(firm.cash).toBe(1e6)
  const other = (w.companies!.co1 = { ...firm, id: 'co1', overdue: 1 })
  expect(buildOrbitalDepot(w, p, plan)).toBeUndefined()
  other.overdue = 0
  const d = buildOrbitalDepot(w, p, plan)!
  const cost = d.project!.construction
  expect(f.settlementBill! - bill).toBeCloseTo(cost / 4)
  expect(1e6 - f.budget!.reserves).toBeCloseTo((cost + 100) / 4)
  expect(firm.orbitPaid).toBeCloseTo((cost + 100) / 2)
  expect(other.invested).toBeCloseTo((cost + 100) / 4)
  firm.branches = []
  liquidateOrbitalShares(w, firm)
  expect(other.invested).toBeCloseTo((cost + 100) / 4 + 50)
  expect(d.rights!.shares['company/co1']).toBe(75)
  expect(firm.orbitReceived).toBe(50)
})

it('preserves sanctioned dividends and the estate through save and retirement', () => {
  const { w, p, f, firm } = setup()
  firm.country = Object.keys(w.factions).find((id) => id !== f.id)!
  const k = relationKey(f.id, firm.country)
  w.relations[k] = 80
  const d = buildOrbitalDepot(w, p, { reserve: 100, companies: { co0: 100 } })!
  w.day = d.ready
  advanceOrbitalDepots(w)
  expect(f.budget!.reserves).toBe(1e6)
  w.relations[k] = -30
  w.day++
  distributeOrbit(w, d, 20, { reserves: 20 })
  expect(d.rights!.escrow['company/co0']).toBe(20)
  liquidateOrbitalShares(w, firm)
  firm.closed = w.day
  expect(retireOrbit(w, p)).toBe(true)
  const saved = JSON.parse(JSON.stringify(w))
  saved.relations[k] = 80
  saved.day++
  advanceOrbitalDepots(saved)
  advanceOrbitalDepots(saved)
  expect(saved.companies.co0.orbitEstate).toBe(120)
  expect(saved.orbitalDepots[p.id].rights.escrow).toEqual({})
})
