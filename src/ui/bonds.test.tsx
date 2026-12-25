import { renderToStaticMarkup } from 'react-dom/server'
import { it, expect } from 'vitest'
import { createWorld, step } from '../sim'
import { Finance } from './Finance'

it('shows credit risk, issuance, original lenders, maturity, relief and tax decisions in fiscal detail only', () => {
  const world = createWorld(77)
  for (let d = 0; d < 60; d++) step(world)
  const f = world.factions.f0,
    t = f.budget!.finance!
  world.usdPerCr = 4
  t.cash = 179
  t.premium = 0.031
  t.policy = '景気対策'
  const render = (part: 'statistics' | 'detail') =>
    renderToStaticMarkup(
      <Finance
        mode="財政"
        part={part}
        id={f.id}
        save={{ world, version: 1, series: [] }}
      />,
    )
  const detail = render('detail')
  for (const label of [
    '国債と金融',
    '信用プレミアム',
    '3.1%',
    '企業補助金',
    '金融機関',
    '家計',
    'うち借換',
    '次回償還日',
    '利息受取',
    '元本減免による損失',
    '景気対策',
    '716',
    '引受不足額',
  ]) {
    expect(detail).toContain(label)
  }
  expect(detail).not.toMatch(/undefined|NaN|Infinity|米ドル/)
  expect(t.cash).toBe(179)
  const graphs = render('statistics')
  expect(graphs).toContain('歳入・歳出の推移')
  expect(graphs).not.toContain('投資家別の国債保有')
})
