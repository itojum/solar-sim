import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { bookSale } from './accounts'
import { payOffice, settleSpaceFreight } from './merchantOffice'
import { corporateTax } from './tax'
it('pays only accepted interplanetary delivery margins, net of the relay fee and senior claims', () => {
  const w = coldWorld(0),
    b = w.bases.b0,
    to = w.bases.b1
  to.ownerId = b.ownerId
  b.businesses = {
    商社: {
      reserves: 0,
      rate: 1,
      profit: 0,
      state: '稼働',
      reason: '',
      losses: 0,
    },
  }
  b.plots = {}
  b.plant!.price[0] = 1
  const deliver = () =>
    bookSale(w, b, to, 0, 1, 100, 60, b.ownerId, 20, 0, {
      owner: b.ownerId,
      amount: 4,
    })
  deliver()
  expect(b.office!.current.spaceFee ?? 0).toBe(0)
  to.bodyId = 'mars'
  deliver()
  expect(b.office!.current.spaceFee).toBeCloseTo(0.8)
  payOffice(b, 0)
  b.merchants = 0.5
  const initial = b.dividends ?? 0,
    margin = b.businesses.商社.profit
  settleSpaceFreight(b)
  settleSpaceFreight(b)
  const agent = b.businesses.宇宙輸送
  expect(agent.revenue).toBe(0.5)
  expect(b.merchants).toBe(0)
  expect(b.businesses.商社.profit).toBeCloseTo(margin - 0.5)
  expect(
    b.dividends! - initial + agent.reserves + corporateTax(agent.profit),
  ).toBeCloseTo(0.5)
})
