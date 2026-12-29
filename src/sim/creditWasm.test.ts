import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { START_DAY } from './core'
import { creditMonth, openBank } from './credit'
import { createWorld } from './index'

it('rechecks balances for repeated borrowers and expires import draws in book order', () => {
  const w = createWorld(2026)
  w.day = START_DAY + 90
  const b = w.bases.b0
  b.businesses = {
    試験: {
      state: '稼働',
      reason: '',
      rate: 1,
      reserves: 9,
      profit: 10,
      losses: 0,
    },
  }
  const bank = (w.factions.f0.bank = openBank())
  const loan = {
    name: '試験',
    base: b.id,
    balance: 50,
    principal: 50,
    rate: 0.1,
    stake: 0,
    age: 1,
    missed: 0,
  }
  bank.book.push(
    { ...loan },
    { ...loan },
    {
      ...loan,
      merchant: 10,
      imports: [
        { amount: 25, due: w.day - 270 },
        { amount: 15, due: w.day },
      ],
    },
  )
  bank.loans = 150
  bank.equity = 150
  const expected = structuredClone(w)
  creditMonth(expected)
  const engine = testEngine()
  setEngine(engine)
  try {
    creditMonth(w)
  } finally {
    setEngine(undefined)
  }
  expect(engine.world!.counts[132]).toBeGreaterThan(1)
  expect(engine.world!.counts[133]).toBe(1)
  expect(w.factions).toEqual(expected.factions)
  expect(b.businesses).toEqual(expected.bases.b0.businesses)
})
