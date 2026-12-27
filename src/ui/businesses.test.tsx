import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { extension } from '../sim/basicCatalog'
import { install } from '../sim/capital'
import { factorySlots } from '../sim/factories'
import { products } from '../sim/products'
import { shipParts } from '../sim/industry'
import type { Business } from '../sim/types'
import { Businesses, BusinessDetail } from './Businesses'
import {
  enterpriseLedger,
  levelText,
  performanceTotals,
  sortedOffices,
} from './businessData'
import { date } from './common'
import { captureClosing, summarize, averagedWorld } from '../worker/periods'
const noop = () => {}
function fixture() {
  const world = createWorld(17)
  world.usdPerCr = 1
  const b = world.bases.b0
  // The fixture replaces every employer, including outstanding office orders.
  b.businessOffice = undefined
  b.factories = ['製鋼所', '食品工場', '化学薬品工場']
  b.facilities[5] = { type: '造船所', level: 2 }
  const example: Business = {
    rate: 1,
    profit: 60,
    tax: 12,
    revenue: 200,
    cost: 140,
    reserves: 25,
    capacity: 100,
    losses: 0,
    state: '稼働',
    reason: '採算確保',
    jobs: 25,
    workers: 22,
    method: '半自動化',
  }
  b.businesses = {
    製鋼所: example,
    食品工場: {
      ...example,
      tax: 0,
      rate: 0.5,
      profit: -20,
      revenue: 120,
      losses: 4,
      state: '減産',
      reason: '継続赤字で減産',
    },
    造船所: {
      ...example,
      tax: 0,
      rate: 0,
      profit: -5,
      revenue: 0,
      cost: 5,
      losses: 12,
      state: '休止',
      reason: '運転資金不足で休止',
    },
    医薬品工場: {
      ...example,
      tax: 0,
      state: '閉鎖',
      closedDay: world.day - 20,
      rate: 0,
      reserves: 0,
      profit: -100,
      revenue: 0,
      cost: 100,
      losses: 24,
      reason: '赤字継続・内部留保の枯渇',
    },
  }
  return { world, b }
}
it('counts active docks separately, keeps historical closures and excludes missing estimates from current totals', () => {
  const { world, b } = fixture()
  const ledger = enterpriseLedger(world, [b])
  expect(ledger).toMatchObject({
    factories: 3,
    basics: 5,
    slots: factorySlots(b, world.factions[b.ownerId]),
    yards: 1,
    docks: 1,
  })
  expect(ledger.rows).toHaveLength(11)
  const housing = ledger.rows.find((row) => row.name === '住宅')!
  expect(
    renderToStaticMarkup(
      <BusinessDetail world={world} row={housing} back={noop} />,
    ),
  ).toContain('帰属家賃')
  expect(performanceTotals(ledger.rows)).toEqual({
    reported: 3,
    closed: 1,
    profit: 35,
    tax: 12,
    reserves: 75,
    rate: 0.5,
  })
  expect(
    sortedOffices(ledger.rows, 'profit', true)
      .filter((r) => r.entry)
      .map((r) => r.name),
  ).toEqual(['医薬品工場', '食品工場', '造船所', '製鋼所'])
  expect(sortedOffices(ledger.rows, 'rate', false)[0].name).toBe('製鋼所')
  b.unmanned = true
  b.facilities[5] = { type: '自動造船所', level: 1 }
  expect(enterpriseLedger(world, [b]).yards).toBe(1)
  b.facilities[5].level = 0
  b.businesses!.造船所.state = '閉鎖'
  expect(enterpriseLedger(world, [b])).toMatchObject({
    yards: 0,
    factories: 3,
  })
})
it('shows staffing, methods, reserve gauges and closure reasons on the sortable ledger', () => {
  const { world, b } = fixture()
  const html = renderToStaticMarkup(
    <Businesses world={world} bases={[b]} openBase={noop} />,
  )
  for (const t of [
    '専用ドック',
    '施設一覧',
    '法人税（30日）',
    '12 Cr',
    '自動化率',
    '月間営業損益',
    '+35 Cr',
    '25%',
    '内部留保の充足率',
    '22 / 25 人',
    '運転資金不足で休止',
    '赤字継続・内部留保の枯渇',
    date(world.day - 20),
    'aria-sort="descending"',
    '初回集計待ち',
  ])
    expect(html).toContain(t)
  expect(html).not.toMatch(/<select|NaN|undefined/)
})
it('separates output and input economics from the list and handles assembly inputs for docks', () => {
  const { world, b } = fixture()
  b.factories!.push('銅鉱山')
  b.businesses!.銅鉱山 = { ...b.businesses!.製鋼所 }
  b.mineAgreements = {
    9: { seller: b.ownerId, monthly: 4, price: 108, expires: world.day + 360 },
  }
  b.oreLots = {
    9: {
      quantity: 4,
      value: 432,
      borrowed: 320,
      rate: 0.05,
      day: world.day,
      seller: b.ownerId,
    },
  }
  b.businesses!.製鋼所.advanced = 321
  b.businesses!.製鋼所.customerFunds = 125
  b.businesses!.製鋼所.merchantDue = 58
  b.businesses!.製鋼所.turnoverTrend = 200
  b.businesses!.製鋼所.earningsTrend = 5
  b.businesses!.製鋼所.losses = 0
  const rows = enterpriseLedger(world, [b]).rows
  const show = (name: string) =>
    renderToStaticMarkup(
      <BusinessDetail
        world={world}
        row={rows.find((r) => r.name === name)!}
        back={noop}
      />,
    )
  const factory = show('製鋼所')
  expect(factory).not.toContain('商社の出荷待ち在庫')
  expect(show('銅鉱山')).toContain('商社への継続納品')
  expect(show('銅鉱山')).toContain('商社の出荷待ち在庫')
  expect(show('銅鉱山')).toContain('432 Cr')
  for (const t of [
    '輸出の前受金',
    '125 Cr',
    '商社への未返済額',
    '58 Cr',
    '輸出向け信用枠の上限',
    '600 Cr',
    '輸出向け運転資金の借入残高',
    '321 Cr',
    '施設一覧に戻る',
    '法人税',
    '12 Cr',
    '税引後損益',
    '+48 Cr',
    '200 Cr',
    '140 Cr',
    '+60 Cr',
    '主要投入材',
    '1単位当たりの投入材',
    products[15].name,
    products[products[15].recipe[0][0]].name,
  ])
    expect(factory).toContain(t)
  expect(factory).not.toContain('施設の採算と稼働')
  const dock = show('造船所')
  for (const i of shipParts) expect(dock).toContain(products[i].name)
  expect(dock).toContain('造船所の在庫')
  expect(factory).not.toContain('造船所の在庫')
  expect(show('医薬品工場')).toContain('閉鎖時の記録')
})
it('keeps unreported legacy facilities distinct from zero-profit sites', () => {
  const { world, b } = fixture()
  delete b.businesses
  const rows = enterpriseLedger(world, [b]).rows
  expect(performanceTotals(rows).profit).toBeUndefined()
  expect(performanceTotals(rows).tax).toBeUndefined()
  expect(rows.every((row) => row.state === '未集計')).toBe(true)
  expect(
    renderToStaticMarkup(<Businesses world={world} bases={[b]} />),
  ).not.toMatch(/NaN|undefined/)
})
it('separates basic facilities and orbital transport from factory and dock slots', () => {
  const { world, b } = fixture()
  b.facilities[1].level = 8
  b.businesses![b.facilities[1].type] = {
    ...b.businesses!.製鋼所,
    profit: 100,
    tax: 20,
  }
  const ledger = enterpriseLedger(world, [b])
  expect(ledger).toMatchObject({ basics: 5, yards: 1, factories: 3 })
  expect(performanceTotals(ledger.rows).tax).toBe(32)
  const ore = ledger.rows.find((row) => row.name === b.facilities[1].type)!
  expect(ore.name).toBe(b.facilities[1].type)
  expect(sortedOffices(ledger.rows, 'level', false)[0].name).toBe(ore.name)
  const mining = renderToStaticMarkup(
    <BusinessDetail world={world} row={ore} back={noop} />,
  )
  for (const text of ['Lv.6', '金属の生産 / 日', '20 Cr', '+80 Cr'])
    expect(mining).toContain(text)
  expect(mining).toContain('自家消費')
})
it('shows current advertised pay, staffing against required positions and the last payroll independently', () => {
  const { b, world } = fixture()
  world.usdPerCr = 10000000
  Object.assign(b.businesses!.製鋼所, {
    wage: 0.0000135,
    workers: 18,
    jobs: 25,
    openings: 20,
    payroll: 70,
  })
  const row = enterpriseLedger(world, [b]).rows.find(
    (x) => x.name === '製鋼所',
  )!
  const html = renderToStaticMarkup(
    <BusinessDetail world={world} row={row} back={noop} />,
  )
  for (const t of [
    '18 / 25 人',
    '20 人',
    '90%',
    '募集月給',
    '135 Cr',
    '定員は全稼働時の雇用枠です。',
    '給与費（30日）',
    '7億 Cr',
    '50%',
  ])
    expect(html).toContain(t)
  const table = renderToStaticMarkup(<Businesses world={world} bases={[b]} />)
  expect(table).toContain('18 / 25 人')
  // These belong to the page of the facility, not to the list.
  expect(table).not.toMatch(/募集月給|定員充足率|給与費|連続不採算|超過/)
})

it('shows one selected-period facility subsidy total in detail without exposing internal allocation rules', () => {
  const { world, b } = fixture()
  world.usdPerCr = 2
  world.factions[b.ownerId].subsidyBudget = {
    requested: 200,
    paid: 100,
    limit: 100,
    opening: false,
  }
  const facility: Business = (b.businesses!.浄水施設 = {
    ...b.businesses!.製鋼所,
    grant: {
      reason: '生活必需品の供給維持・国の予算上限',
      rate: 0.56,
      request: 40,
      paid: 15,
    },
    subsidy: 3,
  })
  const first = captureClosing(world)
  facility.subsidy = 15
  function detail(w: typeof world) {
    const row = enterpriseLedger(w, [w.bases[b.id]]).rows.find(
      (r) => r.name === '浄水施設',
    )!
    return renderToStaticMarkup(
      <BusinessDetail world={w} row={row} back={noop} />,
    )
  }
  const current = detail(world)
  const averaged = detail(
    averagedWorld(world, summarize([first, captureClosing(world)])),
  )
  expect(current).toContain('企業補助金（30日） <b>30 Cr</b>')
  expect(averaged).toContain('企業補助金（30日） <b>18 Cr</b>')
  for (const page of [current, averaged]) {
    expect(page.match(/補助/g)).toHaveLength(1)
    expect(page).not.toMatch(/申請|判定|交付額|予算上限|供給維持|支援終了|56%/)
  }
  const list = renderToStaticMarkup(<Businesses world={world} bases={[b]} />)
  expect(list).not.toMatch(/補助|申請|判定|予算上限|供給維持/)
  delete facility.grant
  facility.subsidy = 0
  expect(detail(world)).toContain('企業補助金（30日） <b>0 Cr</b>')
  delete facility.subsidy
  expect(detail(world)).not.toContain('企業補助金')
})

it('distinguishes specialist requirements from paid headcount during a shutdown', () => {
  const { world, b } = fixture()
  const yard = b.businesses!.造船所
  Object.assign(yard, {
    workers: 20,
    openings: 0,
    specialists: 7,
    hired: 0,
    departures: 2,
    dismissed: 0,
  })
  const list = renderToStaticMarkup(<Businesses world={world} bases={[b]} />)
  for (const label of ['人材区分', '高度人材 ', '一般人材のみ'])
    expect(list).toContain(label)
  const row = enterpriseLedger(world, [b]).rows.find(
    (r) => r.name === '造船所',
  )!
  const details = () =>
    renderToStaticMarkup(<BusinessDetail world={world} row={row} back={noop} />)
  const html = details()
  for (const label of [
    '高度人材の雇用 / 必要数',
    '7 人 / 0 人',
    '新規採用',
    '自然退職',
    '解雇',
    '必要人員を超える雇用',
  ])
    expect(html).toContain(label)
  expect(html).not.toMatch(/NaN|undefined|Infinity/)
  row.state = yard.state = '閉鎖'
  const closed = details()
  expect(closed).not.toContain('必要人員を超える雇用')
  expect(closed).not.toContain('雇用保護')
  b.unmanned = true
  expect(details()).not.toContain('高度人材の雇用 / 必要数')
})
it('states the size of every operation as one level', () => {
  const { world, b } = fixture()
  const books = b.businesses!
  const [plant] = b.factories!
  const farm = b.facilities[3]
  farm.level = 4
  books[plant] = { ...books[plant], state: '稼働', expansion: 0 }
  books[farm.type] = { ...books[farm.type], state: '稼働' }
  const level = (name: string) =>
    enterpriseLedger(world, [b]).rows.find((x) => x.name === name)!.level
  expect(level(plant)).toBe(1)
  for (let n = 1; n < 30; n++) {
    for (const name of [plant, farm.type]) install(b, books[name], 1, extension)
    expect(level(plant)).toBe(1 + n)
  }
  // A city's utilities open at grade 3, which reads as Lv.1.
  expect(level(farm.type)).toBe(2 + 29)
  expect(levelText(12)).toBe('Lv.12')
})

it('shows merchant activity, payroll and borrowing separately from the mine', () => {
  const { world, b } = fixture()
  b.businesses!.商社 = { ...b.businesses!.製鋼所, payroll: 9, disbursed: 8 }
  const last = {
    imports: 3,
    exports: 4,
    purchases: 5,
    sales: 6,
    rent: 1,
    advances: -2,
  }
  b.office = { posts: 2, idle: 0, current: { ...last }, last }
  const row = enterpriseLedger(world, [b]).rows.find(
    (row) => row.name === '商社',
  )!
  const html = renderToStaticMarkup(
    <BusinessDetail row={row} world={world} back={noop} />,
  )
  for (const label of [
    '鉱山仕入れ（月）',
    '前受金純増減（月）',
    '出荷待ち在庫',
    '仕入れ借入残高',
    '実支給額',
    '商社口座',
  ])
    expect(html).toContain(label)
})

it('keeps office contracts separate from merchant accounts and household services', () => {
  const world = createWorld(2026)
  for (let d = 0; d < 30; d++) step(world)
  const b = Object.values(world.bases).find(
    (base) => (base.businessOffice?.sales ?? 0) > 0,
  )!
  const ledger = enterpriseLedger(world, [b])
  const row = ledger.rows.find((r) => r.name === 'オフィス')!
  expect(row.entry!.revenue).toBe(b.businessOffice!.sales)
  const html = renderToStaticMarkup(
    <BusinessDetail world={world} row={row} back={noop} />,
  )
  expect(html).toContain('遠隔受託額')
  expect(html).toContain('バックオフィス')
  expect(html).toContain('経理・人事・総務・法務・経営管理')
  expect(html).not.toMatch(/商社口座|家計からの受注|物資を保管する施設|NaN/)
})

it('shows cumulative guarantee losses on a closed merchant even without the last monthly statement', () => {
  const { world, b } = fixture()
  b.businesses!.商社 = { ...b.businesses!.製鋼所, state: '閉鎖' }
  b.office = undefined
  const row = enterpriseLedger(world, [b]).rows.find((r) => r.name === '商社')!
  const render = () =>
    renderToStaticMarkup(<BusinessDetail world={world} row={row} back={noop} />)
  expect(render()).not.toContain('立替金の貸倒損失')
  b.merchantRefundLoss = 209
  expect(render()).toContain('立替金の貸倒損失（累計）')
  expect(render()).toContain('209')
})
