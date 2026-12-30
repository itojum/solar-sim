import type { Region, engine } from '../wasm/engine'
import type { Base } from './types'
import type { District } from './regionalProduction'
import type { ProductionLine } from './products'
import { gradeWords, prepareGrades } from './lotGrade'
import {
  allocationRegionWords,
  allocationSiteWords,
  prepareSites,
  siteWords,
} from './siteAllocation'
import { learningSiteWords, prepareLearning } from './clusterLearning'

type Monthly = NonNullable<typeof engine>['production']

// Allocate once before binding any typed views. Only pooled sites need a
// journal of their own. The upper bound covers every possible recipe.
export function monthlyWords(areas: number, sites: number, pooled: number) {
  return areas * (gradeWords + allocationRegionWords) +
    sites * learningSiteWords + pooled * allocationSiteWords
}

// Keep the section order in lockstep with closeMarkets. All three jobs
// consume the production result in place, without returning to the host.
export function prepareMonthlyBatch(
  monthly: Monthly,
  block: Region,
  b: Base,
  sites: Base[],
  district: District | undefined,
  lines: ProductionLine[],
  normal: ArrayLike<number>,
  firstPair: number,
) {
  const sizes = block.clearing!.sections
  sizes[0] = gradeWords
  sizes[1] = district ? siteWords(district, block.dockStart - firstPair) : 0
  sizes[2] = sites.length * learningSiteWords
  const grades = monthly.allocate(sizes[0])
  prepareGrades(b, b.plant!, lines, block.costs.enabled, grades)
  if (district) prepareSites(district, monthly.allocate(sizes[1]))
  const learning = monthly.allocate(sizes[2])
  prepareLearning(sites, normal, learning)
  return { grades, learning }
}
