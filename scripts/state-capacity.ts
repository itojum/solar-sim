// Compare measured staffing with national controls, without taking an action.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { lendingRoom } from '../src/sim/credit'
import { researchCapacity } from '../src/sim/technology'
import { dependency } from '../src/sim/sovereignty'
import type { World } from '../src/sim/types'

const [path, id] = process.argv.slice(2)
const w: World = JSON.parse(gunzipSync(readFileSync(path)).toString()).world
const f = w.factions[id]
if (!f || f.mergedInto) throw Error('存続する国家のIDを指定')
const homes = Object.values(w.bases).filter(
  (b) => b.ownerId === id && b.status !== 'abandoned',
)
const research = researchCapacity(f, homes)
const sites = homes.map((b) => ({
  name: b.name,
  population: b.population,
  civil: b.occupations?.employed[10] ?? 0,
  forces: b.occupations?.employed[11] ?? 0,
  researchers: b.academy?.researchers ?? 0,
  finance: b.businesses?.['金融・保険']?.workers ?? 0,
  publicPayCr: (b.occupations?.publicPay ?? 0) * (w.usdPerCr ?? 1),
  meetsMilitaryPopulation: b.population >= 6000,
}))
const partners = Object.values(w.factions)
  .filter((o) => o !== f && !o.mergedInto && dependency(w, id, o.id).canRequest)
  .map((o) => o.id)
console.log(
  JSON.stringify(
    {
      day: w.day,
      id,
      sites,
      research,
      rate: f.knowledge?.rate,
      lendingRoomCr: f.bank ? lendingRoom(f) * (w.usdPerCr ?? 1) : 0,
      partners,
    },
    null,
    2,
  ),
)
