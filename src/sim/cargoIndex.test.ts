import { expect, it } from 'vitest'
import { openBank, repayCargo, withLoanIndex } from './credit'
import type { Base, Business, Faction } from './types'

it('finds the first cargo loan appended during clearing, excluding pits and other sites', () => {
  const bank = openBank()
  const shop = { advanced: 8, reserves: 20 } as Business
  const b = { id: 'b0', businesses: { A: shop } } as Base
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
  const repay = () => repayCargo(b, { bank } as Faction, 'A', shop, 2)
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
