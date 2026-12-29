import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { found } from './economy'
import { abandon, revive } from './stability'
import { region, returnTerms, type ReturnStudy } from './returnStudy'
import { fundSettlers } from './siteFixture'
import { layOutWorld } from './shapes'

it('separates withdrawals from failed landings and relaxes reserves after upgrades', () => {
  const w = coldWorld(168),
    f = w.factions.f0,
    origin = w.bases.b0
  const study: ReturnStudy = { active: false, byRegion: {}, warnings: {} }
  w.returnStudy = study
  fundSettlers(f, origin)
  const b = found(w, f, 'colony', 'moon', '旧拠点', 15000)
  b.stock.water = 0
  b.stock.energy = 0
  w.day += 90
  abandon(w, b, '停止')
  const r = region(study, f.id, b.bodyId)
  expect(r).toMatchObject({
    withdrawals: 1,
    failed: 0,
    settledDays: 90,
    power: 1,
    supplies: 1,
  })
  expect(returnTerms(w, f, b, origin, 1000, 0)).toBeUndefined()
  study.active = true
  const terms = returnTerms(w, f, b, origin, 1000, 0)
  expect(terms).toEqual({ passengers: 1000, minDays: 840 })
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  expect(
    returnTerms(
      copy,
      copy.factions.f0,
      copy.bases[b.id],
      copy.bases.b0,
      1000,
      0,
    ),
  ).toEqual(terms)
  f.tech.life++
  expect(returnTerms(w, f, b, origin, 1000, 0)?.minDays).toBe(360)
  f.budget!.reserves = 0
  expect(returnTerms(w, f, b, origin, 1000, 1)?.passengers).toBe(0)
  revive(w, b)
  b.population = 500
  abandon(w, b, '再撤退')
  expect(r.repeats).toBe(1)
})
