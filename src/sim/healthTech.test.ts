import { it, expect } from 'vitest'
import { healthTech } from './healthTech'
import { createWorld, step } from './index'
import { specialistShare } from './employment'
import { serviceWork } from './services'
it('keeps clinical treatments local and caches by commissioned generation', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 90; i++) step(w)
  const b = w.bases.b0,
    f = w.factions[b.ownerId],
    gear = b.equipment!
  const initialMedicine = gear.医療.levels.medicine
  const start = healthTech(b, f)
  f.tech.medicine = 5
  b.habitat!.level = 5
  f.tech.life = 5
  const hygiene = healthTech(b, f)
  expect(hygiene.sanitation).toBeGreaterThan(start.sanitation)
  expect(hygiene.treatment).toBe(start.treatment)
  const prior = specialistShare('医療', b),
    work = () => serviceWork(b, '医療', 1, 40).output
  const output = work()
  gear.医療.levels.medicine = 5
  const advanced = healthTech(b, f)
  expect(advanced.treatment).toBe(1)
  expect(advanced.longevity).toBe(1)
  expect(specialistShare('医療', b)).toBeGreaterThan(prior)
  expect(work()).toBeGreaterThan(output)
  expect(healthTech(structuredClone(b), f)).toBe(advanced)
  gear.医療.levels.medicine = initialMedicine
  expect(healthTech(b, f)).toBe(hygiene)
})
