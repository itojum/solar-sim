import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { coldWorld } from './index'
import { settleAcademy } from './labs'
import * as academy from './monthlyAcademy'

it('月次の学校会計は直前の電力引落しを上書きせず、通常時は在庫と人材を照合できる', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const e = marketEngine()
  const { prepareAcademy } = academy
  let posted = 0
  const compare = vi.spyOn(academy, 'prepareAcademy').mockImplementation((...args) => {
    const plan = prepareAcademy(...args)
    if (!plan) return
    return {
      data: plan.data,
      post(b) {
        if (!b.academy?.active || !b.plant) return plan.post(b)
        const p = b.plant
        const opening = p.stock[2]
        p.stock[2] = opening + 1
        expect(plan.post(b)).toBe(false)
        expect(p.stock[2]).toBe(opening + 1)
        p.stock[2] = opening
        const expected = structuredClone(b)
        if (!plan.post(b)) return false
        settleAcademy(expected, w.factions[b.ownerId].knowledge?.count.automation)
        expect(b.academy).toStrictEqual(expected.academy)
        expect(structuredClone(b.businesses)).toStrictEqual(expected.businesses)
        expect(b.plant.stock).toEqual(expected.plant!.stock)
        expect(b.plant.inputs).toEqual(expected.plant!.inputs)
        expect(b.plant.used).toEqual(expected.plant!.used)
        expect(b.stock.energy).toBe(expected.stock.energy)
        posted++
        return true
      },
    }
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    compare.mockRestore()
  })
  productionMonth(w)
  expect(posted).toBeGreaterThan(0)
  expect(e.production.runs).toBe(1)
})
