import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { openBank } from './credit'
import { factoryLayout } from './factories'
import { coldWorld } from './index'
import * as cargo from './monthlyCargo'

it('工場の貨物融資を売上の後に一度だけ記帳し、残高が変わった支店は再審査する', ({
  onTestFinished,
}) => {
  const opening = coldWorld(0)
  productionMonth(opening)
  const w = structuredClone(opening)
  w.day += 30
  // An old loan must be reviewed even if its original cargo is gone.
  for (const b of Object.values(w.bases)) {
    const f = w.factions[b.ownerId]
    if (!f) continue
    const bank = (f.bank ??= Object.assign(openBank(), { cash: 1000, equity: 1000 }))
    const layout = factoryLayout(b)
    for (let k = 0; k < layout.items.length; k++) {
      const name = layout.names[k]
      const x = b.businesses?.[name]
      if (!x || x.state === '閉鎖' || x.advanced || layout.items[k] < 5) continue
      bank.loans += 1
      bank.cash -= 1
      x.reserves += 1
      x.advanced = 1
      bank.book.push({
        base: b.id, name, principal: 1, balance: 1, rate: bank.rate,
        cargo: true, missed: 0, stake: 0, age: 0,
      })
    }
  }
  const expected = structuredClone(w)
  const engine = marketEngine()
  const { prepareCargo } = cargo
  let reference = true
  let adopted = 0
  const spy = vi.spyOn(cargo, 'prepareCargo').mockImplementation((...args) => {
    const prepared = prepareCargo(...args)
    const { forecast } = prepared
    prepared.forecast = (out) => {
      if (reference) return
      forecast(out)
      for (const review of args[2]) {
        const apply = review?.accounts.cargo
        if (!review || !apply) continue
        review.accounts.cargo = (...q) => {
          const x = q[3]
          const bank = q[1].bank!
          if (!adopted) {
            const opening = x.reserves
            const cash = bank.cash
            x.reserves += 1
            expect(apply(...q)).toBe(false)
            expect(bank.cash).toBe(cash)
            x.reserves = opening
          }
          if (!apply(...q)) return false
          adopted++
          expect(apply(...q)).toBe(false)
          return true
        }
      }
    }
    return prepared
  })
  setEngine(engine)
  onTestFinished(() => {
    setEngine(undefined)
    spy.mockRestore()
  })
  productionMonth(expected)
  reference = false
  productionMonth(w)
  expect(engine.production.runs).toBe(2)
  expect(adopted).toBeGreaterThan(0)
  expect(JSON.stringify(w.bases) === JSON.stringify(expected.bases)).toBe(true)
  for (const id in w.factions) expect(w.factions[id].bank).toEqual(expected.factions[id].bank)
})
