// Run each sample in a fresh process so no policy inherits another's route cache.
import { execFileSync } from 'node:child_process'
import { START_DAY } from '../src/sim/core'
import { moons } from '../src/data/moons'
import { dispatch, deliver, type Mode } from './multi-stop'

const modes: Mode[] = ['direct', 'nearby', 'all']
const periods = 12
function run(count: number, mode: Mode) {
  const orders = Object.keys(moons)
    .slice(0, count)
    .map((to) => ({ to, water: 24 }))
  const totals = { ships: 0, days: 0, shipDays: 0, candidates: 0, fuel: 0 }
  const begin = process.cpuUsage()
  for (let month = 0; month < periods; month++) {
    const start = START_DAY + month * 30
    const row = deliver(dispatch(orders, start, mode), start)
    for (const o of orders) {
      if (row.inventory.get(o.to) !== o.water) throw new Error('未配送 ' + o.to)
    }
    for (const key of Object.keys(totals) as (keyof typeof totals)[])
      totals[key] += row[key]
  }
  const { user, system } = process.cpuUsage(begin)
  return {
    ships: totals.ships / periods,
    days: totals.days / (periods * count),
    shipDays: totals.shipDays / periods,
    candidates: totals.candidates / periods,
    fuel: totals.fuel / periods,
    cpuMs: (user + system) / 1000 / periods,
  }
}
if (process.argv[2]) {
  console.log(
    JSON.stringify(run(Number(process.argv[2]), process.argv[3] as Mode)),
  )
} else {
  const rows = []
  for (const count of [2, 8, 24]) {
    const samples = modes.map(() => [] as ReturnType<typeof run>[])
    for (let r = 0; r < 5; r++) {
      for (let i = 0; i < modes.length; i++) {
        const index = (r + i) % modes.length
        samples[index].push(
          JSON.parse(
            execFileSync(
              process.execPath,
              [process.argv[1], String(count), modes[index]],
              { encoding: 'utf8' },
            ),
          ),
        )
      }
    }
    for (const [i, mode] of modes.entries()) {
      const median = samples[i].sort((a, b) => a.cpuMs - b.cpuMs)[2]
      rows.push({
        count,
        mode,
        ...Object.fromEntries(
          Object.entries(median).map(([k, v]) => [k, +v.toFixed(2)]),
        ),
      })
    }
  }
  console.table(rows)
}
