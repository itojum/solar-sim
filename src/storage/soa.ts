// A schema fixes column order and alignment on both sides of a worker.
// Only the backing buffer and capacity need to cross the boundary.
type Column = {
  readonly BYTES_PER_ELEMENT: number
  new (
    buffer: ArrayBufferLike,
    offset: number,
    length: number,
  ): Float64Array | Uint32Array | Uint8Array
}
type Schema = Record<string, Column>
type Views<S extends Schema> = { [K in keyof S]: InstanceType<S[K]> }
export type Page = { buffer: ArrayBufferLike; capacity: number }

export function defineTable<S extends Schema>(schema: S) {
  const keys = Object.keys(schema) as (keyof S)[]
  function layout(capacity: number, buffer?: ArrayBufferLike) {
    if (!Number.isSafeInteger(capacity) || capacity < 0)
      throw RangeError('invalid SoA capacity')
    let bytes = 0
    // Seed all own keys in schema order, including "__proto__". Named
    // reads on the hot path can then use a stable object layout.
    const columns = { ...schema } as unknown as Views<S>
    for (const key of keys) {
      const Type = schema[key]
      const width = Type.BYTES_PER_ELEMENT
      bytes = Math.ceil(bytes / width) * width
      if (buffer)
        columns[key] = new Type(buffer, bytes, capacity) as Views<S>[typeof key]
      bytes += width * capacity
    }
    return { bytes, columns }
  }
  function attach(page: Page) {
    const { columns, bytes } = layout(page.capacity, page.buffer)
    if (page.buffer.byteLength !== bytes)
      throw RangeError('wrong SoA buffer size')
    return { page, columns }
  }
  function allocate(capacity: number, shared = false) {
    const { bytes } = layout(capacity)
    const buffer = shared
      ? new SharedArrayBuffer(bytes)
      : new ArrayBuffer(bytes)
    return attach({ buffer, capacity })
  }
  function grow(table: ReturnType<typeof attach>, capacity: number) {
    if (capacity <= table.page.capacity) return table
    const next = allocate(capacity, !(table.page.buffer instanceof ArrayBuffer))
    for (const key of keys) next.columns[key].set(table.columns[key])
    return next
  }
  return { allocate, attach, grow }
}
