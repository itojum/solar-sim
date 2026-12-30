import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { modeMonth } from './modeMonth'
import { reviewModes } from './operatorMode'
import { cooperative, splitLot } from './plots'
import { startEmployer } from './servicePlots'
import type { Base, World } from './types'

function factory(id: string, energy: number) {
  const shared = cooperative(15)
  splitLot(shared, '', 'firm', 3)
  splitLot(shared, '', 'stopped', 1)
  const [, firm, stopped] = shared.lots
  firm.employer = startEmployer()
  firm.employer.payroll = 9
  firm.result = -3
  firm.sales = 7
  stopped.stopped = true
  stopped.method = '省電力'
  const single = cooperative(16)
  single.lots[0].method = '標準'
  const mine = cooperative(6)
  mine.lots[0].method = '標準'
  return {
    id,
    factories: ['shared', 'single', 'mine', 'missing'],
    plots: { shared, single, mine },
    stock: { energy },
    reserves: { energy: 10 },
    plant: { stock: { 15: 10, 16: 0 }, target: { 15: 10, 16: 0 } },
  } as unknown as Base
}

it('reviews all workshops in one call, preserving operator settings and clearing stale modes', () => {
  const live = testEngine().world!
  const w = {
    seed: 13,
    companies: {
      firm: { id: 'firm' },
      stopped: { id: 'stopped' },
    },
  } as unknown as World
  const sites = [factory('b1', 0), factory('b2', 10)]
  const reference = structuredClone({ w, sites })
  for (const b of reference.sites) {
    reviewModes(reference.w, b, b.plots!.shared)
    reviewModes(reference.w, b, b.plots!.single)
  }
  modeMonth(live, w, [])
  expect(live.counts[243]).toBe(0)
  modeMonth(live, w, sites)
  expect(live.counts[243]).toBe(1)
  expect({ w, sites }).toStrictEqual(reference)
  expect(sites.map((b) => b.plots!.shared.lots[0].method)).toEqual([
    '省電力',
    '標準',
  ])
  expect(w.companies!.stopped.values).toBeUndefined()
})
