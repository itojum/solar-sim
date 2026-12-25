import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { coldWorld, step } from '../sim'
import { HouseholdPanel } from './HouseholdPanel'
import { strata } from '../sim/households'
it('shows only occupied household accounts and separates current savings from consumption', () => {
  const w = coldWorld(2026)
  const display = () =>
    renderToStaticMarkup(
      <HouseholdPanel bases={Object.values(w.bases)} rate={w.usdPerCr ?? 1} />,
    )
  expect(display()).toBe('')
  for (let i = 0; i < 30; i++) step(w)
  const text = display()
  for (const name of [
    ...strata,
    '税込消費',
    '期末預貯金',
    '平均失業期間',
    '家族内移転',
    '貧困率',
    'ジニ係数',
    '生活上の要求量',
    '技術 ＋',
    '都市化 ＋',
    'サービス充足率',
  ])
    expect(text).toContain(name)
  expect(text).not.toMatch(/NaN|Infinity|undefined/)
})
