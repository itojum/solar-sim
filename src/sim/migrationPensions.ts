import type { Base, World } from './types'

// Pension weights are summed in the order they entered each residence.
// Share only a dictionary of IDs. Each site keeps its own ordered entries.
export function pensions(group: Base[]) {
  const issuers = new Map<string, number>()
  for (const b of group) {
    const d = b.demography
    if (!d) continue
    if (!issuers.has(b.ownerId)) issuers.set(b.ownerId, issuers.size + 1)
    for (const id in d.pensionOrigins)
      if (!issuers.has(id)) issuers.set(id, issuers.size + 1)
  }
  const stride = issuers.size ? 42 + 2 * issuers.size : 0
  return {
    words: 1 + group.length * stride,
    write(row: Float64Array, offset: number) {
      row[offset++] = issuers.size
      if (!stride) return
      for (const b of group) {
        const i = offset,
          d = b.demography
        offset += stride
        row[i] = b.population
        row[i + 1] = d ? issuers.get(b.ownerId)! : 0
        if (!d) continue
        row[i + 2] = Number(!!d.workYears)
        row[i + 3] = Number(!!d.pensionOrigins)
        if (d.workYears) row.set(d.workYears, i + 4)
        for (let j = 4; j < 21; j++) row[i + 21 + j] = d.ages?.[j] ?? 1
        let k = i + 42
        for (const id in d.pensionOrigins) {
          row[k++] = issuers.get(id)!
          row[k++] = d.pensionOrigins[id]
        }
        row.fill(0, k, offset)
      }
    },
    read(row: Float64Array, offset: number, _w: World) {
      if (!stride) return
      const keys = [...issuers.keys()]
      offset++
      for (const b of group) {
        const i = offset,
          d = b.demography
        offset += stride
        if (!d) continue
        // The original boarding and landing code initializes years before
        // origins. Do not insert either key for an untouched legacy record.
        if (row[i + 2] === 2) {
          const years = (d.workYears ??= new Array<number>(21))
          for (let j = 0; j < 21; j++) years[j] = row[i + 4 + j]
        }
        if (row[i + 3] === 2) {
          const weights = (d.pensionOrigins ??= {})
          for (const id in weights) delete weights[id]
          for (let k = i + 42; k < offset && row[k]; k += 2)
            weights[keys[row[k] - 1]] = row[k + 1]
        }
      }
    },
  }
}
