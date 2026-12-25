import { moons } from './moons'

// Approximate surface or cloud-top conditions. Radiation and geological
// activity are ordinal game scores (0–5), not measured radiation doses.
export interface Environment {
  medium: 'rock' | 'ice' | 'gas' | 'plasma'
  temp: number
  gravity: number
  pressure: number
  radiation: number
  activity: number
}
function site(
  medium: Environment['medium'],
  temp: number,
  gravity: number,
  pressure: number,
  radiation: number,
  activity: number,
): Environment {
  return { medium, temp, gravity, pressure, radiation, activity }
}
export const environments: Record<string, Environment> = {
  vesta: site('rock', -85, 0.25, 0, 2, 0),
  psyche: site('rock', -108, 0.12, 0, 2, 0),
  eros: site('rock', -32, 0.006, 0, 2, 0),
  sun: site('plasma', 5500, 274, 0, 5, 5),
  mercury: site('rock', 167, 3.7, 0, 3, 0),
  venus: site('rock', 464, 8.87, 92, 0, 2),
  earth: site('rock', 15, 9.81, 1, 0, 1),
  moon: site('rock', -23, 1.62, 0, 1, 0),
  mars: site('rock', -63, 3.72, 0.006, 1, 0),
  jupiter: site('gas', -110, 24.79, 1, 5, 4),
  saturn: site('gas', -140, 10.44, 1, 3, 3),
  uranus: site('gas', -195, 8.69, 1, 2, 2),
  neptune: site('gas', -200, 11.15, 1, 2, 4),
  pluto: site('ice', -229, 0.62, 0.00001, 1, 1),
}
const fields: Record<string, [number, number]> = {
  phobos: [1, 0],
  deimos: [1, 0],
  amalthea: [5, 0],
  himalia: [1, 0],
  mimas: [2, 0],
  tethys: [1, 1],
  dione: [1, 1],
  rhea: [1, 0],
  hyperion: [1, 0],
  iapetus: [1, 0],
  miranda: [2, 1],
  ariel: [1, 1],
  umbriel: [1, 0],
  proteus: [1, 0],
  charon: [1, 1],
  io: [5, 5],
  europa: [4, 2],
  ganymede: [2, 1],
  callisto: [1, 0],
  enceladus: [1, 3],
  titan: [0, 1],
  titania: [1, 0],
  oberon: [1, 0],
  triton: [1, 2],
}
const rocky = new Set(['io', 'phobos', 'deimos', 'himalia'])
for (const [id, m] of Object.entries(moons)) {
  const [radiation, activity] = fields[id]
  environments[id] = site(
    rocky.has(id) ? 'rock' : 'ice',
    m.temp,
    m.gravity,
    id === 'titan' ? 1.47 : id === 'triton' ? 0.000014 : 0,
    radiation,
    activity,
  )
}
