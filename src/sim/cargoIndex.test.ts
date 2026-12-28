import { expect, it } from 'vitest'
import { openBank, repayCargo, withLoanIndex } from './credit'
import { createWorld } from './index'

it('finds the first cargo loan appended during clearing, excluding pits and other sites', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  const shop = Object.values(b.businesses!)[0]
  shop.advanced = 8
  shop.reserves = 20
  shop.arrears = 0
  b.businesses = { A: shop }
  const loan = {
    base: b.id,
    name: 'A',
    balance: 8,
    principal: 8,
    rate: 0.01,
    missed: 0,
    stake: 0,
    age: 0,
    cargo: true,
  }
  for (let i = 0; i < 25; i++) bank.book.push({ ...loan, base: 'b1' })
  bank.book.push({ ...loan, pit: true }, { ...loan, name: 'B' })
  const repay = () => repayCargo(b, f, 'A', shop, 2)
  withLoanIndex(() => {
    repay()
    expect(shop.reserves).toBe(20)
    bank.book.push(loan, { ...loan })
    repay()
    repay()
    expect(loan.balance).toBe(4)
    expect(bank.book.at(-1)?.balance).toBe(8)
    expect(shop.reserves).toBe(16)
  })
})
