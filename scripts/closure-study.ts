import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { step } from '../src/sim/index'
import { START_DAY } from '../src/sim/core'
import { factoryItems, firstFactory } from '../src/sim/factories'
import { layOutWorld } from '../src/sim/shapes'
import type { World } from '../src/sim/types'

for (const file of process.argv.slice(2)) {
  const w: World = JSON.parse(gunzipSync(readFileSync(file))).world
  layOutWorld(w)
  let period = 0
  while (period < 49) {
    step(w)
    if ((w.day - START_DAY) % 30 !== 0) continue
    period++
    for (const b of Object.values(w.bases)) {
      const l = b.labor,
        d = b.demography?.recent.at(-1)
      if (!l || !d || !b.population || b.unmanned || b.status === 'abandoned')
        continue
      const closures = []
      let corporate = 0
      for (const [name, x] of Object.entries(b.businesses ?? {})) {
        if (x.state !== '閉鎖') corporate += x.tax ?? 0
        else if (
          x.closedDay !== undefined &&
          x.closedDay > w.day - 30 &&
          !x.converted &&
          factoryItems(name).some((i) => i >= firstFactory)
        ) {
          closures.push({ name, day: x.closedDay, dismissed: x.dismissed ?? 0 })
        }
      }
      console.log(
        JSON.stringify({
          seed: w.seed,
          period,
          day: w.day,
          id: b.id,
          body: b.bodyId,
          city: b.name,
          closures,
          unemployment: l.unemployment,
          switches: l.switches ?? 0,
          taxCr: (l.incomeTax + corporate) * (w.usdPerCr ?? 1),
          out: d[5],
          incoming: d[4],
          population: b.population,
          force: l.force,
        }),
      )
    }
  }
}
