import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { closeIncomeAccounts, incomeBands } from '../sim/incomeAssets'
import { IncomePanel } from './IncomePanel'

it('shows the five bands at the latest closing, with no fabricated legacy observations', () => {
  const world = createWorld(0)
  const bases = [world.bases.b0, world.bases.b1]
  const view = () =>
    renderToStaticMarkup(<IncomePanel bases={bases} rate={world.usdPerCr!} />)
  closeIncomeAccounts(world)
  const table = view()
  for (const name of [
    ...incomeBands,
    '純資産',
    '住宅ローン',
    '国債',
    '銀行持分',
  ])
    expect(table).toContain(name)
  expect(table).not.toMatch(/NaN|Infinity|undefined/)
  delete bases[1].households!.groups[0].incomeRecord
  expect(view()).toContain('次の家計決算')
})
