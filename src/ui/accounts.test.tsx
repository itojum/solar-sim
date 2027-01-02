import { captureClosing, summarize, averagedWorld } from '../worker/periods'
import { Markets } from './Markets'
import { PageSize } from './Pages'
import { test, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { products } from '../sim/products'
import {
  Accounts,
  CostPage,
  Industry,
  ProductCosts,
  TradeSummary,
} from './Accounts'
import {
  productSummary,
  development,
  partners,
  regionalAgreements,
  solarGDP,
  costRows,
} from './accountData'
import type { Save } from '../worker/types'

test('all commodities visible on day one before GDP is available', () => {
  const world = createWorld(17)
  const html = renderToStaticMarkup(
    <PageSize.Provider value={40}>
      <Accounts
        inventory
        save={{ world, series: [], version: 1 }}
        scope="body"
        id="earth"
        choose={() => {}}
        goNation={() => {}}
        openBase={() => {}}
      />
    </PageSize.Provider>,
  )
  expect(html).toContain('1期（30日）')
  expect(html).toContain('<th>在庫量<small>単位</small></th>')
  for (const label of [
    '残り日数',
    '契約受注',
    '予測需要',
    '生産計画',
    '原価・採算',
  ])
    expect(html).toContain(label)
  expect(html).not.toContain('GDPデフレーター')
  expect(html).not.toMatch(/NaN|Infinity/)
  expect(products).toHaveLength(40)
  for (const product of products) expect(html).toContain(product.name)
})
test('industry value added reconciles to nominal GDP; prices use target weights', () => {
  const w = createWorld(17)
  for (let d = 0; d < 30; d++) step(w)
  const bases = Object.values(w.bases).filter((b) => b.bodyId === 'earth')
  const a = w.bodyAccounts!.earth
  expect(solarGDP(w)).toBeCloseTo(
    Object.values(w.factions).reduce(
      (sum, f) => sum + (f.accounts?.gdp ?? 0),
      0,
    ),
    3,
  )
  const { industry } = productSummary(bases, a)
  expect(industry.reduce((n, g) => n + g.added, 0)).toBeCloseTo(a.gdp, 3)
  const [first, second] = bases
  first.plant!.target[0] = 1
  second.plant!.target[0] = 3
  first.plant!.price[0] = 10
  second.plant!.price[0] = 20
  expect(productSummary([first, second]).items[0].domestic).toEqual(17.5)
  first.plant!.target[0] = second.plant!.target[0] = 0
  expect(productSummary([first, second]).items[0].domestic).toEqual(15)
})
test('real growth compares the nearest year and leaves legacy data blank', () => {
  const w = createWorld(17)
  for (let d = 0; d < 30; d++) step(w)
  const row = {
    id: 'earth',
    name: '地球',
    population: 0,
    bases: [],
    ledger: w.bodyAccounts!.earth,
  }
  const save: Save = {
    world: w,
    version: 1,
    series: [{ day: w.day - 365, data: {} }],
  }
  expect(development(save, 'body', row).growth).toBeUndefined()
  const old = { nation: {}, base: {}, body: { earth: row.ledger.real / 2 } }
  save.series[0].gdp = old
  save.series[0].realGdp = old
  save.series.push({ day: w.day, data: {}, gdp: old, realGdp: old })
  const series = development(save, 'body', row)
  expect(series.growth).toBeCloseTo(1)
  expect(series.points).toHaveLength(2)
  expect(series.points.at(-1)?.nominal).toEqual(row.ledger.gdp)
})
test('international sales counted by original trading parties and physical endpoints', () => {
  const w = createWorld(17)
  const [a, b] = Object.values(w.bases)
  const record = {
    day: w.day,
    from: a.id,
    to: b.id,
    seller: a.ownerId,
    buyer: b.ownerId,
    item: 0,
    quantity: 1,
    value: 40,
    profit: 12,
    tariff: 1,
  }
  w.deals = [record, { ...record, buyer: a.ownerId }]
  expect(partners(w, 'body', 'earth').recent).toEqual([record])
  expect(partners(w, 'nation', a.ownerId).totals).toEqual([
    [b.ownerId, { sales: 40, orders: 0 }],
  ])
  expect(partners(w, 'base', b.id).totals).toEqual([
    [a.ownerId, { sales: 0, orders: 40 }],
  ])
})

test('freight is a weighted component of delivered prices, including inventory fallback', () => {
  const world = createWorld(17)
  const bases = Object.values(world.bases).slice(0, 2)
  const [a, b] = bases.map((base) => base.plant!)
  a.target[0] = 1
  b.target[0] = 3
  a.price[0] = 10
  b.price[0] = 20
  a.freight = products.map(() => 1)
  b.freight = products.map(() => 3)
  expect(productSummary(bases).items[0]).toMatchObject({
    domestic: 17.5,
    freight: 2.5,
  })
  a.target[0] = b.target[0] = 0
  expect(productSummary(bases).items[0]).toMatchObject({
    domestic: 15,
    freight: 2,
  })
  delete a.freight
  expect(productSummary(bases).items[0].freight).toBe(1.5)
  delete b.freight
  expect(productSummary(bases).items[0].freight).toBeUndefined()
})
test('international invoices count included freight once, then add tariff; legacy freight remains unknown', () => {
  const world = createWorld(17)
  const [a, b] = Object.values(world.bases)
  world.usdPerCr = 2
  const deal = {
    day: world.day,
    from: a.id,
    to: b.id,
    seller: a.ownerId,
    buyer: b.ownerId,
    item: 0,
    quantity: 4,
    value: 100,
    profit: 7,
    tariff: 10,
  }
  world.deals = [deal, { ...deal, freight: 12 }]
  const html = renderToStaticMarkup(
    <Accounts
      save={{ world, series: [], version: 1 }}
      scope="body"
      id="earth"
      choose={() => {}}
      goNation={() => {}}
      openBase={() => {}}
      trade
    />,
  )
  expect(html).toContain('到着単価（関税込）')
  expect(html).toContain('うち輸送費')
  expect(html).toContain('55</td><td>6</td><td>200</td><td>20</td><td>220</td>')
  expect(html).toContain('55</td><td>―</td>')
})
test('basic market prices identify freight without adding it twice', () => {
  const world = createWorld(17)
  world.usdPerCr = 1
  const market = world.markets!.earth
  market.prices.metal = 11.2
  market.freight = { water: 0, food: 0, fuel: 0, energy: 0, metal: 1.25 }
  const html = renderToStaticMarkup(
    <Markets
      save={{ world, series: [], version: 1 }}
      body="earth"
      openShip={() => {}}
      openBase={() => {}}
    />,
  )
  expect(html).toContain('うち輸送費')
  expect(html).toContain('<td>11.20</td><td>1.25</td>')
})

test('product carrying costs follow inventory and margins follow output, with upstream freight counted once', () => {
  const world = createWorld(17)
  const [a, b] = Object.values(world.bases)
  for (const [base, units, cost, embedded, paid, made, production, price] of [
    [a, 20, 10, 3, 1, 3, 7, 10],
    [b, 60, 14, 5, 2, 1, 10, 11],
  ] as const) {
    const p = base.plant!
    base.stock.water = units
    p.stock[0] = 999
    p.unitCost = products.map(() => cost)
    p.embeddedFreight = products.map(() => embedded)
    p.stockFreight = products.map(() => paid)
    p.productionCost = products.map(() => production)
    p.halted = products.map(() => false)
    p.price[0] = price
    p.made[0] = made
  }
  const row = costRows([a, b])[0]
  expect(row).toMatchObject({
    unitCost: 13,
    embeddedFreight: 4.5,
    directFreight: 1.75,
    indirectFreight: 2.75,
    productionCost: 7.75,
    price: 10.25,
    margin: 2.5,
    halted: 0,
    reporting: 2,
  })
  a.plant!.made[0] = b.plant!.made[0] = 0
  a.plant!.halted![0] = true
  b.stock.water = 0
  expect(costRows([a, b])[0]).toMatchObject({
    unitCost: 10,
    productionCost: 8.5,
    price: 10.5,
    margin: 2,
    halted: 1,
  })
  b.status = 'abandoned'
  expect(costRows([a, b])[0].reporting).toBe(1)
  delete a.plant!.unitCost
  delete a.plant!.productionCost
  expect(costRows([a, b])[0].unitCost).toBeUndefined()
  expect(costRows([a, b])[0].margin).toBeUndefined()
})

test('market drilldown shows all forty cost rows, stopped bases and current manufacturing estimate', () => {
  const world = createWorld(17)
  const base = Object.values(world.bases)[0]
  const p = base.plant!
  p.halted = products.map(() => true)
  p.unitCost = products.map((i) => i.price)
  p.embeddedFreight = products.map(() => 0)
  const html = renderToStaticMarkup(
    <PageSize.Provider value={40}>
      <ProductCosts bases={[base]} pick={() => {}} rate={1} />
    </PageSize.Provider>,
  )
  for (const text of ['在庫原価', '累積輸送費', 'うち間接分', '単位利益'])
    expect(html).toContain(text)
  expect(html).not.toContain('製造原価の試算')
  const detail = renderToStaticMarkup(
    <CostPage
      world={world}
      bases={[base]}
      item={1}
      back={() => {}}
      openBase={() => {}}
    />,
  )
  expect(detail).not.toContain('品目・産業を検索')
  for (const text of [
    '品目一覧に戻る',
    '生産停止',
    '製造原価の試算',
    '減価償却',
    '加工損失',
  ])
    expect(detail).toContain(text)
  for (const item of products) expect(html).toContain(item.name)
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
})

test('shared costs show actual quantities and count each input only once', () => {
  const w = createWorld(17),
    b = w.bases.b0,
    p = b.plant!
  p.inputs.fill(0)
  p.made.fill(0)
  p.inputs[20] = 45
  p.price[20] = 2
  const summary = productSummary([b])
  const shared = summary.industry.find((g) => g.name === '共通投入')!
  const item = summary.items[20]
  expect(item.sharedUnits).toBe(45)
  expect(item.sharedCost).toBeCloseTo((45 * 2 * 365.2425) / 30)
  expect(shared.added).toBeCloseTo(-item.sharedCost)
  expect(summary.industry.reduce((n, g) => n + g.cost, 0)).toBeCloseTo(
    item.sharedCost,
  )
  const html = renderToStaticMarkup(<Industry {...summary} />)
  expect(html).toContain('共通投入の内訳（1品目）')
  expect(html).toContain('産業を特定できない費用')
  expect(html).toContain('<td>肥料</td><td>45</td>')
  p.inputs[20] = 0
  expect(
    renderToStaticMarkup(<Industry {...productSummary([b])} />),
  ).not.toContain('共通投入の内訳')
})

test('states the balance of trade without the public finances in every trade view', () => {
  const world = createWorld(17)
  for (const [scope, id] of [
    ['body', 'earth'],
    ['nation', 'f0'],
    ['base', 'b0'],
  ] as const) {
    const html = renderToStaticMarkup(
      <Accounts
        save={{ world, series: [], version: 1 }}
        scope={scope}
        id={id}
        choose={() => {}}
        goNation={() => {}}
        openBase={() => {}}
        trade
      />,
    )
    expect(html).toContain('貿易収支（年換算 Cr）')
    expect(html).not.toMatch(/財政収支|関税収入/)
  }
})
test('places current economic and international ledgers in detail and historical GDP and trade in statistics', () => {
  const world = createWorld(17)
  for (let i = 0; i < 90; i++) step(world)
  const row = world.bases.b0.accounts!
  world.usdPerCr = 2
  row.gdp = 0.0321
  row.residents = 100
  row.exports = 20
  row.imports = 70
  const save: Save = {
    version: 1,
    world,
    series: [
      { day: world.day - 65, data: {} },
      {
        day: world.day - 30,
        data: {},
        trade: { b0: [22, 55] },
        gdp: { base: { b0: 0.05 }, nation: {}, body: {} },
      },
    ],
  }
  const render = (part: 'detail' | 'statistics', trade: boolean) =>
    renderToStaticMarkup(
      <Accounts
        save={save}
        part={part}
        trade={trade}
        scope="base"
        id="b0"
        choose={() => {}}
        openBase={() => {}}
        goNation={() => {}}
      />,
    )
  const detail = render('detail', false)
  expect(detail).toContain('0.000642')
  expect(detail).toContain('決算時人口')
  expect(detail).not.toContain('品目別需給')
  expect(detail).not.toContain('産業別付加価値')
  expect(detail).not.toContain('名目・実質GDPの推移')
  const financial = render('statistics', false)
  expect(financial).toContain('名目・実質GDPの推移（年計 Cr）')
  expect(financial).toMatch(/名目GDP[^]*?0\.0642 Cr/)
  expect(financial).not.toMatch(/品目別需給|acctKPIs/)
  expect(financial).toContain('物価指数')
  const trade = render('detail', true)
  expect(trade).toContain('国際取引の累計')
  expect(trade).toContain('貿易収支（年換算 Cr）')
  expect(trade).not.toContain('輸出入・貿易収支の推移')
  const history = render('statistics', true)
  expect(history).not.toMatch(/直近の国際取引|国際取引の累計/)
  expect(history).toContain('輸出入・貿易収支の推移（年計 Cr）')
  expect(history).toMatch(/貿易収支<[^]*?-100 Cr/)
  expect(history).toContain('an-chart')
  for (const page of [detail, financial, trade, history])
    expect(page).not.toMatch(/米ドル|NaN|undefined|Infinity/)
  save.series = []
  expect(render('statistics', true)).toContain('2回分')
})
test('period production and intermediate costs use realized transaction amounts instead of multiplying averaged prices by units', () => {
  const w = createWorld(17)
  const b = w.bases.b0,
    p = b.plant!
  delete b.accounts
  p.made.fill(0)
  p.inputs.fill(0)
  p.made[0] = 10
  p.inputs[0] = 2
  p.price[0] = 3
  p.periodGross = products.map((_, i) => (i === 0 ? 50 : 0))
  p.periodInputs = products.map((_, i) => (i === 0 ? 15 : 0))
  const summary = productSummary([b])
  expect(summary.items[0].gross).toBeCloseTo((50 * 365.2425) / 30)
  expect(summary.industry.reduce((n, g) => n + g.cost, 0)).toBeCloseTo(
    (15 * 365.2425) / 30,
  )
  expect(summary.industry.reduce((n, g) => n + g.added, 0)).toBeCloseTo(
    (35 * 365.2425) / 30,
  )
})
test('inventory consolidates active forecasts without treating contract demand as a second order', () => {
  const world = createWorld(17)
  const [a, b, c] = Object.values(world.bases)
  for (const base of [a, b, c]) {
    const p = base.plant!
    p.forecast = products.map(() => 120)
    p.plan = products.map(() => 80)
    base.supplyOrders = products.map(() => 15)
  }
  c.status = 'abandoned'
  const summary = productSummary([a, b, c])
  expect(summary.items[0]).toMatchObject({
    forecast: 240,
    plan: 160,
    orders: 30,
  })
  const p = a.plant!
  p.used[0] = 30
  a.stock.water = 45
  p.forecast![1] = 1e-23
  p.plan![1] = 2e19
  world.accountsDay = world.day + 30
  const html = renderToStaticMarkup(
    <Accounts
      inventory
      part="detail"
      scope="base"
      id={a.id}
      save={{ world, series: [], version: 1 }}
      choose={() => {}}
      goNation={() => {}}
      openBase={() => {}}
    />,
  )
  for (const v of ['45日', '2,000京', '契約受注', '原価・採算'])
    expect(html).toContain(v)
  expect(html).not.toMatch(/NaN|undefined|Infinity|0\.00000000/)
  const details = renderToStaticMarkup(
    <CostPage
      world={world}
      bases={[a]}
      item={0}
      back={() => {}}
      openBase={() => {}}
    />,
  )
  for (const v of [
    '残り日数',
    '45日',
    'うち契約受注',
    '予測需要',
    '生産計画',
    '目標在庫',
  ])
    expect(details).toContain(v)
  delete p.plan
  delete p.forecast
  expect(productSummary([a]).items[0].forecast).toBeUndefined()
})
test('reports agreements by actual endpoint or contracting nation and allows the parent to place the trade summary first', () => {
  const world = createWorld(17)
  const [a, b, c] = Object.values(world.bases)
  world.usdPerCr = 2
  const agreement = {
    seller: a.ownerId,
    buyer: b.ownerId,
    from: a.id,
    to: b.id,
    item: 0,
    start: world.day,
    expires: world.day + 360,
    next: world.day + 30,
    interval: 30,
    quantity: 100,
    unitPrice: 25,
    ordered: 300,
    delivered: 210,
    inTransit: 80,
    renewals: 1,
    misses: 0,
    state: '有効' as const,
    reason: '荷受け済み',
  }
  world.agreements = {
    a: {
      ...agreement,
      deposit: 50,
      payment: {
        seller: 1,
        buyer: -1,
        deposit: 45,
        loading: 40,
        acceptance: 15,
      },
    },
    b: { ...agreement, state: '保留', reason: '封鎖中' },
    c: { ...agreement, state: '終了', reason: '満期' },
  }
  expect(
    regionalAgreements(world, 'base', a.id).map(([, v]) => v.state),
  ).toEqual(['有効', '保留', '終了'])
  expect(regionalAgreements(world, 'base', c.id)).toHaveLength(0)
  expect(regionalAgreements(world, 'nation', b.ownerId)).toHaveLength(3)
  expect(regionalAgreements(world, 'body', a.bodyId)).toHaveLength(3)
  const multiple = {
    ...world,
    deals: [],
    agreements: {
      ...world.agreements,
      d: { ...agreement, to: c.id, buyer: c.ownerId },
      domestic: { ...agreement, buyer: a.ownerId },
    },
  }
  for (const [scope, id] of [
    ['base', a.id],
    ['nation', a.ownerId],
  ] as const) {
    const result = partners(multiple, scope, id)
    expect(result.totals.map(([key]) => key)).toEqual([b.ownerId, c.ownerId])
    expect(result.contracts.get(b.ownerId)).toEqual(
      new Set(['有効', '保留', '終了']),
    )
    expect(result.recent).toEqual([])
  }
  const render = (externalTradeSummary = false) =>
    renderToStaticMarkup(
      <Accounts
        trade
        part="detail"
        scope="nation"
        id={a.ownerId}
        externalTradeSummary={externalTradeSummary}
        save={{ world, series: [], version: 1 }}
        choose={() => {}}
        goNation={() => {}}
        openBase={() => {}}
      />,
    )
  const html = render()
  for (const v of [
    '貿易額の概要',
    '供給契約一覧',
    '45% / 40% / 15%',
    '次便前金 100 Cr',
    '売り手 信用良好',
    '買い手 要注意',
    '契約単価',
    '50<small>Cr',
    '封鎖中',
    '納入率 70%',
    '210 / 300',
    '360日',
  ])
    expect(html).toContain(v)
  expect(html.indexOf('貿易額の概要')).toBeLessThan(
    html.indexOf('供給契約一覧'),
  )
  expect(render(true)).not.toContain('貿易額の概要')
  expect(
    renderToStaticMarkup(
      <TradeSummary world={world} id={a.ownerId} scope="nation" />,
    ),
  ).toContain('貿易額の概要')
})

test('uses provider-side service and infrastructure flows over the selected period without changing infrastructure assets', () => {
  const w = createWorld(2026)
  for (let d = 0; d < 30; d++) step(w)
  const b = w.bases.b0
  const closings = [1, 3].map((i) => {
    b.serviceSales = 10 * i
    for (const m of Object.values(b.serviceMarket!)) {
      m.clients = undefined
      m.remoteIncome = m.remoteExpense = m.remoteIn = 0
    }
    b.serviceMarket!.情報通信.remoteIncome = 2 * i
    b.academy!.spent = 0
    Object.assign(b.businessOffice!, { sales: 5 * i, purchases: 4 * i })
    Object.assign(b.infrastructure!, { publicCost: 7 * i, privateCost: 3 * i })
    return captureClosing(w)
  })
  const base = averagedWorld(w, summarize(closings)).bases.b0
  const groups = productSummary([base]).industry
  const row = (name: string) => groups.find((g) => g.name === name)!
  const annual = 365.2425 / 30
  expect(row('サービス').gross).toBeCloseTo(24 * annual)
  expect(row('企業向けサービス').added).toBeCloseTo(10 * annual)
  expect(row('企業のサービス投入').cost).toBeCloseTo(8 * annual)
  expect(row('インフラ').cost).toBeCloseTo(6 * annual)
  expect(row('インフラ').added).toBeCloseTo(14 * annual)
  expect(base.infrastructure!.publicCost).toBe(21)
})
