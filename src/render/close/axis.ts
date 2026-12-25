import { moons } from '../../data/moons'
import { elementsAt } from '../../orbit'
import { MathUtils, Vector3 } from 'three'

// Approximate IAU J2000 equatorial north poles (degrees) and signed
// sidereal periods (days). Use the ecliptic north pole convention for all
// textures, including Pluto (opposite its positive rotation pole).
const poles: Record<string, [number, number, number]> = {
  sun: [286.13, 63.87, 25.38],
  mercury: [281.01, 61.415, 58.646],
  venus: [272.76, 67.16, -243.025],
  earth: [0, 90, 0.99727],
  moon: [269.995, 66.54, 27.32166],
  mars: [317.68, 52.886, 1.02596],
  jupiter: [268.06, 64.495, 0.41354],
  saturn: [40.589, 83.537, 0.44401],
  uranus: [257.311, -15.175, -0.71833],
  neptune: [299.36, 43.46, 0.67125],
  vesta: [309.03, 42.23, 0.22259],
  psyche: [33, -7, 0.17485],
  eros: [11.35, 17.22, 0.21959],
  pluto: [312.993, 6.163, -6.38723],
}
const xAxis = new Vector3(1, 0, 0)
const yAxis = new Vector3(0, 1, 0)
export function observerLongitude(id: string) {
  return id === 'pluto' || moons[id]?.parent === 'pluto' ? 255 : 125
}

export function orientation(id: string) {
  if (moons[id]) {
    const el = elementsAt(id, 9496.5)
    const i = MathUtils.degToRad(el.i),
      node = MathUtils.degToRad(el.node)
    const direction = Math.cos(i) < 0 ? -1 : 1
    const north = new Vector3(
      Math.sin(i) * Math.sin(node),
      -Math.sin(i) * Math.cos(node),
      Math.cos(i),
    )
      .applyAxisAngle(xAxis, -Math.PI / 2)
      .applyAxisAngle(yAxis, MathUtils.degToRad(270 - observerLongitude(id)))
      .multiplyScalar(direction)
    return {
      north,
      rate: (direction * 0.053) / Math.pow(moons[id].period, 0.32),
    }
  }
  const [ra, dec, period] = poles[id] ?? poles.earth
  const d = MathUtils.degToRad(dec),
    a = MathUtils.degToRad(ra)
  // Equatorial → ecliptic → camera basis. View from ecliptic longitude
  // 125°, north up. Pole azimuth and inclination survive this projection.
  // Pluto: observe from 255° to expose the surveyed northern hemisphere.
  const observer = observerLongitude(id)
  const north = new Vector3(
    Math.cos(d) * Math.cos(a),
    Math.cos(d) * Math.sin(a),
    Math.sin(d),
  )
    .applyAxisAngle(xAxis, MathUtils.degToRad(-23.43928))
    .applyAxisAngle(xAxis, -Math.PI / 2)
    .applyAxisAngle(yAxis, MathUtils.degToRad(270 - observer))
  // Compress period differences for visual inspection only.
  const rate = (0.053 * Math.sign(period)) / Math.pow(Math.abs(period), 0.32)
  return { north, rate }
}
