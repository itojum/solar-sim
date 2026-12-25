import { pathToFileURL } from 'node:url'

const [old, current] = await Promise.all(
  process.argv.slice(2, 4).map((path) => import(pathToFileURL(path).href)),
)
const seeds = [2026, 2026, 77, 77, 2026]
for (const [index, seed] of seeds.entries()) {
  for (const sim of index % 2 ? [old, current] : [current, old]) {
    const init = process.cpuUsage()
    const world = sim.createWorld(seed)
    const startup = Math.round(process.cpuUsage(init).user / 1000)
    const start = process.cpuUsage()
    for (let i = 0; i < 3652; i++) sim.step(world)
    const ms = Math.round(process.cpuUsage(start).user / 1000)
    console.log(
      sim === old ? 41 : 42,
      seed,
      ms,
      Object.keys(world.bases).length,
      Object.keys(world.ships).length,
      JSON.stringify(world).length,
      startup,
      Math.round(process.memoryUsage().rss / 1048576),
    )
  }
}
