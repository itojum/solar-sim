import { expect, it, vi } from 'vitest'
import * as orbit from '../orbit/kepler'
import { createWorld } from './index'
import { remoteRate, serviceRoutes, withServiceRoutes } from './serviceRoutes'

it('shares body positions and two-way delays for one clearing only', ({ onTestFinished }) => {
  const w = createWorld(2026)
  const { b0: earth, b1: second, b2: moon, b3: mars } = w.bases
  earth.bodyId = second.bodyId = 'earth'
  moon.bodyId = 'moon'
  mars.bodyId = 'mars'
  const day = w.day
  const earthMars = remoteRate(earth, mars, day)
  const moonMars = remoteRate(moon, mars, day)
  const later = remoteRate(earth, mars, day + 30)
  const lookup = vi.spyOn(orbit, 'position')
  onTestFinished(() => lookup.mockRestore())

  withServiceRoutes(w, () => {
    expect(remoteRate(earth, second, day)).toBe(1)
    expect(lookup).not.toHaveBeenCalled()
    expect(remoteRate(earth, mars, day)).toBe(earthMars)
    expect(remoteRate(mars, second, day)).toBe(earthMars)
    expect(remoteRate(moon, mars, day)).toBe(moonMars)
    // The Wasm table also needs the Moon-Earth link, but no new body.
    serviceRoutes([moon, mars, second], w)
    expect(lookup).toHaveBeenCalledTimes(3)
    expect(remoteRate(earth, mars, day + 30)).toBe(later)
    expect(lookup).toHaveBeenCalledTimes(5)
  })
  withServiceRoutes(w, () => {
    expect(remoteRate(mars, earth, day)).toBe(earthMars)
    expect(lookup).toHaveBeenCalledTimes(7)
  })
})
