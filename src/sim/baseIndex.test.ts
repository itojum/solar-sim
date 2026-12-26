import { expect, it } from 'vitest'
import { baseIndex } from './baseIndex'
import { createWorld, step } from './index'
import { found } from './economy'
import { secede } from './politics'

it('refreshes ordered membership on founding, independence and restore', () => {
  const w = createWorld(2026)
  const parent = w.factions.f0
  const before = baseIndex(w)
  const b = found(w, parent, 'colony', 'ganymede', '新港', 3500)
  expect(baseIndex(w)).not.toBe(before)
  expect(baseIndex(w).byBody.get(b.bodyId)).toContain(b)
  expect(baseIndex(w).byOwner.get(parent.id)).toContain(b)
  b.status = 'stable'
  b.stability = 90
  b.identity = b.unrest = 90
  secede(w, b, parent)
  expect(b.ownerId).not.toBe(parent.id)
  expect(baseIndex(w).byOwner.get(parent.id)).not.toContain(b)
  expect(baseIndex(w).byOwner.get(b.ownerId)).toEqual([b])
  const copy = structuredClone(w)
  expect(baseIndex(copy).all).toEqual(Object.values(copy.bases))
  expect(baseIndex(copy).byOwner.get(b.ownerId)?.[0]).toBe(copy.bases[b.id])
  for (let i = 0; i < 31; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(w)).toEqual(JSON.stringify(copy))
})
