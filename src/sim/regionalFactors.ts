import { efficiencyGrade, maxEfficiency } from '../data/efficiency'

// All nonspecialty Earth lines have one of five location classes.
// Preserve the left-to-right product: rounding affects later allocation.
const locations = Float64Array.from([2.05, 0.48, 1.26, 1.26, 1.26])
const offsets = Uint8Array.from({ length: 40 }, (_, i) =>
  i < 5 ? 0 : Math.floor((i - 5) / 3),
)
// Five generations, with efficiency grades in steps of 1/20.
const technology = new Float64Array(5 * 20 + 1)
function register(value: number) {
  const index = Math.round(value * 20)
  if (index < technology.length && index / 20 === value)
    technology[index] = 0.93 + 0.15 * value
}
for (let i = 0; i <= maxEfficiency; i++) {
  register(i)
  register(efficiencyGrade(i))
}
export function earthOutput(
  i: number,
  region: number,
  effective: number,
  tech: number,
  cluster: number,
) {
  const index = tech * 20
  const factor = technology[index] || 0.93 + 0.15 * tech
  return (
    effective *
    locations[(region + offsets[i]) % 5] *
    factor *
    (1 + 0.25 * cluster)
  )
}
