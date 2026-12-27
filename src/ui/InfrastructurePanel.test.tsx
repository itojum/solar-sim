import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createWorld, step } from '../sim'
import { InfrastructurePanel } from './InfrastructurePanel'

it('shows only settled local slots, sums before computing coverage and converts Cr once', () => {
  const w = createWorld(2026)
  const { b0: a, b1: b, b2: c, b3: d } = w.bases
  const view = () =>
    renderToStaticMarkup(<InfrastructurePanel bases={[a, b, c, d]} rate={10} />)
  delete a.infrastructure
  delete b.infrastructure
  c.unmanned = true
  d.status = 'abandoned'
  expect(view()).toBe('')
  const data = {
    capital: 200,
    capacity: 120,
    investment: 3,
    price: 1,
    publicUnits: 40,
    privateUnits: 35,
    publicCost: 40,
    privateCost: 35,
    demand: 100,
    coverage: 0.75,
    settled: true,
  }
  a.infrastructure = { ...data }
  b.infrastructure = { ...data, demand: 200, coverage: 0.375 }
  c.infrastructure = d.infrastructure = { ...data }
  const html = view()
  expect(html).toContain('直近の30日間・集計済み2拠点')
  expect(html).toContain('50%')
  expect(html).toContain('公共購入</td><td>80</td><td>800</td>')
  expect(html).toContain('民間購入</td><td>70</td><td>700</td>')
  expect(html).toContain('設備投資</td><td>―</td><td>60</td>')
})

it('does not mix opening estimates with live purchases', () => {
  const w = createWorld(0),
    b = w.bases.b0
  const view = () =>
    renderToStaticMarkup(<InfrastructurePanel bases={[b]} rate={w.usdPerCr!} />)
  expect(view()).toBe('')
  for (let d = 0; d < 30; d++) step(w)
  expect(view()).toContain('地域インフラ')
  expect(view()).not.toMatch(/NaN|Infinity|undefined/)
})
