import type { Base } from './types'

// Net power at the receiver after transmission losses at 1 AU. Flight
// guidance and fabrication support use separate staffed workstations.
export type OrbitalLink = {
  owner: string
  crew: number
  mw: number
  gridFuel: number
  freightFuel: number
  linerFuel?: number
  hullMetal: number
}

export function connectOrbit(b: Base, crew: number, modules: number) {
  const link = (b.orbitalLink ??= {
    owner: b.ownerId,
    crew: 0,
    mw: 0,
    gridFuel: 0,
    freightFuel: 0,
    hullMetal: 0,
  })
  const next = Math.min(crew, modules * 10)
  if (link.crew !== next) b.operationBatch = undefined
  link.crew = next
  link.mw = next * 20
  return link
}

export function orbitalCrew(b: Base) {
  const link = b.orbitalLink
  return link &&
    link.owner === b.ownerId &&
    !b.blockade &&
    b.status !== 'abandoned' &&
    b.status !== 'evacuating'
    ? link.crew
    : 0
}

// Substitute power only for fuel which could actually have been burnt.
// Cover fast dispatch first, then steady terrestrial thermal plants.
export function beamPower(b: Base, au: number, fast: number, steady: number) {
  const link = b.orbitalLink!
  if (!orbitalCrew(b)) return 0
  const mw = link.mw * Math.min(1.4, 1 / au ** 2)
  const replaced = Math.min(fast, mw)
  const saved =
    replaced / 3.4 + Math.min(steady, Math.max(0, mw - replaced)) * 0.005
  link.gridFuel += saved
  return saved
}

// At most 5% of outbound propellant and 4% of new structural metal.
// Cap each benefit per job so a small port cannot service arbitrary hulls.
export function flightSaving(b: Base, fuel: number) {
  const n = orbitalCrew(b)
  return Math.min(fuel * Math.min(0.05, n * 0.001), n * 0.1)
}
export function recoveredMetal(b: Base, metal: number) {
  const n = orbitalCrew(b)
  return Math.min(metal * Math.min(0.04, n * 0.001), n * 0.2)
}
