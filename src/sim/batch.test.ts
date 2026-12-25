import { it, expect } from 'vitest'
import { createWorld, step, START_DAY } from './index'

// Run the extended balance check with `VITE_SIM_BATCH=1 npx vitest run src/sim/batch --silent=false`
const seeds =
  import.meta.env.VITE_SIM_BATCH === '1' ? [2026, 0, 1, 77, 123456, 42] : [0, 1]
it(
  'simulates alternate histories for 200 years',
  () => {
    const rows = []
    const histories = new Set<string>()
    for (const seed of seeds) {
      const w = createWorld(seed)
      const activeCounts: number[] = []
      let deficits = 0,
        reports = 0,
        defaults = 0,
        peakDebt = 0
      for (let j = 0; j < 73049; j++) {
        step(w)
        if (w.accountsDay !== w.day) continue
        let active = 0
        for (const f of Object.values(w.factions)) {
          if (!f.mergedInto) active++
          const b = f.budget
          if (!b || f.mergedInto) continue
          reports++
          if (b.balance < 0) deficits++
          if (b.writeOff > 0) defaults++
          if (b.trend > 0) peakDebt = Math.max(peakDebt, b.debt / b.trend)
        }
        activeCounts.push(active)
      }
      histories.add(activeCounts.join())
      expect(reports).toBeGreaterThan(0)
      expect(Number.isFinite(peakDebt)).toBe(true)
      const wars = w.chronicle.filter((e) => e.kind === 'war')
      const bases = Object.values(w.bases)
      const pop = bases.reduce((n, b) => n + b.population, 0)
      for (const b of bases) {
        const label = seed + ' / ' + b.id + ' / ' + b.name + ' / ' + b.status
        if (b.unmanned || b.status === 'abandoned')
          expect(b.population, label).toBe(0)
        else {
          expect(b.population, label).toBeGreaterThan(0)
          expect(b.population, label).toBeLessThan(5e9)
        }
      }
      expect(pop).toBeLessThan(16e9)
      expect(pop).toBeGreaterThan(4e9)
      rows.push({
        seed,
        deficitPct: Math.round((100 * deficits) / reports),
        restructurings: defaults,
        peakDebtToTrendPct: Math.round(100 * peakDebt),
        bases: bases.length,
        wars: wars.length,
        firstWar: Math.floor((wars[0]?.day - START_DAY) / 365.2425) + 2026,
        factions: Object.keys(w.factions).length,
        population: Math.round(pop),
        stable: bases.filter((b) => b.status === 'stable').length,
        abandoned: bases.filter((b) => b.status === 'abandoned').length,
        losses: w.chronicle.filter((e) => e.text.includes('により放棄')).length,
        rescue: w.chronicle.filter((e) => e.text.includes('避難船に乗船'))
          .length,
        mines: bases.filter((b) => b.unmanned).length,
        reciprocalPairs: Object.keys(w.flows).filter((pair) => {
          const [a, b] = pair.split('|')
          return a < b && w.flows[b + '|' + a]
        }).length,
      })
    }
    // Equal lifetime totals can conceal different independence and merger dates.
    expect(histories.size).toBeGreaterThan(1)
    console.table(rows)
  },
  360000 * seeds.length,
)
