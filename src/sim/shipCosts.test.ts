import { describe, it, expect } from 'vitest'
import { createWorld } from './index'
import { resources, empty } from './core'
import { advanceTravel, bookTrip } from './travel'
import { arrivals, transfer } from './logistics'
import { costForLeg, canLoad } from './shipCosts'
import { rankFrontier, deliveryValue } from './strategy'

function setup() {
  const w = createWorld(2026)
  const f = w.factions.f0
  const home = w.bases.b0
  const route = transfer(w, 'earth', 'moon', f)!
  return { w, f, home, route }
}

describe('mission costs and frontier strategy', () => {
  it('charges for payload, gravity, burns and time, and rewards technology', () => {
    const { f, route } = setup()
    const cargo = { ...empty(), metal: 1000 }
    const base = costForLeg(f, route, 'cargo', { cargo })
    expect(costForLeg(f, route, 'cargo').fuel).toBeLessThan(base.fuel)
    expect(
      costForLeg(f, route, 'cargo', { cargo, orbit: true }).fuel,
    ).toBeLessThan(base.fuel)
    expect(
      costForLeg(f, { ...route, dv: route.dv + 1 }, 'cargo', { cargo }).fuel,
    ).toBeGreaterThan(base.fuel)
    const fleet = costForLeg(f, route, 'warship', { strength: 80 })
    const long = costForLeg(
      f,
      { ...route, arrive: route.arrive + 365 },
      'warship',
      { strength: 80 },
    )
    for (const r of resources) expect(long[r]).toBeGreaterThan(fleet[r])
    f.tech.shipbuilding = f.tech.navigation = 5
    const advanced = costForLeg(f, route, 'cargo', { cargo })
    expect(advanced.fuel).toBeLessThan(base.fuel)
    expect(advanced.metal).toBeLessThan(base.metal)
  })
  it('charges a complete tourist itinerary once including the return leg', () => {
    const { w, home } = setup()
    const host = Object.values(w.bases).find((b) => b.kind === 'station')!
    const initial = { ...home.stock }
    const ship = bookTrip(w, home, host, 'tour')!
    expect(ship.returnCost!.fuel).toBeGreaterThan(0)
    const arrive = ship.returnRoute!.arrive
    while (w.day < arrive) {
      w.day++
      arrivals(w)
      advanceTravel(w)
    }
    expect(w.ships[ship.id]).toBeUndefined()
    for (const r of resources)
      expect(home.stock[r] + ship.cost![r]).toBeCloseTo(initial[r])
  })
  it('protects local industrial reserves and prefers deliveries to actual shortages', () => {
    const { w, f, home, route } = setup()
    const cargo = { ...empty(), water: 100 }
    const cost = costForLeg(f, route, 'cargo', { cargo })
    home.stock.metal = home.reserves.metal * 0.1
    expect(canLoad(home, cargo, cost, 0.1)).toBe(false)
    home.stock.water = home.reserves.water
    home.balance.water = 1
    const value = () => deliveryValue(home, cargo, cost, route, f, w.day)
    const full = value()
    expect(full).toBeLessThan(0)
    home.stock.water = 0
    expect(value()).toBeGreaterThan(full)
  })
  it('ranks nearby sites over an isolated outer frontier for Earth', () => {
    const { home, f } = setup()
    const sites = rankFrontier(f, [home], ['pluto', 'moon'], {})
    expect(sites[0].to).toBe('moon')
    expect(sites[0].score).toBeGreaterThan(sites[1].score)
  })
})
