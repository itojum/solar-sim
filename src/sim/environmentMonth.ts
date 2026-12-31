import { environments } from '../data/environments'
import { mined, oreModel } from './ore'
import type { World } from './types'

const { fields, earthLand, past, sectors, radius } = oreModel
const siteWords = 28
const local = 9 + 2 * mined.length
const bodyWords = local + sectors * (mined.length + 1)

// Districts hold cumulative output. The original estimate never grows when
// old operations resume, and each plant gets its own mutable survey result.
export function environmentMonth(w: World) {
  const bases = Object.values(w.bases)
  const bodies = new Map<string, number>()
  const rows = [0, earthLand, past, sectors, +!w.extraction]
  for (const i of mined) rows.push(fields[i].yearly, fields[i].years)
  const start = rows.length
  function ore(row?: ArrayLike<number>) {
    for (const i of mined) rows.push(row?.[i] ?? 0)
  }
  function body(id: string) {
    if (bodies.has(id)) return
    bodies.set(id, bodies.size)
    const district = w.oreDistricts?.[id]
    rows.push(
      +(id === 'earth'),
      radius(id),
      environments[id]?.gravity ?? 0,
      +!!district,
      -1,
      0,
      0,
      0,
      0,
    )
    ore(w.extraction?.[id])
    ore(district?.initial)
    for (let i = 0; i < sectors; i++) ore(district?.local[i])
    for (let i = 0; i < sectors; i++) rows.push(-1)
  }
  if (!w.extraction) body('earth')
  for (const b of bases) body(b.bodyId)
  rows[0] = bodies.size
  const sites = rows.length
  for (const b of bases) {
    const c = b.climate
    rows.push(
      bodies.get(b.bodyId)!,
      b.weather.lon,
      +!!b.plant,
      +!!b.deposit,
      +!!b.ring,
      +(b.kind === 'station'),
      +(b.kind === 'colony'),
      +(b.status === 'abandoned'),
      +!!b.blockade,
      +!!b.works?.installed.global,
      b.works?.release ?? 0,
      +!!c,
      c?.oxygen ?? 0,
      c?.nitrogen ?? 0,
      c?.water ?? 0,
      c?.warming ?? 0,
    )
    ore(b.plant?.made)
    rows.push(-1, 0, 0, 0)
  }
  return {
    rows,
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
