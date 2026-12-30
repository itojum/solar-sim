import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { facilityName, factoryFor } from './factories'
import { createWorld } from './index'
import { processingFunds } from './processingFunds'
import { fundProcessing } from './recoveryCapital'
import type { Base, Business } from './types'

const glass = factoryFor(17)!
const alloy = factoryFor(16)!
const silica = factoryFor(8)!
function setup(b: Base) {
  const x: Business = {
    reason: '',
    state: '稼働',
    profit: 1,
    losses: 0,
    reserves: 0,
    rate: 1,
    capacity: 20,
  }
  b.businesses = {
    [facilityName(b, 1)!]: { ...x, reserves: 200 },
    [silica]: { ...x, reserves: 109, reinvested: 3 },
    [alloy]: { ...x },
    [glass]: {
      ...x,
      state: '減産',
      raised: 1,
      recoveryShares: [
        { site: b.id, owner: 0, amount: 4 },
        { site: b.id, owner: silica, amount: 1 },
      ],
    },
  }
  const p = b.plant!
  p.inquiries = Array(40).fill(0)
  p.inquiries[16] = p.inquiries[17] = 100
  p.productionCost = Array(40).fill(2)
  p.netback = Array(40).fill(10)
  p.price.fill(1)
  p.made[1] = p.made[8] = p.stock[8] = 1000
  b.stock.metal = b.stock.energy = 1000
  b.reserves.metal = b.reserves.energy = 1000
  return b
}

it('funds multiple sites and honors cargo advances before the first investment', () => {
  const a = setup(createWorld(2026).bases.b0)
  const sites = [a]
  function add() {
    const next = structuredClone(a)
    next.id = 'b' + sites.length
    sites.push(next)
    return next
  }
  add().blockade = 'f1'
  add().unmanned = true
  add().status = 'evacuating'
  add().businesses![silica].wageClaim = 10
  add().businesses![alloy].badDebt = 1
  add().businesses![glass].subsidy = 1
  add().plant!.stock[8] = 0
  add().plant!.netback![16] = 2
  add().plant!.made[8] = 0
  add().stock.energy = 1
  const expected = structuredClone(sites)
  const { rows, positions, post } = processingFunds(sites)
  const shop = a.businesses![silica]
  const account = positions.get(shop)!
  rows[account.reserves] =
    shop.reserves =
    expected[0].businesses![silica].reserves =
      120
  rows[account.advanced] =
    shop.advanced =
    expected[0].businesses![silica].advanced =
      11
  for (const site of expected) fundProcessing(site)
  const live = testEngine().world!
  post(
    live
      .ledger(245, 3 + rows.length, (d) => {
        d.set([0, rows.length, 0])
        d.set(rows, 3)
      })
      .subarray(3),
  )
  expect(live.counts[245]).toBe(1)
  expect(a.businesses![alloy].recoveryShares?.map((s) => s.owner)).toEqual([
    facilityName(a, 1),
    silica,
  ])
  expect(a.businesses![glass].recoveryShares![1].amount).toBeGreaterThan(1)
  for (const [i, b] of sites.entries()) {
    expect(b.businesses).toStrictEqual(expected[i].businesses)
    expect(JSON.stringify(b.businesses)).toBe(
      JSON.stringify(expected[i].businesses),
    )
    expect(b.stock).toEqual(expected[i].stock)
    expect(b.plant!.stock).toEqual(expected[i].plant!.stock)
  }
})

it('does not allocate any processing rows for empty inquiry books', () => {
  const b = createWorld(2026).bases.b0
  b.plant!.inquiries = undefined
  expect(processingFunds([b]).rows).toEqual([])
})
