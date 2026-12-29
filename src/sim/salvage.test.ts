import { expect, it } from 'vitest'
import { coldWorld, resources } from './index'
import { abandon, revive } from './stability'
import { found } from './economy'
import { reviewSalvage, salvage } from './salvage'
import { arrivals } from './logistics'
import { layOutWorld } from './shapes'
function example() {
  const w = coldWorld(168),
    a = w.bases.b0,
    f = w.factions[a.ownerId]
  const b = found(w, f, 'colony', 'moon', '放棄港', 5000)
  for (const r of resources) a.stock[r] = a.reserves[r]
  b.parked = [
    {
      ...a.parked![0],
      hullId: 'wreck',
      bodyId: b.bodyId,
      home: b.id,
      assetCr: 1e10,
    },
  ]
  abandon(w, b, '試験')
  return { w, a, b }
}
it('pays for both legs, locks the wreck once and restores it only at home', () => {
  const { w, a, b } = example()
  const fuel = a.stock.fuel
  const s = salvage(w, a, b, b.estate!)!
  expect(s).toBeDefined()
  expect(a.stock.fuel).toBeLessThan(fuel)
  expect(salvage(w, a, b, b.estate!)).toBeUndefined()
  const saved: typeof w = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  for (const world of [w, saved]) {
    world.day = s.route!.arrive
    arrivals(world)
    expect(world.bases[b.id].parked?.length).toBe(0)
    world.day = world.ships[s.id].route!.arrive
    arrivals(world)
    expect(
      world.bases[a.id].parked!.filter((h) => h.hullId === 'wreck'),
    ).toHaveLength(1)
  }
})
it('leaves a reclaimed site intact and refuses to use the last fuel reserve', () => {
  const { w, a, b } = example()
  a.stock.fuel = 0
  expect(salvage(w, a, b, b.estate!)).toBeUndefined()
  a.stock.fuel = a.reserves.fuel
  const s = salvage(w, a, b, b.estate!)!
  revive(w, b)
  w.day = s.route!.arrive
  arrivals(w)
  expect(b.parked![0].hullId).toBe('wreck')
})

it('uses the same monthly abandoned site and affordable recovery proposal in Wasm', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b, a } = example()
  const expected = structuredClone(w)
  const ship = reviewSalvage(expected)
  expect(ship?.salvage).toBeDefined()
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const actual = reviewSalvage(w)
  expect(e.world!.counts[102]).toBe(1)
  expect(e.world!.counts[103]).toBe(1)
  expect(actual?.salvage).toEqual(ship?.salvage)
  expect(a.stock).toEqual(expected.bases[a.id].stock)
  expect(b.estate).toEqual(expected.bases[b.id].estate)
})
