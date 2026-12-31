import * as jobFields from './workplaceColumns'
import type { Base, Faction } from './types'
import { localTech } from './localTech'

// Cumulative adoption by equipment generation. Research units are commissioned
// together with their tier design. Values describe progress over 2026, not access.
const prevention = [0, 0, 0.21, 0.46, 0.76, 1]
const clinical = [0, 0, 0.135, 0.395, 0.715, 1]
const lifeExtension = [0, 0, 0.015, 0.105, 0.405, 1]
const shielding = [0, 0, 0.15, 0.55, 0.88, 1]
const digital = [0, 0, 0.19, 0.38, 0.58, 0.78, 0.83, 0.88, 0.92, 0.96, 1]
export function medicalEfficiency(b: Base) {
  const gear = b.equipment?.医療?.levels
  return (
    0.55 * digital[jobFields.automation(gear) ?? 1] + 0.45 * clinical[gear?.medicine ?? 1]
  )
}
export type HealthTech = Readonly<{
  sanitation: number
  treatment: number
  efficiency: number
  longevity: number
  adaptation: number
}>
// Five bounded inputs, at most 6250 immutable combinations across all worlds.
// No per-base state to serialise or invalidate on annexation / retrofit.
const cache: (HealthTech | undefined)[] = []
export function healthTech(b: Base, f: Faction): HealthTech {
  const local = localTech(b, f)
  const gear = b.equipment
  const hospital = gear?.医療?.levels
  const med = hospital?.medicine ?? 1
  const automation = jobFields.automation(hospital) ?? 1
  const water = (gear?.浄水施設 ?? gear?.冷却水再生装置)?.levels.life ?? 1
  // Air handling and shielding are built into the homes themselves.
  const habitat = Math.max(1, Math.min(local.life, b.habitat?.level ?? 1))
  const knowledge = local.medicine
  const key =
    (((knowledge * 5 + water) * 5 + habitat) * 5 + med) * 11 + automation
  return (cache[key] ??= Object.freeze({
    sanitation:
      0.5 * prevention[knowledge] +
      0.35 * prevention[water] +
      0.15 * prevention[habitat],
    treatment: clinical[med],
    efficiency: medicalEfficiency(b),
    longevity: lifeExtension[med],
    adaptation: 0.6 * shielding[med] + 0.4 * shielding[habitat],
  }))
}
