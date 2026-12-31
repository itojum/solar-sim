import { defineTable } from '../storage/soa'
import type { Base } from './types'
import type { Demography } from './demography'
import type { OccupationBook } from './occupations'

export type PopulationRow = number[] | Float64Array

const cohorts = defineTable({
  ages: Float64Array,
  hazards: Float64Array,
  workYears: Float64Array,
})
const jobs = defineTable({
  employed: Float64Array,
  vacancies: Float64Array,
  seeking: Float64Array,
  wages: Float64Array,
  mismatch: Float64Array,
})
const school = defineTable({ education: Float64Array })

// Views belong to the census or occupation book, not the base's position
// in a mutable listing. A replacement book never aliases an abandoned one.
// Allocate in pages so settlement growth cannot invalidate live views.
const pageSize = 64
function pages<K extends string>(
  layout: {
    allocate: (length: number) => { columns: Record<K, Float64Array> }
  },
  width: number,
) {
  let columns: Record<K, Float64Array>
  let next = pageSize
  return () => {
    if (next === pageSize) {
      columns = layout.allocate(width * pageSize).columns
      next = 0
    }
    const start = next++ * width
    const row = {} as Record<K, Float64Array>
    for (const key in columns)
      row[key] = columns[key].subarray(start, start + width)
    return row
  }
}

function bind(source: PopulationRow, row: Float64Array) {
  // Preserve absent fields and legacy partial vectors for the existing
  // initialization or migration code. Never truncate a malformed record.
  if (!source || source.length !== row.length) return source
  row.set(source)
  return row
}

export class PopulationColumns {
  private nextCensus = pages(cohorts, 21)
  private nextJobs = pages(jobs, 12)
  private nextSchool = pages(school, 6)
  private census = new WeakMap<Demography, ReturnType<typeof this.nextCensus>>()
  private workforce = new WeakMap<
    OccupationBook,
    ReturnType<typeof this.nextJobs> & ReturnType<typeof this.nextSchool>
  >()

  // Called during the existing settlement traversal, never per simulation day.
  bind(base: Base) {
    const d = base.demography
    if (d) {
      let row = this.census.get(d)
      if (!row) {
        row = this.nextCensus()
        this.census.set(d, row)
      }
      if (d.ages && d.ages !== row.ages) d.ages = bind(d.ages, row.ages)
      if (d.hazards && d.hazards !== row.hazards)
        d.hazards = bind(d.hazards, row.hazards)
      if (d.workYears && d.workYears !== row.workYears)
        d.workYears = bind(d.workYears, row.workYears)
    }
    const o = base.occupations
    if (!o) return
    let row = this.workforce.get(o)
    if (!row) {
      row = { ...this.nextJobs(), ...this.nextSchool() }
      this.workforce.set(o, row)
    }
    if (o.employed !== row.employed)
      o.employed = bind(o.employed, row.employed)
    if (o.vacancies !== row.vacancies)
      o.vacancies = bind(o.vacancies, row.vacancies)
    if (o.seeking !== row.seeking) o.seeking = bind(o.seeking, row.seeking)
    if (o.wages !== row.wages) o.wages = bind(o.wages, row.wages)
    if (o.mismatch !== row.mismatch)
      o.mismatch = bind(o.mismatch, row.mismatch)
    if (o.education !== row.education)
      o.education = bind(o.education, row.education)
  }
}

// Neither JSON nor structured clone should publish an entire page when
// only one site's figures are requested.
export function exportOccupations(o?: OccupationBook) {
  if (!o) return o
  let copy: OccupationBook | undefined
  for (const key of [
    'employed',
    'vacancies',
    'seeking',
    'wages',
    'mismatch',
    'education',
  ] as const) {
    const values = o[key]
    if (values instanceof Float64Array) {
      copy ??= { ...o }
      copy[key] = Array.from(values)
    }
  }
  return copy ?? o
}

export function exportPopulation(base: Base) {
  const d = base.demography
  let copy: Demography | undefined
  if (d) {
    for (const key of ['ages', 'hazards', 'workYears'] as const) {
      const values = d[key]
      if (values instanceof Float64Array) {
        copy ??= { ...d }
        copy[key] = Array.from(values)
      }
    }
  }
  const occupations = exportOccupations(base.occupations)
  if (!copy && occupations === base.occupations) return base
  const result = { ...base }
  if (copy) result.demography = copy
  if (occupations) result.occupations = occupations
  return result
}
