// Fixed orbital and engine definitions. Dynamic positions, velocities and
// candidate dates never cross the replay boundary.
import elements from '../orbit/elements.json'
import { moons, parentOf } from '../data/moons'
import { orientation, satelliteEpoch } from '../orbit/satelliteEpoch'
import { boost, cruise } from '../orbit/drive'
const ids = [...Object.keys(elements), 'moon', ...Object.keys(moons)]
export function bodyIndex(id: string) {
  const i = ids.indexOf(id)
  if (i < 0) throw Error('天体の定義がありません ' + id)
  return i
}
const rows = ids.flatMap((id) => {
  const satellite = moons[id]
  if (id === 'moon' || satellite) {
    const entry =
      id === 'moon'
        ? [0.002569555, 0.0549, 5.145, 134.9634, 83.353, 125.04455]
        : [
            satellite.a / 149597870.7,
            satellite.e,
            orientation[id][0],
            orientation[id][3],
            (orientation[id][1] + orientation[id][2]) % 360,
            orientation[id][1],
          ]
    return [
      bodyIndex(parentOf(id)!),
      satellite?.period ?? -1,
      ...entry,
      ...Array(10).fill(0),
    ]
  }
  const el = elements[id as keyof typeof elements]
  return [
    -1,
    0,
    ...el.epoch,
    ...el.rate,
    ...('extra' in el ? el.extra : [0, 0, 0, 0]),
  ]
})
export const navigation = new Float64Array([
  ids.length,
  satelliteEpoch,
  ...boost.map((d) => d.exhaust),
  ...cruise.flatMap((d) => [
    d.thrust,
    d.exhaust,
    d.mass,
    d.power,
    d.heat,
    d.efficiency,
    +!!d.solar,
  ]),
  ...rows,
])
