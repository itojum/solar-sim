import { skills } from './migrationSkills'
import { pensions } from './migrationPensions'
import type { Base, World } from './types'

// Issuer slots follow account insertion order, including zero holdings.
function wallets(group: Base[]) {
  const issuers = new Map<string, number>()
  let count = 0
  for (const b of group) {
    if (!b.households) continue
    count = b.households.groups.length
    for (const g of b.households.groups)
      for (const id in g.fundUnits)
        if (!issuers.has(id)) issuers.set(id, issuers.size + 1)
  }
  const stride = 2 + count * (2 + issuers.size * 2)

  return {
    words: 2 + stride * group.length,
    write(row: Float64Array, i: number) {
      row[i++] = count
      row[i++] = issuers.size
      for (const b of group) {
        row[i] = Number(!!b.households)
        let j = i + 2
        i += stride
        if (!b.households) continue
        if (b.households.groups.length !== count)
          throw new Error('所得層の数が一致しません')
        for (const g of b.households.groups) {
          row[j++] = g.population
          row[j++] = g.savings
          const end = j + issuers.size * 2
          for (const id in g.fundUnits) {
            row[j++] = issuers.get(id)!
            row[j++] = g.fundUnits[id]
          }
          row.fill(0, j, end)
          j = end
        }
      }
    },
    read(data: Float64Array, i: number) {
      const keys = [...issuers.keys()]
      i += 2
      for (const b of group) {
        const changed = data[i + 1]
        let j = i + 2
        i += stride
        if (!changed || !b.households) continue
        for (const g of b.households.groups) {
          j++
          g.savings = data[j++]
          if (changed === 2 && g.population <= 0) g.fundUnits = undefined
          for (let k = 0; k < keys.length; k++) {
            const issuer = data[j++]
            const balance = data[j++]
            if (issuer) (g.fundUnits ??= {})[keys[issuer - 1]] = balance
          }
        }
      }
    },
  }
}

// The two ferry legs and all ground moves on the same body share one
// resident ledger. Read the whole batch before rebuilding any work plan.
export function residentBook(w: World, group: Base[]) {
  const assets = wallets(group)
  const rights = pensions(group)
  const training = skills(group, w.day)
  const states = 3 * group.length
  return {
    words: states + assets.words + rights.words + training.words,
    write(row: Float64Array, i: number) {
      for (const b of group) {
        row[i++] = b.population
        row[i++] = b.demography?.outgoing ?? 0
        row[i++] = b.demography?.incoming ?? 0
      }
      assets.write(row, i)
      rights.write(row, i + assets.words)
      training.write(row, i + assets.words + rights.words)
    },
    read(row: Float64Array, i: number) {
      for (const b of group) {
        b.population = row[i++]
        if (b.demography) {
          b.demography.outgoing = row[i]
          b.demography.incoming = row[i + 1]
        }
        i += 2
      }
      assets.read(row, i)
      rights.read(row, i + assets.words, w)
      training.read(row, i + assets.words + rights.words, w)
    },
  }
}
