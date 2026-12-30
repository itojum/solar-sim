import { assert, test } from 'vitest'
import { efficiencyGrade, maxEfficiency } from '../data/efficiency'
import { earthOutput } from './regionalFactors'
import { automationRate, hiringRatio } from './automation'
test('factor lookup matches live left-to-right arithmetic across all Earth classes', () => {
  const levels = [0, 1, 2, 3, 4, 5, 2.371]
  for (let i = 1; i <= maxEfficiency; i++) levels.push(efficiencyGrade(i))
  for (let i = 5; i < 40; i++)
    for (let r = 0; r < 5; r++)
      for (const tech of levels) {
        const region = 4294967295 - r
        const group = (region + Math.floor((i - 5) / 3)) % 5
        const local = group === 0 ? 2.05 : group === 1 ? 0.48 : 1.26
        const effective = 17.7463 + i
        const cluster = (i + 1) / 77
        assert.equal(
          earthOutput(i, region, effective, tech, cluster),
          effective * local * (0.93 + 0.15 * tech) * (1 + 0.25 * cluster),
        )
      }
})
test('job offers preserve the original staffing rounding for every level', () => {
  for (const name of ['農場', '造船所', '商社', '電子部品工場', '採掘場'])
    for (let i = 1; i <= maxEfficiency; i++)
      assert.equal(hiringRatio(name, i), 1 - automationRate(name, i))
})
