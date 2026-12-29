import type { Base } from '../sim/types'
import { observingLosses, allocateLosses } from '../sim/shortageDeaths'

// All inhabited sites in a day share one request, spilling to another
// block when necessary. Never keep references to an abandoned world.
export function population(
  memory: WebAssembly.Memory,
  api: { censusRows(): number; census(n: number): number },
) {
  const sites: Base[] = []
  let cells = new Float64Array(memory.buffer, api.censusRows(), 256 * 16)
  let results: Float64Array | undefined
  function flush() {
    if (!sites.length) return
    const ptr = api.census(sites.length)
    if (!ptr) throw Error('人口更新の結果が不正です')
    if (results?.buffer !== memory.buffer)
      results = new Float64Array(memory.buffer, ptr, 256 * 10)
    for (let i = 0; i < sites.length; i++) {
      const k = 10 * i,
        b = sites[i]
      b.basicCoverage = results[k + 1]
      b.shortages += results[k + 2]
      b.population = results[k]
      if (b.operationBatch) b.operationBatch.population = b.population
      const d = b.demography
      if (d) {
        d.births += d.dailyBirth
        d.deaths += results[k + 3]
        d.war += results[k + 4]
        d.crisis += results[k + 5]
        if (observingLosses)
          allocateLosses(
            observingLosses[b.kind],
            results[k + 3],
            results[k + 4],
            results[k + 5],
            results[k + 6],
            results[k + 7],
            results[k + 8],
            results[k + 9],
          )
      }
    }
    sites.length = 0
  }
  return {
    begin() {
      sites.length = 0
      if (cells.buffer !== memory.buffer)
        cells = new Float64Array(memory.buffer, api.censusRows(), 256 * 16)
    },
    add(
      b: Base,
      dry: number,
      outage: number,
      famine: number,
      water: number,
      power: number,
      food: number,
    ) {
      if (sites.length === 256) flush()
      let k = sites.length * 16
      sites.push(b)
      const d = b.demography
      cells[k++] = +(b.kind === 'city')
      cells[k++] = +(b.kind === 'colony')
      cells[k++] = b.basicCoverage ?? -1
      cells[k++] = dry
      cells[k++] = outage
      cells[k++] = famine
      cells[k++] = b.cycles?.oxygenCoverage ?? 1
      cells[k++] = water
      cells[k++] = power
      cells[k++] = food
      cells[k++] = Number(!b.stock.metal) + Number(!b.stock.fuel)
      cells[k++] = b.population
      cells[k++] = b.growth
      cells[k++] = d?.dailyBirth ?? 0
      cells[k++] = d?.dailyDeath ?? 0
      cells[k++] = d?.dailyWar ?? 0
    },
    flush,
  }
}
