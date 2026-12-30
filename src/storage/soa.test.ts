import { expect, it } from 'vitest'
import { defineTable } from './soa'

const schema = defineTable({
  present: Uint8Array,
  profit: Float64Array,
  id: Uint32Array,
})

it.each([false, true])(
  'aligns, reattaches and grows columns (shared=%s)',
  (shared) => {
    const table = schema.allocate(3, shared)
    const { present, profit, id } = table.columns
    expect(profit.byteOffset % 8).toBe(0)
    present[2] = 1
    profit[2] = -0.75
    id[2] = 0xffffffff
    const enlarged = schema.grow(table, 7)
    const page = structuredClone(enlarged.page, {
      transfer: shared ? [] : [enlarged.page.buffer as ArrayBuffer],
    })
    const data = schema.attach(page).columns
    expect(data.present[2]).toBe(1)
    expect(data.profit[2]).toBe(-0.75)
    expect(data.id[2]).toBe(0xffffffff)
    expect(data.profit[6]).toBe(0)
    if (shared) {
      data.profit[1] = 9
      expect(enlarged.columns.profit[1]).toBe(9)
    } else expect(enlarged.page.buffer.byteLength).toBe(0)
  },
)
it('rejects incompatible page sizes', () => {
  expect(() => schema.allocate(-1)).toThrow(RangeError)
  expect(() =>
    schema.attach({ capacity: 5, buffer: new ArrayBuffer(4) }),
  ).toThrow(RangeError)
})

it('keeps prototype-like column names as ordinary own properties', () => {
  const table = defineTable({ ['__proto__']: Uint8Array, constructor: Uint32Array })
  const { columns } = table.allocate(2)
  expect(Object.hasOwn(columns, '__proto__')).toBe(true)
  expect(columns.__proto__).toBeInstanceOf(Uint8Array)
  expect(columns.constructor).toBeInstanceOf(Uint32Array)
})
