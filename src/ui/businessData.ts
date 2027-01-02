import { specialistShare } from '../sim/employment'
import type { Base, Business, World } from '../sim/types'
import { academic } from '../sim/labs'
import { extensions } from '../sim/capital'
import { publicLevel } from '../sim/basicCatalog'
import { isService } from '../sim/services'
import { enterprises, factorySlots, landUsed } from '../sim/factories'

export type Office = {
  base: Base
  name: string
  level?: number
  // Holds one of the numbered sites, as opposed to a plant or a service.
  site: boolean
  entry?: Business
  state: Business['state'] | '未集計'
}
// Every operation opens at Lv.1 and gains one with each extension, whether
// public works or its owner pays for it. Worn out equipment lowers it again.
export function facilityLevel(b: Base, name: string) {
  const i =
    name === '造船所' ? 5 : b.facilities.findIndex((v) => v.type === name)
  const grade = b.facilities[i]?.level
  if (grade === 0) return 0
  // Docks open at grade 1 everywhere.
  const base = grade === undefined ? 1 : i < 5 ? publicLevel(b, grade) : grade
  return base + extensions(b.businesses?.[name])
}
export const levelText = (level: number) => 'Lv.' + level
export type SortKey =
  'revenue' | 'rate' | 'profit' | 'reserves' | 'workers' | 'level'

// A closure is a historical record only. It cannot occupy a slot or
// contribute its final cash balance to current operating totals.
export function enterpriseLedger(w: World, bases: Base[]) {
  const rows: Office[] = []
  let slots = 0,
    land = 0,
    docks = 0,
    factories = 0,
    basics = 0,
    services = 0,
    yards = 0
  for (const b of bases) {
    const active = b.status !== 'abandoned'
    if (active) {
      slots += factorySlots(b, w.factions[b.ownerId])
      land += landUsed(b)
      if (b.kind !== 'station') docks++
    }
    const names = new Set(active ? enterprises(b) : [])
    if (active && !b.unmanned && b.housing) {
      services++
      rows.push({
        base: b,
        name: '住宅',
        site: false,
        state: b.businesses ? '稼働' : '未集計',
      })
    }
    if (active && !b.businesses && !b.unmanned && b.academy?.seats) {
      names.add('大学')
      names.add('研究所')
    }
    for (const [name, e] of Object.entries(b.businesses ?? {}))
      if (e.state === '閉鎖') names.add(name)
    for (const name of names) {
      const entry = b.businesses?.[name],
        state = entry?.state ?? '未集計'
      if (state !== '閉鎖') {
        if (
          name === '商社' ||
          name === 'オフィス' ||
          isService(name) ||
          academic(name)
        )
          services++
        else if (name === '造船所') yards++
        else if (b.factories?.includes(name)) factories++
        else basics++
      }
      const level =
        state !== '閉鎖' ? facilityLevel(b, name) || undefined : undefined
      const site =
        name === '造船所' || b.facilities.some((v) => v.type === name)
      rows.push({ base: b, name, level, site, entry, state })
    }
  }
  return { rows, slots, land, docks, factories, yards, basics, services }
}
export function performanceTotals(rows: Office[]) {
  let profit = 0,
    tax = 0,
    taxed = 0,
    reserves = 0,
    rate = 0,
    reported = 0,
    closed = 0
  for (const { entry } of rows) {
    if (!entry) continue
    if (entry.state === '閉鎖') {
      closed++
      continue
    }
    if (entry.tax != null) {
      tax += entry.tax
      taxed++
    }
    profit += entry.profit
    reserves += entry.reserves
    rate += entry.rate
    reported++
  }
  return {
    reported,
    closed,
    tax: taxed ? tax : undefined,
    profit: reported ? profit : undefined,
    reserves: reported ? reserves : undefined,
    rate: reported ? rate / reported : undefined,
  }
}
export function sortedOffices(
  rows: Office[],
  key: SortKey,
  ascending: boolean,
) {
  return rows.slice().sort((a, b) => {
    const x = key === 'level' ? a.level : a.entry?.[key],
      y = key === 'level' ? b.level : b.entry?.[key]
    if (x == null || y == null) return Number(y != null) - Number(x != null)
    return (x - y) * (ascending ? 1 : -1)
  })
}

// Rates and pay are derived after summation. Averaging the individual
// settlements' ratios would overweight small outposts.
export type LaborPoint = [
  force: number,
  employed: number,
  payroll: number,
  incomeTax: number,
  paidWorkers?: number,
  premiums?: number,
]
export function laborTotals(bases: Base[]): LaborPoint | undefined {
  let force = 0,
    employed = 0,
    payroll = 0,
    paidWorkers = 0,
    premiums = 0,
    tax = 0,
    seen = false
  for (const b of bases) {
    if (b.status === 'abandoned' || b.unmanned || !b.labor) continue
    seen = true
    force += b.labor.force
    employed += b.labor.employed
    payroll += b.labor.payroll
    paidWorkers += b.labor.paidWorkers ?? b.labor.employed
    tax += b.labor.incomeTax
    premiums += b.insurance?.premiums ?? 0
  }
  return seen
    ? [force, employed, payroll, tax, paidWorkers, premiums]
    : undefined
}

export function laborMetrics([
  force,
  employed,
  payroll,
  incomeTax,
  paidWorkers = employed,
  premiums = 0,
]: LaborPoint) {
  const unemployed = Math.max(0, force - employed)
  return {
    force,
    employed,
    unemployed,
    unemployment: force > 0 ? (100 * unemployed) / force : null,
    paidWorkers,
    wage: paidWorkers > 0 ? payroll / paidWorkers : null,
    net:
      paidWorkers > 0 ? (payroll - incomeTax - premiums) / paidWorkers : null,
    payroll,
    incomeTax,
  }
}
export function staffing(entry?: Business) {
  const target = entry?.openings ?? entry?.jobs
  return target && entry?.workers != null ? entry.workers / target : undefined
}
// Pay never reads as nothing: a very low wage is still a wage.
export { fineAmount as pay } from './credits'

export const laborTypes = [
  '全区分',
  '高度人材が必要',
  '一般人材のみ',
  '無人施設',
] as const
export function laborType(b: Base, name: string) {
  return b.unmanned
    ? '無人施設'
    : specialistShare(name) > 0
      ? '高度人材が必要'
      : '一般人材のみ'
}
// Full-time posts taken over by the robots a firm has bought.
export function covered(entry?: Business) {
  const share = entry?.robots?.share
  return share && entry?.jobs ? (entry.jobs * share) / (1 - share) : 0
}
export function retained(entry?: Business) {
  return entry?.state === '閉鎖' ||
    entry?.workers == null ||
    entry.openings == null
    ? 0
    : Math.max(0, entry.workers - entry.openings)
}

// Closed plants stay on the books as records, never in a count of facilities.
export const openFacilities = (w: World, bases: Base[]) =>
  enterpriseLedger(w, bases).rows.filter((r) => r.state !== '閉鎖').length
