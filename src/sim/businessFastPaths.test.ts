import { it, expect } from 'vitest'
import { YEAR } from './core'
import { openBank, advanceCargo } from './credit'
import { taxByOwner } from './tax'
import type { Base, Business, Faction, World } from './types'

it('製造業の一部区画だけに雇用主がいるときは事業全体で課税する', () => {
  const loss = { result: -90, employer: undefined as object | undefined }
  const lots = [{ result: 100, employer: {} }, loss]
  const b = {
    ownerId: 'f',
    businesses: { mixed: { profit: 10 }, service: { profit: 10 } },
    plots: { mixed: { item: 15, lots }, service: { item: -1, lots } },
  }
  const w = { bases: { b } } as unknown as World
  expect(taxByOwner(w).f).toBe(22 * (YEAR / 30))
  loss.employer = {}
  expect(taxByOwner(w).f).toBe(40 * (YEAR / 30))
})

it('新規借入が不要でも担保を失った輸出前貸しは回収する', () => {
  const bank = openBank()
  const name = '製鋼所'
  const x = { reserves: 100, advanced: 15 } as Business
  const b = { id: 'b', businesses: { [name]: x } } as unknown as Base
  bank.loans = 15
  bank.book.push({
    base: b.id, name, cargo: true, principal: 15, balance: 15,
    rate: 0, missed: 0, age: 0, stake: 0,
  })
  advanceCargo(b, { bank } as Faction, name, x, 0)
  expect(x.reserves).toBe(85)
  expect(x.advanced).toBeUndefined()
  expect(bank.cash).toBe(15)
  expect(bank.loans).toBe(0)
})
