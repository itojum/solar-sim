import { expect, it } from 'vitest'
import { clearRow, numericRow } from './numericRows'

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
