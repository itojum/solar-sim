import { lotRows, priceRows } from './groundRows'

const nextLot = lotRows()
const nextPrice = priceRows()

export function lot(left: number, budget = 0, cash = NaN, fundsAt = -1) {
  const row = nextLot()
  const { columns, id } = row
  columns.left[id] = left
  columns.budget[id] = budget
  columns.cash[id] = cash
  columns.fundsAt[id] = fundsAt
  return row
}

export function prices(price: number, freight = 0) {
  const row = nextPrice()
  const { columns, id } = row
  columns.price[id] =
    columns.unit[id] =
    columns.assessed[id] =
    columns.landed[id] =
      price
  columns.net[id] = price - freight
  return row
}
