import { expect, it } from 'vitest'
import { createWorld } from '../sim'
import { invalidateBases, regionKey } from '../sim/baseIndex'
import { products } from '../sim/products'
import { regionalSnapshot } from '../sim/regionalStats'
import { surfaceStores } from '../sim/region'
import { currentRegion, cursor, analysisPacket } from './live'
import { averagedWorld, summarize, type Closing } from './periods'
import { recordClosing } from './series'
import type { Save, Sample } from './types'

function trade(amount: number) {
  const water = (n: number) => products.map((_, i) => (i === 0 ? n : 0))
  return {
    ordered: water(80),
    unmet: water(amount),
    alternate: water(12),
    exports: water(70),
    curtailed: water(25),
  }
}

it('groups production at the closing owner without counting an orbital stock as a ground flow', () => {
  const w = createWorld(2026)
  const owner = w.bases.b0.ownerId
  const [a, b] = surfaceStores(w, owner, 'earth')
  const key = regionKey(owner, 'earth')
  w.ground = undefined
  const first = regionalSnapshot(w)
  expect(first[key]).toHaveLength(4)
  expect(first[key][0] / w.factions[owner].accounts!.gdp).toBeCloseTo(1, 12)
  expect(first[key][1] / w.factions[owner].accounts!.real).toBeCloseTo(1, 12)
  expect(
    Object.values(first).reduce((n, row) => n + row[0], 0) /
      w.bodyAccounts!.earth.gdp,
  ).toBeCloseTo(1, 12)
  b.kind = 'station'
  w.ground = {
    day: w.day,
    flows: { [a.id]: trade(50), [b.id]: trade(30) },
    transit: [],
  }
  const value = regionalSnapshot(w)[key]
  expect(value.slice(0, 4)).toEqual(first[key])
  expect(value.slice(4)).toEqual(
    [80, 50, 12, 70, 25].map((n) => n * products[0].price),
  )
  a.ownerId = Object.keys(w.factions).find((k) => k !== owner)!
  invalidateBases(w)
  // Other surface cities still report, but neither of the two flows belongs here.
  expect(regionalSnapshot(w)[key].slice(4)).toEqual([0, 0, 0, 0, 0])
  for (const site of surfaceStores(w, owner, 'earth')) site.kind = 'station'
  expect(regionalSnapshot(w)[key]).toHaveLength(4)
  expect(value[5]).toBe(50 * products[0].price)
})

it('keeps monthly detail separate from current balances and retains twelve closings across a reload', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const key = regionKey(b.ownerId, b.bodyId)
  let series: Sample[] = []
  let closings: Closing[] = [{}] // pre-upgrade history has no regional observations
  w.ground = { day: w.day, flows: {}, transit: [] }
  for (let n = 1; n <= 13; n++) {
    w.accountsDay = w.day = w.ground.day = w.day + 30
    w.ground.flows[b.id] = trade(n)
    if (n === 13) delete w.ground.flows[b.id]
    b.stock.water = n
    series = recordClosing(w, series, closings)
    if (n === 7) closings = JSON.parse(JSON.stringify(closings))
  }
  const expected = ((2 + 12) * 11) / 2 / 12
  expect(series.at(-1)!.regions![key][5]).toBeCloseTo(
    expected * products[0].price,
  )
  const average = summarize(closings)
  const v = averagedWorld(w, average)
  expect(v.ground!.flows[b.id].unmet[0]).toBeCloseTo(expected)
  expect(v.bases.b0.stock.water).toBe(13)
  expect(w.ground.flows[b.id]).toBeUndefined()
  expect(closings).toHaveLength(12)
})

it('sends site ledgers only with the requested region and refreshes averages on a paused selection change', () => {
  const world = createWorld(2026)
  const a = world.bases.b0
  const b = Object.values(world.bases).find((b) => b.ownerId !== a.ownerId)!
  world.ground = {
    day: world.day,
    flows: { [a.id]: trade(5), [b.id]: trade(7) },
    transit: [a, b].map((to) => ({
      from: a.id,
      to: to.id,
      seller: a.ownerId,
      buyer: to.ownerId,
      depart: world.day,
      arrive: world.day + 1,
      items: [],
    })),
  }
  const closings: Closing[] = []
  const series = recordClosing(world, [], closings)
  const save: Save = { world, series, average: summarize(closings), version: 3 }
  const hidden = analysisPacket(save).save
  expect(hidden.world.ground).toBeUndefined()
  expect(
    Object.keys(hidden.average!.mean).some((k) => k.startsWith('ground:')),
  ).toBe(false)
  const regionDetail = currentRegion(world, '', a.ownerId, 'moon')
  expect(regionDetail).toBe(regionKey(a.ownerId, a.bodyId))
  const packet = analysisPacket({ ...save, regionDetail }, cursor(hidden))
  const shown = packet.save
  expect(
    shown.average!.mean['ground:' + regionDetail + ':' + a.id],
  ).toBeDefined()
  expect(shown.world.ground!.transit.map((load) => load.to)).toEqual([a.id])
  expect(Object.keys(shown.world.ground!.flows)).toEqual([a.id])
  expect(world.ground.transit).toHaveLength(2)
})

it('keeps regional flows for the calendar year when compacting old monthly samples', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const key = regionKey(b.ownerId, b.bodyId)
  const yearStart = (y: number) =>
    (Date.UTC(y, 0, 1, 12) - 946728000000) / 86400000
  let series: Sample[] = []
  const closings: Closing[] = []
  for (let i = 0; i < 15; i++) {
    w.day = w.accountsDay = yearStart(2032) + 10 + (i - 11) * 30
    w.ground = { day: w.day, flows: { [b.id]: trade(i + 1) }, transit: [] }
    series = recordClosing(w, series, closings)
  }
  w.day = w.accountsDay = yearStart(2044) + 10
  series = recordClosing(w, series, [])
  const old = series.filter(
    (s) => s.day >= yearStart(2032) && s.day < yearStart(2033),
  )
  expect(old).toHaveLength(1)
  expect(old[0].regions![key][5]).toBeCloseTo(
    (12 + 13 + 14 + 15) * products[0].price,
  )
})
