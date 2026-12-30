// Build with rolldown as described in docs/history/origin-processing.md.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { costBreakdown } from '../src/sim/costing'
import { processRecipe, products } from '../src/sim/products'
import { factoryFor } from '../src/sim/factories'
import type { World } from '../src/sim/types'
import { processedInput } from '../src/sim/portQuotes'

function study(w: World) {
  const towns = Object.values(w.bases).filter(
    (b) => b.plant && b.status !== 'abandoned',
  )
  // Compare the same basket in saves from either version. Ignore ties.
  const cities = towns.filter((b) => b.bodyId === 'earth')
  const leaders = products.flatMap(({ name }, i) => {
    if (!processedInput(i)) return []
    const ranked = cities
      .filter((b) => b.plant!.made[i] > 0)
      .sort((a, b) => b.plant!.made[i] - a.plant!.made[i])
    const [first, second] = ranked
    const leader =
      first && first.plant!.made[i] !== second?.plant?.made[i]
        ? first
        : undefined
    return [{ name, city: leader?.name, id: leader?.id }]
  })
  const nations = Object.values(w.factions)
    .filter((f) => !f.mergedInto && f.accounts)
    .sort((a, b) => b.accounts!.real - a.accounts!.real)
  const largest = (earth: boolean) =>
    nations.find((f) => (w.bases[f.capitalId]?.bodyId === 'earth') === earth)
  const earth = largest(true),
    space = largest(false)
  const total = towns.reduce((n, b) => n + (b.accounts?.real ?? 0), 0)
  function region(onEarth: boolean) {
    const homes = towns.filter((b) => (b.bodyId === 'earth') === onEarth)
    const goods = products.slice(15, 26).map(({ name }, k) => {
      const i = k + 15
      const missing: Record<string, number> = {}
      let volume = 0,
        cost = 0,
        materials = 0,
        energy = 0,
        labor = 0,
        freight = 0,
        sites = 0,
        quotes = 0,
        shortOfInputs = 0,
        prospects = 0,
        building = 0,
        net = 0
      for (const b of homes) {
        const p = b.plant!,
          n = p.made[i]
        if (p.prospects?.[i]) prospects++
        if (
          b.factoryProjects?.some((project) => project.name === factoryFor(i))
        )
          building++
        const inquiry = p.inquiries?.[i] ?? 0
        if (inquiry > 0) {
          quotes++
          net += inquiry
        }
        if (inquiry > 0 || p.prospects?.[i]) {
          const absent = processRecipe(b, i).filter(([j]) => p.stock[j] <= 0)
          if (absent.length) shortOfInputs++
          for (const [j] of absent) {
            const key = products[j].name
            missing[key] = (missing[key] ?? 0) + 1
          }
        }
        if (!(n > 0)) continue
        sites++
        const c = costBreakdown(b, w.factions[b.ownerId], i)
        volume += n
        cost += n * c.total
        materials += n * c.materials
        energy += n * c.energy
        labor += n * c.labor
        freight += n * c.freight
      }
      const average = (v: number) => (volume ? v / volume : null)
      return {
        name,
        volume,
        sites,
        quotes,
        shortOfInputs,
        missing,
        prospects,
        building,
        inquiry: net,
        cost: average(cost),
        materials: average(materials),
        energy: average(energy),
        labor: average(labor),
        freight: average(freight),
      }
    })
    return {
      share: homes.reduce((n, b) => n + (b.accounts?.real ?? 0), 0) / total,
      goods,
    }
  }
  return {
    seed: w.seed,
    leaders,
    day: w.day,
    earth: region(true),
    space: region(false),
    earthLeader: earth?.name,
    spaceLeader: space?.name,
    ratio: earth && space ? space.accounts!.real / earth.accounts!.real : null,
  }
}
for (const file of process.argv.slice(2)) {
  const { world } = JSON.parse(gunzipSync(readFileSync(file)))
  console.log(JSON.stringify({ file, ...study(world) }))
}
