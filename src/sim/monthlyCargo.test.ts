import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { openBank } from './credit'
import { factoryLayout } from './factories'
import { coldWorld } from './index'
import * as cargo from './monthlyCargo'
import { deliver, factoryStock } from './sales'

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
      const i = layout.items[k]
      if (i % 2 === 0) {
        const s = factoryStock(b)
        ;(s.aboard ??= Array(40).fill(0))[i] = 2
        ;(s.transit ??= Array(40).fill(0))[i] = 2
        ;(s.transitValue ??= Array(40).fill(0))[i] = 1
        deliver(b, i, 2, 1)
      }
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
  let adopted = 0, repaid = 0
  const spy = vi.spyOn(cargo, 'prepareCargo').mockImplementation((...args) => {
    const [world, markets, reviews, start, output] = args
    const legacy = prepareCargo(world, markets, reviews, start)
    expect(Array.isArray(legacy.rows)).toBe(true)
    const next = output?.[legacy.rows.length]
    if (output) {
      // Simulate an old month in the same allocation. The host writes
      // only inputs, so Zig must never rely on a cleared output slot.
      output.fill(reference ? 0 : NaN, 0, legacy.rows.length)
    }
    const prepared = prepareCargo(...args)
    expect(prepared.rows.length).toBe(legacy.rows.length)
    if (output) expect(prepared.rows).toBeInstanceOf(Float64Array)
    if (output && prepared.rows instanceof Float64Array) {
      expect(prepared.rows.buffer).toBe(output.buffer)
      expect(prepared.rows.byteOffset).toBe(output.byteOffset)
      expect(output[prepared.rows.length]).toBe(next)
      if (reference) expect(Array.from(prepared.rows)).toEqual(legacy.rows)
    }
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
        review.accounts.cargo.repay = (x, received, balance, cash) => {
          const quote = apply.repay!
          expect(quote(x, received, balance, cash + 1)).toBeUndefined()
          const paid = quote(x, received, balance, cash)
          if (paid !== undefined) {
            repaid++
            expect(paid).toBe(Math.min(received, balance, cash))
            expect(quote(x, received, balance, cash)).toBeUndefined()
          }
          return paid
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
  expect(repaid).toBeGreaterThan(0)
  expect(JSON.stringify(w.bases) === JSON.stringify(expected.bases)).toBe(true)
  for (const id in w.factions) expect(w.factions[id].bank).toEqual(expected.factions[id].bank)
})
