import { it, expect } from 'vitest'
import { conditions, settlement, requirements } from './environment'
import { environments } from '../data/environments'
import { createWorld } from './index'
import { bodies } from './core'
it('derives the mission type from physical conditions and national capabilities', () => {
  const f = createWorld(77).factions.f0
  expect(Object.keys(conditions).sort()).toEqual(Object.keys(bodies).sort())
  expect(settlement('moon', f)).toBe('colony')
  expect(settlement('europa', f)).toBe('blocked')
  f.tech.mining = 4
  f.tech.terraform = 4
  expect(settlement('europa', f)).toBe('mine')
  f.tech.life = 4
  expect(settlement('europa', f)).toBe('colony')
  expect(
    requirements({ ...environments.europa, radiation: 1 }).life,
  ).toBeLessThan(conditions.europa.life)
  for (const t of Object.keys(f.tech) as Array<keyof typeof f.tech>)
    f.tech[t] = 5
  expect(settlement('io', f)).toBe('mine')
  for (const id of ['sun', 'jupiter', 'saturn', 'uranus', 'neptune'])
    expect(settlement(id, f)).toBe('blocked')
})
