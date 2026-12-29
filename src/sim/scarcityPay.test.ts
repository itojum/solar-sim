import { expect, it } from 'vitest'
import { createWorld } from './index'
import { scarcityPay } from './labor'
import { specialistShare } from './employment'
import { serviceWork } from './services'

it('bounds scarcity offers by actual earnings and stops them at full stocks', () => {
  const b = createWorld(168).bases.b0
  const x = b.businesses!.農場
  Object.assign(x, {
    workers: 100,
    openings: 200,
    wage: 10,
    profit: 400,
    earningsTrend: 500,
    arrears: 0,
  })
  b.labor!.payroll = 50 * b.labor!.employed
  b.plant!.target[3] = 100
  b.plant!.stock[3] = 0
  expect(scarcityPay(b, '農場', x, 0.5, 10)).toBe(11)
  b.plant!.stock[3] = 100
  expect(scarcityPay(b, '農場', x, 0.5, 10)).toBe(10)
})
it('requires supervisors as retail grows and excludes imported work', () => {
  const b = createWorld(168).bases.b0
  const name = '商業・生活支援'
  const m = b.serviceMarket![name]
  Object.assign(m, {
    orders: 100,
    served: 100,
    price: 2,
    remoteIncome: 0,
    remoteIn: 60,
    clients: undefined,
  })
  expect(serviceWork(b, name, 1, 40).demand).toBe(80)
  b.businesses![name].workers = b.labor!.force / 2
  expect(specialistShare(name, b)).toBeGreaterThanOrEqual(0.06)
})
