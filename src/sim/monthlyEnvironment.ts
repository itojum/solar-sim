import type { engine } from '../wasm/engine'
import { baseIndex } from './baseIndex'
import { environmentLedger, siteWords } from './environmentMonth'
import { mined } from './ore'
import type { Base, World } from './types'

type Monthly = NonNullable<typeof engine>['production']

// baseIndex replaces the all-sites array when membership changes.
const positions = new WeakMap<Base[], Map<Base, number>>()
export function sitePositions(bases: Base[]) {
  const known = positions.get(bases)
  if (known) return known
  const indices = new Map<Base, number>()
  for (let i = 0; i < bases.length; i++) indices.set(bases[i], i)
  positions.set(bases, indices)
  return indices
}

// Production groups sites by owner. Extraction and atmospheric release
// accumulate in world order, including the climates of inactive sites.
export function prepareEnvironment(w: World) {
  const bases = baseIndex(w).all
  const plan = environmentLedger(w, bases)
  const indices = sitePositions(bases)
  const extraction = w.extraction, districts = w.oreDistricts
  const output = 2 + plan.words
  const size = output + bases.length * mined.length
  let global: Float64Array, rows: Float64Array
  return {
    words: size + bases.length,
    bind(monthly: Monthly) {
      global = monthly.allocate(size)
      global[0] = bases.length
      global[1] = 0
      rows = global.subarray(2, output)
      plan.write(rows)
      return global
    },
    link(sites: Base[], monthly: Monthly) {
      const links = monthly.allocate(sites.length)
      for (let i = 0; i < sites.length; i++) {
        const b = sites[i], index = indices.get(b)!
        links[i] = index
        // Metal belongs to the site's daily meter, never the pooled plant.
        rows[plan.sites + index * siteWords + 16] = b.plant?.made[1] ?? 0
      }
      return links
    },
    post() {
      // No partial posting: an intervening construction or rejected project
      // can change a release and therefore the climate of every local colony.
      if (!global || global[1] !== 1 || w.extraction !== extraction ||
          w.oreDistricts !== districts || baseIndex(w).all !== bases) return false
      for (let i = 0; i < bases.length; i++) {
        const b = bases[i], c = b.climate, j = plan.sites + i * siteWords
        if (plan.bodies.get(b.bodyId) !== rows[j] || b.weather.lon !== rows[j + 1] ||
            +!!b.plant !== rows[j + 2] || +!!b.deposit !== rows[j + 3] ||
            +!!b.ring !== rows[j + 4] || +(b.kind === 'station') !== rows[j + 5] ||
            +(b.kind === 'colony') !== rows[j + 6] ||
            +(b.status === 'abandoned') !== rows[j + 7] ||
            +!!b.blockade !== rows[j + 8] || +!!b.works?.installed.global !== rows[j + 9] ||
            (b.works?.release ?? 0) !== rows[j + 10] || +!!c !== rows[j + 11] ||
            (c && (c.oxygen !== rows[j + 12] || c.nitrogen !== rows[j + 13] ||
              c.water !== rows[j + 14] || c.warming !== rows[j + 15]))) return false
        if (rows[j + 24] < 0 || b.status === 'abandoned') continue
        const made = b.plant!.made, at = output + i * mined.length
        for (let k = 0; k < mined.length; k++) {
          if (made[mined[k]] !== global[at + k]) return false
        }
      }
      plan.post(rows)
      global[1] = 0
      return true
    },
  }
}
