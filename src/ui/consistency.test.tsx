import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { relationKey, empty } from '../sim/core'
import { captureClosing, summarize } from '../worker/periods'
import { creditAmount, headcount, percentPoints } from './credits'
import { supplyStatus } from './supplyStatus'
import { CostPage, Accounts } from './Accounts'
import { LaborStats } from './LaborStats'
import { Living } from './Living'
import { start, visit } from './navigation'
import Analysis from './Analysis'
import { PageSize } from './Pages'

const noop = () => {}
function closed() {
  const w = createWorld(11)
  for (let n = 0; n < 30; n++) step(w)
  return w
}
it('keeps integer head counts, three-digit large amounts and tiny positive rates distinct from zero', () => {
  expect(creditAmount(339432770919841.5)).toBe('339兆')
  expect(creditAmount(1e16)).toBe('1京')
  expect(headcount(19.47)).toBe('19 人')
  expect(headcount(3456.67)).toBe('3,457 人')
  expect(percentPoints((100 * 19) / 849000000)).toBe('<0.01%')
  expect(percentPoints(0, true)).toBe('0.00%')
})
it('keeps the household population at opening next to post-recruitment employment for the same scope', () => {
  const world = closed(),
    b = world.bases.b0
  b.households!.groups[2].population = 69000
  Object.assign(b.labor!, {
    force: 849000000,
    employed: 842850000,
    unemployed: 6150000,
  })
  const html = () =>
    renderToStaticMarkup(
      <LaborStats
        part="detail"
        save={{ world, version: 1, series: [] }}
        bases={[b]}
        id={b.id}
      />,
    )
  const view = html()
  expect(view).toContain('期首人口')
  expect(view).toContain('6.9万 人')
  expect(view).toContain('採用・解雇後')
  expect(view.match(/615万 人/g)?.length).toBeGreaterThanOrEqual(2)
  Object.assign(b.labor!, { employed: 848999981, unemployed: 19 })
  expect(html()).toContain('19 人')
  expect(renderToStaticMarkup(<Living bases={[b]} />)).toContain('&lt;0.01%')
})
it('shows the averaged balance and names its period on both fiscal pages', () => {
  const world = closed()
  world.usdPerCr = 2
  const budget = world.factions.f0.budget!
  budget.balance = 100
  const prior = captureClosing(world)
  budget.balance = -10
  const average = summarize([prior, captureClosing(world)])
  for (const [page, part] of [
    ['基本情報', '政治'],
    ['財政', '収支'],
  ]) {
    const nav = visit(start, {
      section: '国別統計',
      page,
      part,
      nation: 'f0',
    })
    const view = renderToStaticMarkup(
      <Analysis
        nav={nav}
        save={{ world, version: 1, series: [], average }}
        navigate={noop}
        jump={noop}
        send={noop}
        openShip={noop}
        openBase={noop}
      />,
    )
    expect(view).toMatch(/>90(<| Cr)/)
    expect(view).toContain('直近2期')
    expect(view).not.toContain('-20 Cr')
  }
})
it('explains a stranded fertilizer forecast with actual production and trading rules without mutating stocks', () => {
  const w = closed(),
    b = w.bases.b0,
    a = w.bases.b1,
    i = 20
  w.bases = { b0: b, b1: a }
  const p = b.plant!,
    q = a.plant!
  b.factories = []
  p.forecast![i] = 171200
  p.made[i] = p.stock[i] = p.used[i] = b.accounts!.incoming[i] = 0
  p.target[i] = 200000
  q.stock[i] = 0
  expect(supplyStatus(w, b, i)).toMatchObject({
    label: '在庫なし',
    short: true,
    sourcing: '供給可能な余剰なし',
    horizon: 0,
  })
  const html = renderToStaticMarkup(
    <PageSize.Provider value={40}>
      <Accounts
        inventory
        part="detail"
        save={{ world: w, version: 1, series: [] }}
        scope="base"
        id={b.id}
        choose={noop}
        goNation={noop}
        openBase={noop}
      />
    </PageSize.Provider>,
  )
  expect(html).toContain('供給可能な余剰なし')
  expect(html).toContain('17.1万')
  const details = renderToStaticMarkup(
    <CostPage world={w} bases={[b]} item={i} openBase={noop} back={noop} />,
  )
  expect(details).toContain('肥料は共通投入材')
  expect(details).toContain('予測需要で 0日分')
  a.stock = { ...a.reserves }
  q.target[i] = 1000
  q.stock[i] = 10000
  q.used[i] = 0
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = -85
  expect(supplyStatus(w, b, i)?.sourcing).toContain('禁輸')
  w.relations[key] = 85
  p.price[i] = 0.01
  q.price[i] = 1
  expect(supplyStatus(w, b, i)?.sourcing).toContain('採算')
  p.price[i] = 100
  q.unitCost![i] = 1
  expect(supplyStatus(w, b, i)?.sourcing).toContain('候補')
  w.ships.h1 = {
    id: 'h1',
    name: '試験',
    ownerId: a.ownerId,
    bodyId: 'earth',
    targetId: b.id,
    kind: 'cargo',
    cargo: empty(),
    dvLeft: 0,
    strength: 0,
    passengers: 0,
    contract: {
      item: i,
      quantity: 12,
      buyer: b.ownerId,
      cost: 2,
      unitPrice: 4,
    },
  }
  expect(supplyStatus(w, b, i)?.sourcing).toContain('12 単位を輸送中')
  expect(q.stock[i]).toBe(10000)
  expect(p.stock[i]).toBe(0)
  p.stock[i] = 200
  p.used[i] = 0.2
  expect(supplyStatus(w, b, i)).toMatchObject({
    days: 30000,
    slow: true,
    short: true,
  })
})
