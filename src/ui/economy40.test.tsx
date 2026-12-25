import { expect, test } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { Accounts } from './Accounts'
import { HouseholdPanel } from './HouseholdPanel'
import { ProductionMethod } from './ProductionMethod'

test('shows bank reporting period, lot grades and per-capita durable assets in details', () => {
  const world = createWorld(2026)
  for (let i = 0; i < 90; i++) step(world)
  const b = world.bases.b0,
    f = world.factions[b.ownerId]
  const html = renderToStaticMarkup(
    <>
      <Accounts
        part="detail"
        scope="nation"
        id={f.id}
        save={{ world, version: 1, series: [] }}
        choose={() => {}}
        goNation={() => {}}
        openBase={() => {}}
      />
      <HouseholdPanel bases={[b]} rate={world.usdPerCr!} />
      <ProductionMethod b={b} f={f} name="消費財工場" rate={world.usdPerCr!} />
    </>,
  )
  for (const label of [
    '民間投資と銀行',
    '国内融資残高',
    '直近90日分',
    '1人当たり実質GDP',
    '品質指数',
    '予備貯蓄の目標',
    '耐久財／千人',
  ])
    expect(html.includes(label), label).toBe(true)
  expect(html).not.toMatch(/Infinity|NaN|undefined|産業集積/)
})
