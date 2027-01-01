import type { Base, World, Faction } from './types'
import { material } from './materialId'
import data from '../data/economy.json'

function emptyRegion() {
  return {
    attempts: 0,
    investment: 0,
    failed: 0,
    lost: 0,
    returns: 0,
    reopened: 0,
    withdrawals: 0,
    repeats: 0,
    settledDays: 0,
    evacuated: 0,
    missing: 0,
    power: 0,
    supplies: 0,
    damage: 0,
    staffing: 0,
    unknown: 0,
    deferred: 0,
    reduced: 0,
  }
}
type Region = ReturnType<typeof emptyRegion>
type Warning = {
  day: number
  life: number
  energy: number
  industry: boolean
  supplies: boolean
}
export type ReturnStudy = {
  active: boolean
  byRegion: Record<string, Region>
  warnings: Record<string, Warning>
}
export function region(study: ReturnStudy, owner: string, body: string) {
  return (study.byRegion[owner + '/' + body] ??= emptyRegion())
}
export function withdrawal(w: World, b: Base, study: ReturnStudy) {
  if (b.kind !== 'colony' || b.unmanned || b.ring) return
  const r = region(study, b.ownerId, b.bodyId)
  r.withdrawals++
  if (study.warnings[b.id]) r.repeats++
  r.settledDays += Math.max(0, w.day - (b.settledAt ?? b.founded))
  r.evacuated +=
    (b.evacuationBoardings ?? 0) + (b.lastAbandonment?.evacuated ?? 0)
  r.missing += b.population
  const supplies =
    b.stock.water <= 0 || b.stock.food + (b.plant?.stock[31] ?? 0) <= 0
  const power = b.stock.energy <= 0
  const damage = b.damage >= 0.62
  const staffing = !!b.labor?.force && (b.labor.staffingGapRate ?? 0) > 0.15
  if (power) r.power++
  if (supplies) r.supplies++
  if (damage) r.damage++
  if (staffing) r.staffing++
  if (!(power || supplies || damage || staffing)) r.unknown++
  const { life, energy } = w.factions[b.ownerId].tech
  study.warnings[b.id] = {
    day: w.day,
    life,
    energy,
    industry: power || damage || staffing,
    supplies,
  }
}
// For a second attempt, compare the extra stores and repair burden
// with reducing the crew. The normal tender still charges actual prices.
export function returnTerms(
  w: World,
  f: Faction,
  b: Base,
  origin: Base,
  n: number,
  repair: number,
) {
  const study = w.returnStudy
  const warning = study?.warnings[b.id]
  if (!study?.active || !warning) return
  const r = region(study, f.id, b.bodyId)
  const upgraded = f.tech.life > warning.life || f.tech.energy > warning.energy
  const supplies = warning.supplies && !upgraded
  const minDays = supplies ? 840 : warning.industry && !upgraded ? 600 : 360
  const price = origin.plant?.price
  const daily =
    (price?.[0] ?? 0) * data.resources.water.demand +
    (price?.[2] ?? 0) * data.resources.energy.demand +
    (price?.[3] ?? 0) * data.resources.food.demand
  const fee = repair * (price?.[material] ?? 0)
  const budget = f.budget?.reserves ?? 0
  const cost = (people: number) => (daily * minDays * people) / 1000 + fee
  const small = Math.floor(n / 2)
  if (cost(n) <= budget) return { passengers: n, minDays }
  if (cost(small) <= budget) {
    r.reduced++
    return { passengers: small, minDays }
  }
  r.deferred++
  return { passengers: 0, minDays }
}
