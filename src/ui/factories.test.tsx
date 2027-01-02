import { material } from '../sim/materialId'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { empty } from '../sim/core'
import { factoryFor, factorySlots, landUsed } from '../sim/factories'
import { Businesses } from './Businesses'
import { enterpriseLedger } from './businessData'
import { facilityFor, itemCondition, installation } from './factoryView'
import { Settlement } from './Settlement'
import { Markets } from './Markets'
import { CostPage } from './Accounts'
import { date } from './common'
import type { Save } from '../worker/types'
const noop = () => {}
function setup() {
  const world = createWorld(17)
  const b = world.bases.b0,
    f = world.factions[b.ownerId]
  const save: Save = { world, series: [], version: 4 }
  const factory = factoryFor(15)!
  b.factories = [factory]
  b.stock = { ...b.reserves }
  // The opening export auction can exhaust this city’s construction stock.
  b.plant!.stock[material] = 10
  b.plant!.made[15] = 28
  b.plant!.made[16] = 12
  b.factoryProjects = [
    {
      name: factoryFor(35)!,
      progress: 2,
      months: 15,
      cost: { ...empty(), metal: 720, energy: 400 },
    },
  ]
  b.recovery = true
  b.recycling = {
    count: 3,
    metal: 75,
    last: world.day - 14,
    reason: '耐用限界',
  }
  return { save, world, b, f, factory }
}
it('counts each plant once while distinguishing present restrictions from actual prior production', () => {
  const { world, b, f, factory } = setup()
  expect(factory).not.toBe(factoryFor(16))
  expect(
    enterpriseLedger(world, [b]).rows.filter((r) => r.name === factory),
  ).toHaveLength(1)
  expect(itemCondition(b, f, 15)).toMatchObject({
    factory,
    made: 28,
    activity: '稼働実績あり',
    state: '設置済み',
  })
  expect(itemCondition(b, f, 35).state).toBe('建設中')
  b.plant!.stock[material] = 0
  expect(itemCondition(b, f, 35).state).toBe('工事中断')
  b.plant!.stock[material] = 10
  const reason = itemCondition(b, f, 15).reason
  b.damage = 0.9
  expect(itemCondition(b, f, 15).reason).toBe(reason)
  b.damage = 1
  expect(itemCondition(b, f, 15).reason).toContain('修復')
  expect(
    enterpriseLedger(world, [b]).rows.filter((r) => r.name === factory),
  ).toHaveLength(1)
  expect(facilityFor(b, 0)).toBe(b.facilities[0].type)
  expect(installation(b, facilityFor(b, 0))).toBe('設置済み')
  b.factories = []
  expect(installation(b, factory)).toBe('未設置')
  delete b.factories
  expect(installation(b, factory)).toBe('未記録')
})
it('reports the construction bill, available slots, recovery policy and cumulative hull salvage', () => {
  const { save, b, f } = setup()
  const overview = renderToStaticMarkup(
    <Settlement
      save={save}
      base={b}
      goBody={noop}
      goNation={noop}
      openBase={noop}
      goFacilities={noop}
    />,
  )
  expect(overview).not.toMatch(/産業分業|施設と稼働状況|bizBoard|事業所/)
  expect(overview).toContain('施設一覧')
  const html = renderToStaticMarkup(
    <Businesses world={save.world} bases={[b]} />,
  )
  for (const label of [
    '主産業',
    '建設計画',
    '自動化率',
    '維持費の充足率',
    '造船所',
    '1 件',
    landUsed(b).toFixed(1) + ' / ' + factorySlots(b, f),
    '<td>51.7</td>',
    '2 / 15',
    '復旧優先',
    '180日',
    '耐用限界',
    date(b.recycling!.last),
    '累計 3 隻',
    '回収金属 75',
  ])
    expect(html).toContain(label)
  expect(html).not.toMatch(/産業分業|工場別の生産条件|事業所/)
  expect(html).not.toMatch(/NaN|undefined/)
})
it('shows regional factories before the first market update and item-specific construction status in unit costs', () => {
  const { save, world, b, factory } = setup()
  const market = () =>
    renderToStaticMarkup(
      <Markets save={save} body="earth" openShip={noop} openBase={noop} />,
    )
  expect(market()).not.toMatch(/bizBoard|工業設備|必要施設を調べる品目/)
  delete world.markets
  expect(market()).toContain('取引可能な市場がありません')
  const region = renderToStaticMarkup(
    <Businesses world={world} bases={[b, world.bases.b1]} openBase={noop} />,
  )
  for (const t of [factory, '必要施設を調べる品目', '耐用限界', '拠点別の設備'])
    expect(region).toContain(t)
  const costs = renderToStaticMarkup(
    <CostPage
      world={world}
      bases={[b]}
      openBase={noop}
      item={35}
      back={noop}
    />,
  )
  for (const label of [factoryFor(35)!, '建設中', '2 / 15 期', '復旧優先'])
    expect(costs).toContain(label)
})
it('shows a halted project and its cause without erasing completed work', () => {
  const { world, b, f } = setup()
  b.damage = 0.5
  expect(itemCondition(b, f, 35).state).toBe('工事中断')
  const summary = renderToStaticMarkup(<Businesses world={world} bases={[b]} />)
  const region = renderToStaticMarkup(
    <Businesses world={world} bases={[b, world.bases.b1]} openBase={noop} />,
  )
  const costs = renderToStaticMarkup(
    <CostPage
      world={world}
      bases={[b]}
      openBase={noop}
      item={35}
      back={noop}
    />,
  )
  for (const html of [summary, region, costs]) {
    expect(html).toContain('施設の修復を優先')
    expect(html).toContain('2 / 15')
  }
})
