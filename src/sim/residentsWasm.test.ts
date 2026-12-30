import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { createWorld } from './index'
import { closeResidents } from './residentsWasm'
import { openDistrict } from './regionalProduction'
import {
  prepareRegionalHouseholds,
  settleRegionalHouseholds,
} from './regionalHouseholds'
import { settleHouseholds } from './households'
import { settleHousing } from './housing'
import { refresh } from './economy'

it('closes a district and a separate port in four calls, including housing and next-period capacity', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  const sites = [w.bases.b0, w.bases.b19]
  const local = w.bases.b2
  const area = openDistrict(sites)
  const { market } = area
  prepareRegionalHouseholds(market, sites, w.factions[market.ownerId])
  const active = [...sites, local]
  // A stratum without a service order need not carry a leisure value.
  market.households!.groups[2].leisure = undefined
  sites[0].households!.groups[0].savings = 0
  sites[1].insurance!.payouts = 25
  local.housing = undefined
  local.damage = 0.25
  local.plots ??= {}
  delete local.businesses!.住宅管理
  const ref = structuredClone({ active, market })
  settleRegionalHouseholds(ref.market, ref.active.slice(0, 2))
  settleHouseholds(ref.active[2])
  for (const b of ref.active) {
    const owner = w.factions[b.ownerId]
    settleHousing(b, owner, true)
    refresh(b, owner, undefined, true)
  }
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  closeResidents(e.world!, w, active, new Map(sites.map((b) => [b, area])))
  for (const [i, b] of active.entries()) {
    const r = ref.active[i]
    expect(b.housing).toEqual(r.housing)
    expect(b.insurance).toEqual(r.insurance)
    expect(b.businesses?.住宅管理).toEqual(r.businesses?.住宅管理)
    expect(b.plant?.household).toEqual(r.plant?.household)
    expect(b.households?.amenities).toEqual(r.households?.amenities)
    expect(b.households!.poverty).toBeCloseTo(r.households!.poverty, 13)
    for (const [j, g] of b.households!.groups.entries()) {
      const expected = r.households!.groups[j]
      expect(g.standard).toBeCloseTo(expected.standard, 10)
      expect({ ...g, standard: 0 }).toEqual({ ...expected, standard: 0 })
    }
    expect(b.labor).toEqual(r.labor)
    expect(b.grid).toEqual(r.grid)
    expect(b.plant!.plan).toEqual(r.plant!.plan)
    expect(b.plant!.available).toEqual(r.plant!.available)
    expect(b.reserves).toEqual(r.reserves)
    expect(b.industrialInputs).toEqual(r.industrialInputs)
    expect(b.balance).toEqual(r.balance)
    expect(b.production).toBe(r.production)
    expect(b.growth).toBeCloseTo(r.growth, 8)
  }
  expect([...e.world!.counts.slice(150, 154)]).toEqual([1, 1, 1, 1])
  for (const id of [31, 38, 67, 85]) expect(e.world!.counts[id]).toBe(0)
})
