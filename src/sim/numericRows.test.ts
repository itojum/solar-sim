import { expect, it } from 'vitest'
import { clearRow, gradeRow, numericRow } from './numericRows'

it.each([0, 5, 12, 40])('keeps %i entries independent and JSON-compatible', (n) => {
  const row = numericRow(n)
  const zeros = Array(n).fill(0)
  expect(row).toStrictEqual(zeros)
  row.fill(0.125)
  expect(numericRow(n)).toStrictEqual(zeros)
  expect(JSON.parse(JSON.stringify(row))).toStrictEqual(row)
  clearRow(row)
  expect(row).toStrictEqual(zeros)
})

it('starts each quality ledger at one, including older widths', () => {
  for (const size of [12, 40]) {
    const row = gradeRow(size)
    row[1] = 1.25
    expect(gradeRow(size)).toStrictEqual(Array(size).fill(1))
    expect(numericRow(size)).toStrictEqual(Array(size).fill(0))
  }
})
