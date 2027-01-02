import { populationShares, regions, type RegionId } from './regions'

// Scenario percentages before centering, not observations. Ages 40–64
// account for the remainder of each region's population.
const profiles: Record<
  RegionId,
  [young: number, adult: number, elder: number]
> = {
  北アメリカ: [25, 27, 16],
  南アメリカ: [30, 31, 10],
  ヨーロッパ: [20, 24, 21],
  中東: [37, 33, 6],
  アフリカ: [49, 30, 4],
  インド: [34, 33, 8],
  ロシア: [23, 25, 17],
  中国: [22, 26, 16],
  日本: [27, 29, 13],
  オセアニア: [29, 29, 13],
}

// Keep the 2026 global reference population used for standard mortality.
const ids = Object.keys(profiles) as RegionId[]
const total = ids.reduce((n, id) => n + regions[id].millions, 0)
const correction = [31, 29, 12].map(
  (target, i) =>
    target -
    ids.reduce((n, id) => n + regions[id].millions * profiles[id][i], 0) /
      total,
)

export function openingAges(
  region: RegionId,
  capital: boolean,
  capitalShare?: number,
) {
  const profile = profiles[region]
  const young = (profile[0] + correction[0]) / 100
  // Offset the capital's two-point premium across all other residents.
  const share =
    capitalShare ?? populationShares[regions[region].cities.length][0]
  const shift = capital ? 2 : (-2 * share) / (100 - share)
  const adult = (profile[1] + correction[1] + shift) / 100
  const elder = (profile[2] + correction[2]) / 100
  return { young, adult, mature: 1 - young - adult - elder, elder }
}
