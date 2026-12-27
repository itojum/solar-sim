import type { Save } from '../worker/types'
import { bodyPopulation } from '../sim/bodyStats'
type Row = { day: number; population: Record<string, number> }
export function populationRows({ series, world, annualView }: Save): Row[] {
  const rows: Row[] = []
  for (const { day, population } of series) {
    if (!population) continue
    const last = rows.at(-1)
    rows.push({
      day: last && last.day >= day ? last.day + 0.00001 : day,
      population,
    })
  }
  if (!rows.length || (!annualView && rows.at(-1)!.day < world.day))
    rows.push({ day: world.day, population: bodyPopulation(world) })
  return rows
}
