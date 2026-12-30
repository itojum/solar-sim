import { YEAR } from './core'
import { skillRoster } from './migrationSkills'
import type { World } from './types'

// Layout: site count, year, shared qualification roster, national ceilings,
// then a local row with the reference wage, lab flag and two funding outputs.
export function academyFunding(w: World) {
  const bases = Object.values(w.bases)
  const roster = skillRoster(bases)
  const countries = 2 + roster.words
  const sites = countries + 3 * roster.owners.size
  return {
    words: sites + 4 * bases.length,
    write(row: Float64Array, offset: number) {
      row[offset] = bases.length
      row[offset + 1] = YEAR
      roster.write(row, offset + 2)
      for (const [id, i] of roster.owners) {
        const budget = w.factions[id]?.budget
        const cap = budget?.researchLimit ?? budget?.research
        const j = offset + countries + 3 * i
        row[j] = +(cap != null)
        row[j + 1] = cap ?? 0
      }
      for (const [i, b] of bases.entries()) {
        const j = offset + sites + 4 * i
        row[j] = b.labor?.reference ?? 0.15
        row[j + 1] = +!!b.businesses?.研究所
      }
    },
    read(row: Float64Array, offset: number) {
      roster.read(row, offset + 2)
      for (const [i, b] of bases.entries()) {
        const a = b.academy
        if (!a) continue
        const j = offset + sites + 4 * i
        a.allowance = row[j + 2]
        a.spent = 0
        a.active = !!row[j + 3]
      }
    },
  }
}
