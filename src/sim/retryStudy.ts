import type { Route } from '../orbit'
import type { Base, Faction, Ship, World } from './types'

// Only installed for the individual world under study. No callbacks in saves.
export type RetryPlan = {
  core?: number
  fuel?: number
  water?: number
  parts?: number
}
export type RetryStudy = {
  plan(
    f: Faction,
    origin: Base,
    route: Route,
    site: Base,
    passengers: number,
  ): RetryPlan | undefined
  dispatch(s: Ship, bill: number, plan?: RetryPlan): void
  land(s: Ship, b?: Base): void
  evacuate(b: Base, passengers: number): void
  withdraw(b: Base): void
}
export const retryStudies = new WeakMap<World, RetryStudy>()
