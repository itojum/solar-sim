// Each mask occupies two little-endian u32s in the same mapped Wasm memory.
// Write values directly after it, preserving signed zeros and all f64 bits.
export function packetWriter(api) {
  const values = new Float64Array(
    api.memory.buffer,
    api.packetBuffer(),
    api.packetCapacity(),
  )
  const masks = new Uint32Array(
    values.buffer,
    values.byteOffset,
    2 * values.length,
  )
  let cursor = 0
  // The recorder creates immutable snapshots. Retain only the last accepted
  // closing, not a mirror of the simulated stock.
  let previous, pending
  function encode(row, base) {
    for (let start = 0; start < row.length; start += 64) {
      const index = cursor++
      let lo = 0,
        hi = 0
      const end = Math.min(row.length, start + 64)
      for (let i = start; i < end; i++) {
        const value = row[i]
        if (Object.is(value, base?.[i] ?? 0)) continue
        const bit = i - start
        if (bit < 32) lo |= 1 << bit
        else hi |= 1 << (bit - 32)
        values[cursor++] = value
      }
      masks[index * 2] = lo
      masks[index * 2 + 1] = hi
    }
  }
  function prepare(days) {
    cursor = 0
    pending = undefined
    for (const day of days) {
      encode(day.input)
      if (day.frame) {
        if (pending) throw Error('決算は1要求につき1回までです')
        pending = day.frame
      }
    }
    const dailyBytes = cursor * 8
    if (pending) {
      encode(pending.input, previous?.input)
      encode(pending.pairs, previous?.pairs)
    }
    if (cursor > values.length) throw RangeError('入力領域が不足しています')
    return {
      count: (pending?.pairs.length ?? 0) / 2,
      bytes: cursor * 8,
      dailyBytes,
    }
  }
  function advance(n, count, words = cursor) {
    const status = api.advancePacked(n, count, words)
    if (status > 0 && status & 256) previous = pending
    return status
  }
  return { prepare, advance }
}
