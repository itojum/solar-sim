import { expect, it } from 'vitest'
import { YEAR } from './core'
import { found } from './economy'
import { createWorld } from './index'
import { simulate, type Row } from './longRun'

it.each([
  { colonies: 0, stable: 0, pct: null },
  { colonies: 1, stable: 0, pct: 0 },
  { colonies: 3, stable: 1, pct: 33.3 },
])('reports stability for $colonies inhabited colonies', ({ colonies, stable, pct }) => {
  const world = createWorld(168)
  const cities = Object.keys(world.bases).length
  const owner = world.factions.f0
  found(world, owner, 'station', 'earth', '港', 400)
  found(world, owner, 'colony', 'io', '無人鉱山', 0).status = 'stable'
  found(world, owner, 'colony', 'mars', '旧基地', 0).status = 'abandoned'
  for (let i = 0; i < colonies; i++) {
    const b = found(world, owner, 'colony', 'moon', '月面基地' + i, 1000)
    b.status = i < stable ? 'stable' : 'settling'
  }
  const rows: Row[] = []
  simulate({ version: 4, world, series: [] }, 1 / YEAR, 1, (row) => rows.push(row))
  expect(rows[0]).toMatchObject({
    type: 'period',
    bases: cities + 1 + colonies,
    mines: 1,
    abandoned: 1,
    inhabitedColonies: colonies,
    stable,
    stableColonyPct: pct,
  })
})
