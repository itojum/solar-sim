import type { Region, engine } from '../wasm/engine'
import type { Base, Faction, World } from './types'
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
import type { replacementDesk } from './process'
import { operatingSites } from './workplaces'
import { strata } from './households'
import { prepareRenewal, renewalWords } from './monthlyRenewal'
import { prepareUpkeep, upkeepWords } from './monthlyUpkeep'
import { housingWords, prepareHousing } from './monthlyHousing'
import { planWorks, worksWords } from './monthlyWorks'
import { prepareCapital, capitalWords } from './monthlyCapital'
import { constructionWords, jobCount, prepareConstruction } from './monthlyConstruction'
import { prepareProjects, projectWords } from './projectBuild'
import { prepareReclaim, reclaimWords } from './monthlyReclaim'
import { academyWords, prepareAcademy } from './monthlyAcademy'
import { invoiceWords, prepareInvoices } from './monthlyInvoices'
import { prepareReview, reviewWords } from './monthlyReview'
import { branchWords, prepareBranches } from './monthlyBranches'
import { prepareResidents, residentWords } from './monthlyResidents'
import { basicSize, basicWords } from './monthlyBasics'
import { paymentWords } from './monthlyPayments'
import { START_DAY } from './core'
import { portTerms, portWords, preparePorts } from './monthlyPorts'
import { populationWords, preparePopulation } from './monthlyPopulation'

type Monthly = NonNullable<typeof engine>['production']

// Allocate once before binding any typed views. Only pooled sites need a
// journal of their own. The upper bound covers every possible recipe.
export function monthlyWords(areas: number, sites: number, pooled: number, active?: Base[]) {
  let extra = 0
  if (active) {
    let capital = 0, shops = 0, factories = 0, facilities = 0, groups = 0, jobs = 0
    for (const b of active) {
      jobs += jobCount(b)
      if (b.factoryProjects?.length) capital += capitalWords(b)
      if (b.homesite || b.slipway || b.construction) capital += worksWords(b)
      factories += b.factories?.length ?? 0
      facilities += b.facilities.length
      shops += Math.max(operatingSites(b).length, (b.factories?.length ?? 0) + b.facilities.length + 8)
      groups += b.households?.groups.length ?? strata.length
    }
    extra = capital + renewalWords(areas, sites, shops) +
      upkeepWords(areas, sites, factories, facilities) +
      housingWords(areas, sites, groups) + projectWords(areas, sites) +
      reclaimWords(sites) + academyWords(sites, shops) + constructionWords(sites, jobs) + (jobs ? sites * 4 : 0) +
      invoiceWords(sites, factories, facilities) + reviewWords(areas, factories, shops) +
      residentWords(areas, sites) + branchWords(areas, sites, shops) + portWords(areas, sites) +
      populationWords(sites) + paymentWords(areas, shops, factories) +
      basicWords(areas, sites, facilities)
  }
  return extra + areas * (gradeWords + allocationRegionWords) +
    sites * learningSiteWords + pooled * allocationSiteWords
}

// Keep the section order in lockstep with closeMarkets. Later jobs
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
  owner: Faction,
  book: { desk: ReturnType<typeof replacementDesk>; dockLosses: number[] },
  world?: World,
  terms?: Float64Array,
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
  sizes.fill(0, 3)
  if (!world) return { grades, learning }
  const renewal = prepareRenewal(b, book.desk, monthly)
  sizes[3] = renewal.data.length
  const upkeep = prepareUpkeep(b, owner, sites, district, book.dockLosses, renewal.expansion, monthly)
  sizes[4] = upkeep.length
  // Construction draws from the same regional warehouse as housing.
  // Until it is in the batch, interleave it with home repairs in site order.
  const eligible = (site: Base) => !world.postwar?.some(c => c.baseId === site.id)
  const housing = sites.every(eligible) ? prepareHousing(sites, district, monthly) : undefined
  sizes[5] = housing?.length ?? 0
  const development = prepareProjects(world, sites, eligible, renewal.cash, monthly)
  sizes[6] = development?.data.length ?? 0
  const recycling = prepareReclaim(sites, eligible, monthly)
  sizes[7] = recycling?.data.length ?? 0
  const academy = prepareAcademy(world, sites, eligible, monthly)
  sizes[8] = academy?.data.length ?? 0
  const work = prepareConstruction(sites, monthly)
  sizes[9] = work?.data.length ?? 0
  const invoices = prepareInvoices(sites, district, monthly)
  sizes[10] = invoices?.data.length ?? 0
  const review = prepareReview(b, owner, district, lines, renewal, monthly, block.costs.enabled)
  sizes[11] = review?.data.length ?? 0
  // Sections 12 and 13 connect the local results to the global ledger.
  // The per-site links are appended by produce after the local sections.
  const residents = prepareResidents(b, sites, owner, (world.day - START_DAY) % 90 === 0, monthly)
  sizes[14] = residents?.data.length ?? 0
  const branches = prepareBranches(district, monthly, review?.accounts)
  sizes[15] = branches?.data.length ?? 0
  const ports = preparePorts(terms ?? portTerms(world), sites, b, monthly)
  sizes[16] = ports.length
  const population = preparePopulation(sites, owner, monthly, renewal.expansion)
  sizes[17] = population?.data.length ?? 0
  // The national claim offsets become known after the last area is ready.
  const basics = monthly.allocate(basicSize(b, district?.sites))
  sizes[21] = basics.length
  const capital = work && prepareCapital(sites, owner, monthly, renewal.cash, work.order)
  sizes[23] = capital?.data.length ?? 0
  if (work) {
    work.contribute = capital?.contribute
    const orders = planWorks(b, sites, district, owner, monthly, renewal.cash, work)
    sizes[24] = orders.rows.length
    work.payment = orders.payment
  }
  return { grades, learning, operating: {
    upkeep, housing, development, recycling, academy, work, invoices, review, residents, branches, ports, population, basics,
  } }
}

export type Operating = NonNullable<ReturnType<typeof prepareMonthlyBatch>['operating']>
