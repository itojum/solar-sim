import { expect, it } from 'vitest'
import { bindLoan, bindOrder, pendingOrder, setLoanBalance, setOrderNumber, setOrderState } from './loanLedger'
import { PopulationColumns } from './populationColumns'
import { bindProduction, productionTable } from './productionTable'
import { openFleet, setShipNumber } from './shipColumns'
import { workplaceData } from './skillSnapshot'
import { setPay } from './workplaceColumns'
import { exportWorld } from './worldSnapshot'
import type { World } from './types'

it('expands all ledgers in the same snapshot without publishing active rows', () => {
  const line = (n: number) => Array.from({ length: n }, (_, i) => i / 2)
  const world = {
    bases: {
      port: {
        id: 'port',
        businesses: { yard: { workers: 2, payroll: 10, wage: 5 } },
        equipment: { yard: { tools: 2, levels: { automation: 1 } } },
        plant: { inputs: line(40), quality: line(40) },
        demography: { ages: line(21) },
        occupations: { wages: line(12), education: line(6) },
      },
    },
    factions: {
      nation: {
        bank: { book: [{ balance: 7, principal: 8, rate: 0.01, age: 1, missed: 0, stake: 0 }] },
        accounts: { gdp: 100 },
        tradeWindow: [{ incoming: line(40), made: line(40), used: line(40) }],
      },
    },
    agreements: { route: {
      expires: 60, next: 30, interval: 30, quantity: 4, unitPrice: 1,
      ordered: 1, delivered: 0, inTransit: 1, renewals: 0, misses: 0, state: '有効',
    } },
    ships: { vessel: { id: 'vessel', passengers: 3, waitingFuel: 0 } },
  } as unknown as World
  const before = JSON.stringify(world)
  const port = world.bases.port
  const nation = world.factions.nation
  const { index, storage } = workplaceData(world)
  index.reconcile([port], storage)
  new PopulationColumns().bind(port)
  bindProduction(port.plant!, productionTable(1).rows[0])
  const bank = nation.bank!
  bindLoan(bank, bank.book[0])
  bindOrder(world.agreements!, world.agreements!.route)
  openFleet(world.ships, ['vessel'])
  const trade = nation.tradeWindow![0]
  trade.made = Float64Array.from(trade.made)
  const saved = structuredClone(exportWorld(world))
  expect(JSON.stringify(saved)).toBe(before)
  expect(Array.isArray(saved.bases.port.occupations!.wages)).toBe(true)
  expect(Array.isArray(saved.bases.port.plant!.quality)).toBe(true)
  expect(Array.isArray(saved.factions.nation.tradeWindow![0].made)).toBe(true)

  setPay(port.businesses!.yard, 'payroll', 0)
  setLoanBalance(bank.book[0], 6)
  setOrderNumber(world.agreements!.route, 'delivered', 1)
  setOrderState(world.agreements!.route, pendingOrder)
  setShipNumber(world.ships.vessel, 'passengers', 0)
  port.occupations!.wages[0] = 11
  port.plant!.quality![0] = 2
  const next = exportWorld(world)
  expect(next.bases.port.businesses!.yard.payroll).toBe(0)
  expect(next.factions.nation.bank!.book[0].balance).toBe(6)
  expect(next.agreements!.route.delivered).toBe(1)
  expect(next.agreements!.route.state).toBe('保留')
  expect(saved.agreements!.route.state).toBe('有効')
  expect(next.ships.vessel.passengers).toBe(0)
  expect(next.bases.port.occupations!.wages[0]).toBe(11)
  expect(next.bases.port.plant!.quality![0]).toBe(2)
  expect(JSON.stringify(saved)).toBe(before)
})
