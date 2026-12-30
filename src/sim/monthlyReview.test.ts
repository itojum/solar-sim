import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { coldWorld } from './index'
import * as reviews from './monthlyReview'
import { plantLines } from './pitLines'
import { fullOverhead } from './processing'
import { normal, processRecipe, siteRestriction } from './products'

it('出荷後の工場審査を実在庫・設備更新後の能力で照合し、変化した項目だけ再審査する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const e = marketEngine()
  const { prepareReview } = reviews
  let checked = 0
  let regional = 0
  const spy = vi
    .spyOn(reviews, 'prepareReview')
    .mockImplementation((...args) => {
      const [b, f, district] = args
      const plan = prepareReview(...args)
      if (!plan) return
      const report = plan.report
      plan.report = (...query) => {
        const row = report(...query)
        if (!row) return
        const [, i, scale, shop, workplace, branches] = query
        const p = b.plant!
        const allowed = branches
          ? branches.some(({ site }) => !siteRestriction(site, f, i))
          : !siteRestriction(b, f, i, workplace?.gear?.levels)
        const rate = shop?.rate ?? 1
        const lines = plantLines(b, shop)
        const fixed = fullOverhead(scale, i, lines)
        const need = p.target[i] - p.stock[i]
        let inputs = 0
        let ready = true
        for (const [id, qty] of processRecipe(b, i, workplace)) {
          inputs += qty * p.price[id]
          ready &&= p.stock[id] > 0
        }
        const wanted = allowed && need > 0 && p.price[i] > inputs * 1.05
        const materials = wanted
          ? inputs * Math.min(scale * lines * normal[i], need)
          : 0
        let batch = wanted
          ? inputs *
            Math.min(Math.max(scale * normal[i], p.available![i]), need)
          : 0
        if (allowed && (rate || need > 0)) batch += inputs * p.made[i]
        expect(row).toEqual({
          allowed,
          fixed,
          overhead: fixed * (0.3 + 0.7 * rate),
          materials,
          batch,
          wanted,
          opportunity:
            allowed &&
            !rate &&
            need > 0 &&
            ready &&
            b.stock.energy > 0 &&
            b.damage < 0.65,
          critical: allowed && !!b.recovery && i >= 34 && i <= 36 && need > 0,
        })
        if (district) regional++
        if (!checked++) {
          const before = p.stock[i]
          p.stock[i] = before + 1
          expect(report(...query)).toBeUndefined()
          p.stock[i] = before
          expect(report(...query)).toEqual(row)
        }
        return row
      }
      return plan
    })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    spy.mockRestore()
  })
  productionMonth(w)
  expect(e.production.runs).toBe(1)
  expect(checked).toBeGreaterThan(0)
  expect(regional).toBeGreaterThan(0)
})
