import { transfer } from '../sim/logistics'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { empty, resources } from '../sim/core'
import { tradeQuote } from '../sim/market'
import { bodySummary } from '../sim/bodyStats'
import { products, productionRestriction } from '../sim/products'
import type { World, Ship } from '../sim/types'
import { creditAmount } from './credits'
import { FleetCost } from './Costs'
import { FreightReport } from './FreightReport'
import { SupplyBoard } from './SupplyBoard'
import { FleetPanel } from './FleetPanel'
import { CostPage } from './Accounts'
import { sections } from './navigation'
const noop = () => {}
const render = (w: World) =>
  ['定期航路', '保有船', '造船所', '建造', '回航']
    .map((initial) =>
      renderToStaticMarkup(
        <SupplyBoard
          w={w}
          goBase={noop}
          goNation={noop}
          openShip={noop}
          initial={initial}
        />,
      ),
    )
    .join('')
it('lets a new or old world inspect shipyard availability before any orders', () => {
  const w = createWorld(17)
  delete w.lines
  for (const b of Object.values(w.bases)) {
    delete b.parked
    delete b.shipOrders
  }
  expect(sections.航路).toContain('定期航路・造船')
  const html = render(w)
  expect(html).toContain('造船所の稼働状況')
  expect(html).toContain('保有船合計')
  expect(html).toContain('該当する定期航路はありません')
  expect(html).not.toMatch(/<select|<details|NaN|undefined/)
})
it('distinguishes a parked hull, an order, repositioning, mission construction and recurring service', () => {
  const w = createWorld(17)
  w.usdPerCr = 10
  const [a, b] = Object.values(w.bases)
  const hull = {
    className: '小型輸送船',
    home: a.id,
    ownerId: a.ownerId,
    bodyId: a.bodyId,
    hullId: 'H-91',
    voyage: 0,
    built: w.day,
    assetCr: 2000,
    hullMass: 4,
    maxMass: 64,
    maxVolume: 92,
  }
  a.parked = [hull]
  a.shipOrders = [
    {
      hull: { ...hull, hullId: 'H-92' },
      buyer: b.ownerId,
      targetId: b.id,
      started: w.day,
      days: 30,
      progress: 1,
      cost: empty(),
      parts: [2, 4, 6, 8],
      priceCr: 1250,
    },
  ]
  const vessel: Ship = {
    id: 'q',
    name: '回航テスト',
    originId: a.id,
    targetId: b.id,
    ownerId: b.ownerId,
    bodyId: a.bodyId,
    kind: 'cargo',
    dvLeft: 20,
    strength: 0,
    passengers: 0,
    cargo: empty(),
  }
  w.ships.q = {
    ...vessel,
    delivery: {
      hull: { ...hull, hullId: 'H-93' },
      buyer: b.ownerId,
      priceCr: 321,
    },
  }
  w.ships.special = {
    ...vessel,
    id: 'special',
    name: '旅客テスト船',
    travel: 'tour',
    readyDay: w.day + 25,
  }
  a.buildUntil = w.day + 25
  const line = {
    from: a.id,
    to: b.id,
    seller: a.ownerId,
    buyer: b.ownerId,
    start: w.day - 90,
    last: w.day - 30,
    next: w.day + 12,
    item: 21,
    quantity: 75,
    profit: 123,
    interval: 42,
    trips: 2,
    misses: 1,
  }
  w.lines = { key: line }
  const html = render(w)
  for (const phrase of [
    '再試行待ち',
    '42日間隔',
    'あと12日',
    '未就航',
    'H-91',
    'H-92',
    'H-93',
    '3,210 Cr',
    '1.25万 Cr',
    '1,230 Cr',
    '旅客テスト船',
    '25日',
  ])
    expect(html).toContain(phrase)
  expect(html).not.toMatch(/<details|<select|NaN|undefined/)
  line.item = 0
  const route = {
    from: a.bodyId,
    to: b.bodyId,
    depart: w.day - 1,
    arrive: w.day + 2,
    r1: [1, 0, 0],
    v1: [0, 0.01, 0],
    dv: 1,
  } satisfies NonNullable<Ship['route']>
  // For these unit prices the display preserves cents, including a trailing
  // zero. Fix both inputs independently of the opening market calibration.
  a.plant!.unitCost![resources.indexOf('water')] = 0.71
  w.markets![route.to].prices.water = 0.924
  w.ships.trade = {
    ...vessel,
    id: 'trade',
    name: '水運輸船',
    route,
    quote: tradeQuote(w, a, route, 'water', 75, empty()),
  }
  const quote = w.ships.trade.quote!
  const estimate = renderToStaticMarkup(
    <FleetCost ship={w.ships.trade} rate={w.usdPerCr} />,
  )
  expect(estimate).toContain('単価 7.10 → 9.24 Cr')
  for (const value of [
    quote.revenue,
    quote.procurement,
    quote.wages,
    quote.insurance,
  ]) {
    expect(estimate).toContain(creditAmount(value * 10) + ' Cr')
  }
  expect(render(w)).toContain('水運輸船')
  expect(render(w)).toContain('運航中')
  line.misses = 6
  expect(render(w)).toContain('終了予定')
  const fleet = (shipId = 'special') =>
    renderToStaticMarkup(
      <FleetPanel
        w={w}
        shipId={shipId}
        openShip={noop}
        closeUp={noop}
        clear={noop}
      />,
    )
  expect(fleet('q')).toContain('3,210 Cr')
  expect(fleet()).toContain('完成予定')
  expect(bodySummary(w, a.bodyId).traffic.building).toBe(1)
  w.day += 25
  expect(fleet()).not.toContain('完成予定')
  expect(bodySummary(w, a.bodyId).traffic.building).toBe(0)
})
it('shows regional production restrictions in the selected product detail', () => {
  const world = createWorld(17),
    base = world.bases.b0
  let count = 0
  for (let i = 0; i < products.length; i++) {
    const reason = productionRestriction(base, world.factions[base.ownerId], i)
    if (!reason) continue
    count++
    const html = renderToStaticMarkup(
      <CostPage
        world={world}
        bases={[base]}
        openBase={noop}
        item={i}
        back={noop}
      />,
    )
    expect(html).toContain(reason)
    expect(html).toContain('必要施設')
  }
  expect(count).toBeGreaterThan(0)
})

it('converts freight revenue, costs and rates once without rescaling cargo or duration', () => {
  const w = createWorld(17)
  w.usdPerCr = 10
  const usage = {
    days: 128,
    dv: 21,
    wear: 0.25,
    buildTech: 3,
    maintenanceCr: 109,
  }
  w.transshipments = {
    started: 5,
    ships: 2,
    roadFirst: 1,
    delivered: 3,
    lost: 1,
    profit: 100,
    days: 32,
  }
  w.freightHistory = [
    {
      id: 'F',
      name: '試験便',
      relay: '北港で積み替え',
      owner: 'f0',
      day: w.day,
      from: 'moon',
      to: 'earth',
      kind: 'backhaul',
      className: '貨物船',
      utilization: 0.5,
      arrived: true,
      dv: 5,
      profit: -125,
      sharedCr: 216,
      item: 9,
      received: 73,
      usage,
    },
  ]
  const report = renderToStaticMarkup(<FreightReport w={w} />)
  for (const text of [
    '北港で積み替え',
    '輸送中 1 件',
    '-1,250',
    '2,160 Cr',
    '1,090',
    '128 日',
    '銅 73',
  ])
    expect(report).toContain(text)
  const ship: Ship = {
    id: 'F',
    name: '試験便',
    ownerId: 'f0',
    bodyId: 'earth',
    originId: 'b0',
    targetId: 'b1',
    kind: 'cargo',
    strength: 0,
    dvLeft: 5,
    cargo: empty(),
    passengers: 0,
    contract: {
      buyer: 'f1',
      quantity: 73,
      item: 9,
      unitPrice: 75.25,
      cost: 23,
      sharedCr: 19,
    },
    freighter: {
      className: '貨物船',
      mass: 13,
      volume: 12,
      maxMass: 24,
      maxVolume: 80,
      hullMass: 5,
      leg: 'backhaul',
      home: 'b0',
      reserve: empty(),
      assetCr: 111,
      returnCr: 17,
      usage,
      service: { factor: 1, paid: 1, wearRate: 1, materialsCr: 22 },
    },
  }
  w.ships[ship.id] = ship
  const fleet = () =>
    renderToStaticMarkup(
      <FleetPanel
        w={w}
        shipId={ship.id}
        openShip={noop}
        closeUp={noop}
        clear={noop}
      />,
    )
  for (const text of ['752.50 Cr', '190 Cr', '170 Cr', '220 Cr', '13 / 24'])
    expect(fleet()).toContain(text)
  expect(ship.contract!.unitPrice).toBe(75.25)
  delete w.usdPerCr
  expect(fleet()).toContain('75.25 Cr')
  ship.freighter!.leg = 'outbound'
  ship.parcels = [
    {
      contract: { ...ship.contract!, quantity: 2 },
      stop: {
        targetId: 'b2',
        route: transfer(w, 'earth', 'earth', w.factions.f0)!,
      },
    },
  ]
  expect(fleet()).toContain('2港目・' + w.bases.b2.name)
})
