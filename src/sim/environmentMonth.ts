import { environments } from '../data/environments'
import { mined, oreModel } from './ore'
import type { Base, World } from './types'

const { fields, earthLand, past, sectors, radius } = oreModel
export const siteWords = 28
const local = 9 + 2 * mined.length
const bodyWords = local + sectors * (mined.length + 1)

// Districts hold cumulative output. The original estimate never grows when
// old operations resume, and each plant gets its own mutable survey result.
export function environmentMonth(w: World) {
  const plan = environmentLedger(w, Object.values(w.bases))
  const rows = Array<number>(plan.words)
  plan.write(rows)
  return { rows, post: plan.post }
}

// Both monthly paths use exactly the same body and site offsets. The
// combined pass writes directly to the preallocated Wasm arena.
export function environmentLedger(w: World, bases: Base[]) {
  const bodies = new Map<string, number>()
  if (!w.extraction) bodies.set('earth', 0)
  for (const b of bases) {
    if (!bodies.has(b.bodyId)) bodies.set(b.bodyId, bodies.size)
  }
  const start = 5 + 2 * mined.length
  const sites = start + bodies.size * bodyWords
  return {
    bodies,
    sites,
    words: sites + bases.length * siteWords,
    write(rows: Float64Array | number[]) {
      let at = 0
      function ore(row?: number[]) {
        for (const i of mined) rows[at++] = row?.[i] ?? 0
      }
      rows[at++] = bodies.size
      rows[at++] = earthLand
      rows[at++] = past
      rows[at++] = sectors
      rows[at++] = +!w.extraction
      for (const i of mined) {
        rows[at++] = fields[i].yearly
        rows[at++] = fields[i].years
      }
      for (const id of bodies.keys()) {
        const district = w.oreDistricts?.[id]
        rows[at++] = +(id === 'earth')
        rows[at++] = radius(id)
        rows[at++] = environments[id]?.gravity ?? 0
        rows[at++] = +!!district
        rows[at++] = -1
        rows.fill(0, at, at + 4)
        at += 4
        ore(w.extraction?.[id])
        ore(district?.initial)
        for (let i = 0; i < sectors; i++) ore(district?.local[i])
        rows.fill(-1, at, at + sectors)
        at += sectors
      }
      for (const b of bases) {
        const c = b.climate
        rows[at++] = bodies.get(b.bodyId)!
        rows[at++] = b.weather.lon
        rows[at++] = +!!b.plant
        rows[at++] = +!!b.deposit
        rows[at++] = +!!b.ring
        rows[at++] = +(b.kind === 'station')
        rows[at++] = +(b.kind === 'colony')
        rows[at++] = +(b.status === 'abandoned')
        rows[at++] = +!!b.blockade
        rows[at++] = +!!b.works?.installed.global
        rows[at++] = b.works?.release ?? 0
        rows[at++] = +!!c
        rows[at++] = c?.oxygen ?? 0
        rows[at++] = c?.nitrogen ?? 0
        rows[at++] = c?.water ?? 0
        rows[at++] = c?.warming ?? 0
        ore(b.plant?.made)
        rows[at++] = -1
        rows[at++] = 0
        rows[at++] = 0
        rows[at++] = 0
      }
    },
    post(data: Float64Array) {
      function copy(to: number[], at: number) {
        for (let i = 0; i < mined.length; i++) to[mined[i]] = data[at + i]
      }
      if (!w.extraction) {
        w.extraction = { earth: Array<number>(15).fill(0) }
        copy(w.extraction.earth, start + 9)
      }
      const books = w.extraction
      const districts = (w.oreDistricts ??= {})
      for (const [index, b] of bases.entries()) {
        const j = sites + index * siteWords
        const k = start + data[j] * bodyWords
        const sector = data[j + 24]
        if (data[j + 25]) {
          const id = b.bodyId
          const total = (books[id] ??= Array<number>(15).fill(0))
          if (!districts[id]) {
            const initial = total.slice()
            copy(initial, k + 9 + mined.length)
            districts[id] = { initial, local: {} }
          }
          copy(total, k + 9)
          const row = (districts[id].local[sector] ??=
            Array<number>(15).fill(0))
          copy(row, k + local + sector * mined.length)
        }
        if (sector >= 0)
          copy((b.plant!.digging ??= Array<number>(15).fill(1)), j + 16)
        if (data[j + 26]) b.works!.release = 0
        if (data[j + 27])
          b.climate = {
            ...bases[data[k + 4]].climate,
            oxygen: data[k + 5],
            nitrogen: data[k + 6],
            water: data[k + 7],
            warming: data[k + 8],
          }
      }
    },
  }
}
