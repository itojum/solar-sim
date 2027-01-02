import { it, expect } from 'vitest'
import { createWorld, step, resources } from './index'
import { YEAR } from './core'
import { bodyPopulation, systemShares } from './bodyStats'

// Explicit opt-in for balance work. Count delivered freight by actual origin,
// excluding exchanges confined to a single celestial body.
if (import.meta.env.VITE_CENTURIES === '1') {
  it('reports demographic, industrial and shipping concentration over four centuries', () => {
    const w = createWorld(Number(import.meta.env.VITE_SEED ?? 2026)),
      rows = []
    let day = 0,
      localGrowth = 0,
      arrived = 0
    for (let century = 1; century <= 4; century++) {
      for (; day < Math.round(YEAR * 100 * century); day++) {
        for (const key in w.bases) {
          const b = w.bases[key]
          if (b.bodyId !== 'earth' && b.status !== 'abandoned')
            localGrowth += b.growth
        }
        for (const key in w.ships) {
          const s = w.ships[key],
            r = s.route
          if (
            r &&
            r.from === 'earth' &&
            r.to !== 'earth' &&
            r.arrive === w.day + 1 &&
            (s.kind === 'colony' || s.travel === 'migration')
          )
            arrived += s.passengers
        }
        step(w)
      }
      const population = bodyPopulation(w),
        earth = population.earth
      delete population.earth
      const out = Object.values(population).reduce((a, b) => a + b, 0)
      const leader = Object.entries(population).sort((a, b) => b[1] - a[1])[0]
      const active = Object.values(w.bases).filter(
        (b) => b.status !== 'abandoned',
      )
      expect(
        active.every((b) =>
          resources.every(
            (r) => Number.isFinite(b.stock[r]) && b.stock[r] >= 0,
          ),
        ),
      ).toBe(true)
      const shares = systemShares(w, 'earth')
      const countries = Object.values(w.factions)
      const gdp = countries.reduce((n, f) => n + (f.accounts?.gdp ?? 0), 0)
      const duties = countries.reduce((n, f) => n + (f.budget?.customs ?? 0), 0)
      const debt = countries.reduce((n, f) => n + (f.budget?.debt ?? 0), 0)
      expect(Number.isFinite(gdp + debt + duties)).toBe(true)
      rows.push({
        gdp: Math.round(gdp),
        duties: Math.round(duties),
        debtPct: Math.round((100 * debt) / gdp),
        year: 2026 + century * 100,
        earth,
        localGrowth: Math.round(localGrowth),
        inbound: arrived,
        markets: Object.keys(w.markets ?? {}).length,
        trade: Math.round(
          Object.values(w.factions).reduce(
            (a, f) => a + (f.tradeProfit ?? 0),
            0,
          ),
        ),
        orders: w.transactions?.length ?? 0,
        out,
        leader: leader?.join(' '),
        pluto: population.pluto ?? 0,
        bases: active.length,
        stable: active.filter((b) => b.status === 'stable').length,
        industryPct: (1 - shares.production!) * 100,
        freightPct: shares.out === null ? 0 : (1 - shares.out) * 100,
        war: w.chronicle.filter((e) => e.kind === 'war').length,
      })
    }
    console.table(rows)
    console.log(bodyPopulation(w))
  }, 180000)
} else
  it('starts with the station counted in Earth residents', () =>
    expect(bodyPopulation(createWorld(2026)).earth).toBe(5494959736))

// Reproduce the late-game population audit without a browser or accelerated ticks.
if (import.meta.env.VITE_MILLENNIUM === '1') {
  it('audits the largest settlement, its imports and its supply limits for a millennium', async () => {
    const { habitatLimit } = await import('./habitat')
    const w = createWorld(Number(import.meta.env.VITE_SEED ?? 2026))
    const rows = []
    let day = 0
    for (let century = 1; century <= 10; century++) {
      for (; day < Math.round(century * 100 * YEAR); day++) step(w)
      const bases = Object.values(w.bases)
      const b = bases
        .filter((b) => b.kind === 'colony' && !b.unmanned)
        .sort((a, b) => b.population - a.population)[0]
      if (!b) continue
      const limit = habitatLimit(b, w.factions[b.ownerId])
      rows.push({
        year: 2026 + 100 * century,
        world: Math.round(bases.reduce((sum, x) => sum + x.population, 0)),
        body: b.bodyId,
        name: b.name,
        people: Math.round(b.population),
        limit,
        food: b.stock.food / b.reserves.food,
        imports: w.tradeRecord?.imports[b.id]?.count ?? 0,
        annualImportsCr: b.accounts?.imports,
      })
      if (!(b.population > 0 && b.population < 1e9))
        throw new Error('地球外拠点の人口異常 ' + JSON.stringify(rows.at(-1)))
    }
    console.table(rows)
  }, 1500000)
}
