import { it, expect } from 'vitest'
import { commerce } from './commerce'
import { createWorld, relationKey } from './index'
import { found } from './economy'
import { loadRatio } from './freighter'

function setup(remote = false) {
  const w = createWorld(2026)
  const a = w.bases.b0
  const b = remote
    ? found(w, w.factions.f1, 'colony', 'moon', '月面都市', 50000)
    : w.bases.b1
  b.merchants = 1e10
  for (const x of Object.values(w.bases)) {
    if (x !== a && x !== b) x.blockade = 'f0'
  }
  w.relations[relationKey(a.ownerId, b.ownerId)] = 90
  const p = a.plant!,
    q = b.plant!
  for (const i of [21, 28]) {
    p.target[i] = q.target[i] = 10000
    p.stock[i] = 11000
    q.stock[i] = 8400
    p.price[i] = 14
    p.unitCost![i] = 12
    q.price[i] = 46
    q.productionCost![i] = 36
    q.made[i] = q.used[i] = 0
  }
  q.made[21] = q.used[21] = 300
  return { w, a, b, p, q }
}

it('replaces actual consumption below the local production cost, without speculative stockpiling', () => {
  const { w, p, q } = setup()
  commerce(w)
  expect(q.stock[21]).toBe(8700)
  expect(p.stock[21]).toBe(10700)
  expect(q.stock[28]).toBe(8400)
  const deal = w.unposted!.find((d) => d.item === 21)!
  expect(deal.profit).toBeGreaterThan(0)
  expect(deal.value + deal.tariff).toBeLessThan(
    deal.quantity * q.productionCost![21],
  )
})
it('rejects a high auction spread if local production is cheaper or seller costs exceed the bid', () => {
  const { w, p, q } = setup()
  q.productionCost![21] = 13
  commerce(w)
  expect(q.stock[21]).toBe(8400)
  q.productionCost![21] = 36
  p.unitCost![21] = 41
  commerce(w)
  expect(q.stock[21]).toBe(8400)
})
it('reserves the ordered item and loads another profitable cargo on the same ship', () => {
  const { w, q } = setup(true)
  commerce(w)
  commerce(w)
  expect(Object.keys(w.ships)).toHaveLength(1)
  q.made[28] = q.used[28] = 400
  commerce(w)
  const ships = Object.values(w.ships)
  expect(ships.map((s) => s.contract?.item)).toEqual([21])
  expect(ships[0].parcels?.map((p) => p.contract.item)).toEqual([28])
  const parcel = ships[0].parcels![0].contract
  expect(parcel.cost).toBeLessThan(parcel.unitPrice * parcel.quantity)
  for (const ship of ships) {
    expect(loadRatio(ship.freighter!, ship.freighter!)).toBeLessThanOrEqual(1)
    expect(ship.contract!.cost).toBeLessThan(
      ship.contract!.unitPrice * ship.contract!.quantity,
    )
    expect(ship.route?.to).toBe('moon')
    expect(ship.returnRoute?.to).toBe('earth')
  }
  expect(q.stock[21]).toBe(8400)
  expect(q.stock[28]).toBe(8400)
})

it.each([19, 25, 26])(
  'splits industrial item %i to fit both remaining hold limits',
  (i) => {
    const { w, p, q } = setup(true)
    commerce(w)
    const ship = Object.values(w.ships)[0]
    const h = ship.freighter!
    h.maxMass = h.mass + 5
    h.maxVolume = h.volume + 4
    p.target[i] = q.target[i] = 10000
    p.stock[i] = 11000
    q.stock[i] = 8400
    p.price[i] = 14
    p.unitCost![i] = 12
    q.price[i] = 46
    q.productionCost![i] = 36
    q.made[i] = q.used[i] = 400
    commerce(w)
    const lot = ship.parcels!.find(
      (parcel) => parcel.contract.item === i,
    )!.contract
    expect(lot.quantity).toBeGreaterThan(0)
    expect(lot.quantity).toBeLessThan(400)
    expect(loadRatio(h, h)).toBeCloseTo(1)
    expect(loadRatio(h, h)).toBeLessThanOrEqual(1)
    expect(q.stock[i]).toBe(8400)
  },
)
