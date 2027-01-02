import type { EnterpriseStock } from './sales'
import type { TradePeriod, DutyReview } from './dutyPolicy'
import type { Freighter, ParkedHull } from './freighter'
import type { Policy } from './tariff'
import type { Budget } from './budget'
import type { Plant, Accounts, Deal, Meter } from './accounts'
import type { Contract } from './commerce'
import type { Market, TradeQuote } from './market'
import type { Route } from '../orbit'
import data from '../data/economy.json'
// Keep the existing boolean API (false = regions, true = random nations).
export type OpeningMode = boolean | 'countries'
export type Id = string
export type Resource = keyof typeof data.resources
export type Goods = Record<Resource, number>
export type Tech =
  | 'propulsion'
  | 'life'
  | 'mining'
  | 'weapons'
  | 'terraform'
  | 'energy'
  | 'automation'
  | 'medicine'
  | 'shipbuilding'
  | 'navigation'
export type Values = Record<import('../data/values').Axis, number>
export type Faction = {
  countryId?: string
  cycle?: import('./cycle').Cycle
  region?: import('../data/regions').RegionId
  bank?: import('./credit').Bank
  insurance?: import('./insurance').Insurance
  prospects?: Record<string, number>
  frontier?: { turn: number; promising: string[] }
  researchFreezeUntil?: number
  landingReview?: number
  // Expeditions bought since the last budget, already paid by the treasury.
  settlementBill?: number
  // Ships built for other states since the last budget, already in the treasury.
  yardReceipts?: number
  expansionReview?: number
  monitor?: import('./observation').Monitor
  subsidyBudget?: {
    allocations?: Partial<Record<import('./subsidies').Purpose, number>>
    limit: number
    requested: number
    paid: number
    opening: boolean
  }
  lastFreightDay?: number
  recovering?: boolean
  overlordId?: Id
  subjectSince?: number
  mergedInto?: Id
  // The merger was the succession of a country that lost its last residents.
  extinct?: boolean
  mergedAt?: number
  bilateral?: Record<Id, number>
  safeguards?: Record<number, import('./safeguard').Safeguard>
  customsPartner?: string
  tradeWindow?: TradePeriod[]
  duties?: DutyReview
  policy?: Policy
  tradeCabinet?: {
    since: number
    candidate?: Policy
    reviews: number
    pressure: number
  }
  priceTerms?: { index: number; cpi?: number }
  budget?: Budget
  course?: import('./doctrine').FiscalCourse
  government?: import('./government').Government
  accounts?: Accounts
  id: Id
  name: string
  color: string
  parentId?: Id
  founded: number
  values: Values
  tech: Record<Tech, number>
  knowledge?: import('./technology').Knowledge
  tradeProfit?: number
  project?: Tech
  research: number
  truce: number
  capitalId: Id
  bonuses: Record<string, number>
}
// Route planning needs technology levels, including those of a local port
// or an installed engine, without copying the owner's other state.
export type TechSource = Pick<Faction, 'tech'>
export type Weather = {
  daylight?: number
  name: string
  cloud: number
  temp: number
  precipitation: number
  lat: number
  lon: number
}
export type ColonyStatus =
  | 'settling'
  | 'stable'
  | 'declining'
  | 'evacuating'
  | 'abandoned'
  | 'recovering'
// Number identifies a household group, string identifies a business at the site.
export type RecoveryShare = {
  site: string
  owner: number | string
  amount: number
}
export type Business = {
  utility?: import('./utilityService').UtilityContract
  // Agreed full-shift rate retained across temporary service work sharing.
  serviceOffer?: number
  clientCost?: number
  serviceCoverage?: number
  recoveryShares?: RecoveryShare[]
  valueAdded?: number
  delinquent?: number
  // Development loans written off, less the profits earned since.
  badDebt?: number
  writtenOffWages?: number
  capitalBase?: number
  originalBase?: number
  earningsTrend?: number
  openingSales?: number
  turnoverTrend?: number
  // Physical units per closing, kept with the equipment during a shutdown.
  recentOutput?: number
  liquidationDeferred?: number
  capital?: import('./capital').EquipmentStock
  trainedLimit?: number
  manualShift?: boolean
  specialists?: number
  departures?: number
  hired?: number
  dismissed?: number
  mobilityFraction?: number
  laborPlan?: { hiringDay: number; remaining: number; wageDay: number; hourly: number }
  exitRemainder?: number
  quitRemainder?: number
  quits?: number
  strike?: number
  inventory?: number
  soldCost?: number
  stockChange?: number
  subsidy?: number
  grant?: { paid?: number; reason: string; rate: number; request: number }
  reinvested?: number
  // Paid-in capital held by the institutional investors of each country.
  outside?: Record<string, number>
  // Working capital raised for orders since the firm last had enough of its own.
  raised?: number
  // Unearned customer cash, and refunds covered by the port's merchants.
  customerFunds?: number
  merchantDue?: number
  // Owed to the bank until the buyers of goods at sea pay.
  advanced?: number
  // Cost of goods lately at sea: the cash a firm needs until buyers pay.
  float?: number
  // Wages a closed firm still owes, payable from its cargoes when they land.
  wageClaim?: number
  investor?: string
  turnaround?: {
    kind: '追加出資' | '事業買収' | '破産清算' | '新規参入' | '再生融資'
    funding?: {
      privateCapital: number
      loan: number
      domestic: number
      foreign: number
    }
    day: number
    amount: number
    expected?: number
  }
  // Work cells bought to cover posts nobody fills: units in service, book value,
  // and the fraction of posts they cover.
  robots?: { units: number; value: number; share: number }
  expansion?: number
  // Pits opened for export: standard lines as in Base.industry, and book value.
  pit?: { units: number; value: number; pooled?: boolean }
  hours?: number
  disbursed?: number
  arrears?: number
  wage?: number
  payroll?: number
  openings?: number
  newHire?: boolean
  tax?: number
  revenue?: number
  cost?: number
  capacity?: number
  workers?: number
  jobs?: number
  method?: string
  rate: number
  profit: number
  reserves: number
  losses: number
  state: '稼働' | '減産' | '休止' | '閉鎖'
  reason: string
  closedDay?: number
  // The building went to another trade when this one closed.
  converted?: boolean
}
export type FactoryProject = {
  // No bank will lend for it; shareholders and public works pay.
  unbanked?: boolean
  investor?: string
  investment?: number
  outside?: Record<string, number>
  name: string
  months: number
  progress: number
  cost: Goods
  units?: number
  // Share of a closed plant's building that can still be used.
  standing?: number
}
export type Base = {
  cultures?: import('./cultureLedger').CultureLedger
  cityId?: string
  economyTier?: import('./smallEconomy').EconomyTier
  orbitalLink?: import('./orbitalService').OrbitalLink
  operationBatch?: import('./operationBatch').OperationBatch
  // Live view only: frames carry this in place of the whole plant.
  larder?: { kept: number; use: number }
  capital?: import('./capital').Capital
  insurance?: import('./insurance').Insurance
  plots?: Record<string, import('./plots').Workshop>
  local?: import('./localTech').LocalKnowledge
  serviceMarket?: import('./services').ServiceMarket
  demography?: import('./demography').Demography
  institutions?: import('./institutions').Institutions
  ring?: import('./frontier').Ring
  deposit?: import('./frontier').Deposit
  grid?: import('./grid').Grid
  works?: import('./projects').Works
  climate?: import('./projects').Climate
  occupations?: import('./occupations').OccupationBook
  businessOffice?: import('./businessOffice').BusinessOffice
  infrastructure?: import('./infrastructure').Infrastructure
  academy?: import('./labs').Academy
  equipment?: Record<string, import('./methods').Equipment>
  methodHistory?: Record<string, number[]>
  cycles?: import('./localSupply').Cycles
  depot?: import('./depot').FuelDepot
  dispatchHold?: { day: number; reason: string }
  // Cargoes left without a ship on that day
  hails?: { day: number; count: number }
  externalInvestment?: number
  externalCapital?: number
  households?: import('./households').Households
  incomeRate?: number
  publicPay?: number
  pension?: number
  // Cash position of the site's importers, negative while goods are unsold.
  merchants?: number
  // Cumulative refund guarantees lost when this port clears ruined plants.
  merchantRefundLoss?: number
  office?: import('./merchantOffice').MerchantOffice
  merchantCredit?: { owner: string; repaid: number }
  oreLots?: Record<number, import('./warehouse').OreLot>
  mineAgreements?: Record<number, import('./warehouse').MineAgreement>
  transfer?: number
  subsidy?: number
  dividends?: number
  serviceDemand?: number
  serviceSales?: number
  enterpriseStock?: EnterpriseStock
  supplyOrders?: number[]
  labor?: {
    settledDay?: number
    emergencyReasons?: number
    switches?: number
    searching?: number
    growers?: number
    contractedWorkers?: number
    // Display only. Null if the averaging window includes a legacy closing.
    periodFarmWorkers?: number | null
    paidWorkers?: number
    force: number
    employed: number
    payroll: number
    incomeTax: number
    reference: number
    automation: number
    unemployed: number
    unemployment: number
    vacancyRate?: number
  }
  businesses?: Record<string, Business>
  yardActivity?: import('./yardBusiness').YardActivity
  // Tonnes in the dock's own warehouse, in the order of shipParts.
  dockParts?: number[]
  recycling?: { count: number; metal: number; last: number; reason: string }
  factories?: string[]
  // Separate investors build separate plants side by side.
  factoryProjects?: FactoryProject[]
  recovery?: boolean
  shipOrders?: import('./shipyard').ShipOrder[]
  buildUntil?: number
  handling?: { day: number; count: number }
  escapeSeats?: number
  localLimits?: { water: number; food: number; energy: number }
  earthShare?: number
  cityFocus?: string
  parked?: ParkedHull[]
  plant?: Plant
  meter?: Meter
  accounts?: Accounts
  welfare?: number
  basicCoverage?: number
  // Only the independent base-year rehearsal uses historical contracts.
  openingContracts?: true
  industry?: number
  standbyIndustry?: number
  industrialInputs?: Goods
  utilization?: number
  industryProjects?: number
  vintage?: import('./vintage').Vintage
  maintenance?: Goods
  maintenancePaid?: number
  // Material needed and used last month to mend what stands at the site.
  repairs?: { due: number; used: number }
  lastInvestment?: {
    day: number
    name: string
    cost: Goods
    units?: number
    industryAdded?: number
    capacityAdded: number
  }
  housing?: import('./housing').Housing
  housingProjects?: number
  // Homes are built alongside the public works at a colony.
  homesite?: Base['construction']
  // More slips for the dock, built beside the other works
  slipway?: Base['construction']
  // Emigrants from other worlds who found no bed. Fades within a year.
  waiting?: number
  liners?: import('./emigration').Line
  buildMethod?: number
  // Building material brought by the settlers. Theirs to use, never for sale.
  kit?: number
  recoveryDividends?: RecoveryShare[]
  fundDividends?: Record<string, number>
  suspended?: Base['construction']
  construction?: {
    name: string
    cost: Goods
    units?: number
    industryAdded?: number
    capacityAdded: number
    slips?: number
    target: number
    spentMonths: number
    months: number
  }
  status?: ColonyStatus
  stability?: number
  settledAt?: number
  criticalMonths?: number
  abandonedAt?: number
  evacuationBoardings?: number
  salvageable?: number[]
  estate?: import('./salvage').Estate
  lastAbandonment?: {
    day: number
    reason: string
    before: number
    evacuated: number
    confirmedDead: number
    missing: number
    earlierBoardings: number
  }
  secureMonths?: number
  visitors?: number
  tradeAfter?: number
  unmanned?: boolean
  weather: Weather
  damage: number
  climateSeed: number
  normalFood: number
  normalEnergy: number
  energyDelta: number
  foodDelta: number
  normalProduction: number
  cooling: number
  id: Id
  name: string
  bodyId: Id
  ownerId: Id
  kind: 'city' | 'station' | 'colony'
  founded: number
  population: number
  stock: Goods
  facilities: { type: string; level: number }[]
  // Homes belong to the residents, not to a firm. None at robotic sites.
  habitat?: { type: string; level: number }
  unrest: number
  independence?: { owner: string; day: number; months: number }
  movementStage?: string
  lastMovement?: number
  identity: number
  production: number
  blockade?: Id
  capacity: number
  distance: number
  balance: Goods
  reserves: Goods
  growth: number
  shortages: number
}
export type Ship = {
  passengerCultures?: import('./cultures').CulturePopulation
  connects?: string
  connection?: import('./transshipment').Connection
  foundingTech?: Record<Tech, number>
  kit?: number
  // Rods for the reactor of a robotic mine
  core?: number
  nutrientCargo?: number
  repairCargo?: number
  cover?: { base: string; limit: number; premium: number }
  ring?: import('./frontier').Ring
  pensionYears?: { years: number[]; origins: Record<string, number> }
  credentials?: {
    skilled: number
    engineers: number
    scientists: number
    source: string
  }
  engine?: number
  waitingFuel?: number
  agreement?: { key: string; start: number; quantity: number }
  diverted?: boolean
  repatriated?: Contract
  salvage?: import('./salvage').Salvage
  delivery?: import('./shipyard').HullDelivery
  readyDay?: number
  aidRecipient?: string
  reliefBasis?: { value: number; freight: number }[]
  freighter?: Freighter
  freightCr?: number
  contract?: Contract
  // Small consignments sharing the hold with the main cargo
  parcels?: import('./commerce').Parcel[]
  cost?: Goods
  returnCost?: Goods
  quote?: TradeQuote
  purpose?: string
  failureDay?: number
  risk?: number
  checkedLeg?: string
  evacuation?: boolean
  // Emigrants' household savings by group, fare per head and the berths
  // that go back to the home port
  fundUnits?: (Record<string, number> | null)[]
  savings?: number[]
  fare?: number
  // Who paid that fare. Absent on ships of older saves.
  fareShares?: import('./fareShares').Shares
  berths?: number
  travel?: 'migration' | 'tour' | 'return'
  stayUntil?: number
  returnRoute?: Route
  originId?: Id
  // Residence before a surface connection to a different boarding port.
  passengerHomeId?: Id
  returning?: boolean
  trade?: boolean
  unmanned?: boolean
  id: Id
  name: string
  ownerId: Id
  kind: 'cargo' | 'colony' | 'warship'
  bodyId: Id
  cargo: Goods
  targetId?: Id
  route?: Route
  dvLeft: number
  strength: number
  passengers: number
  colonyChance?: number
}
export type Person = {
  id: Id
  name: string
  role: string
  factionId: Id
  born: number
  died?: number
  lifespan: number
}
export type War = {
  prewarDamage?: number
  attacker: Id
  defender: Id
  targetId: Id
  started: number
  supply: number
  shipId: Id
  siege: number
  cause: string
}
export type EventKind =
  | 'migration'
  | 'travel'
  | 'start'
  | 'development'
  | 'launch'
  | 'colony'
  | 'tech'
  | 'war'
  | 'blockade'
  | 'capture'
  | 'peace'
  | 'independence'
  | 'person'
  | 'intervention'
  | 'diplomacy'
  | 'crisis'
export type HistoryEvent = {
  peaceTotals?: { spent: number; paid: number }
  day: number
  kind: EventKind
  actors: Id[]
  byPlayer: boolean
  text: string
  bodyId?: Id
}
export type Command = {
  kind:
    | 'discovery'
    | 'accident'
    | 'plague'
    | 'migration'
    | 'insight'
    | 'startCommonEducation'
    | 'stopCommonEducation'
    | 'suspendResearch'
    | 'restoreResearch'
    | 'coup'
    | 'vassalize'
    | 'liberate'
    | 'merge'
    | 'friendship'
    | 'hostility'
    | 'flare'
    | 'asteroid'
    | 'birth'
    | 'death'
  target?: Id
  other?: Id
  tech?: Tech
  resource?: Resource
  role?: string
  day?: number
}
export type TradeTotal = { count: number; amount: number; last: number }
export type World = {
  commonEducation?: Record<string, import('./parentCulture').CommonEducation>
  utilityControl?: boolean
  aidStudy?: import('./aidStudy').AidStudy
  autonomyStudy?: import('./autonomyStudy').AutonomyStudy
  returnStudy?: import('./returnStudy').ReturnStudy
  orbitalDepots?: Record<string, import('./orbitalDepot').OrbitalDepot>
  external?: import('./externalCredit').ExternalCredit
  resale?: import('./resale').ResaleBook
  ground?: import('./ground').GroundState
  regionalPolicy?: import('./regionalPolicy').RegionalPolicy
  researchSteps?: number
  priority?: Record<string, import('./companyContracts').Priority>
  orbitCompanies?: boolean
  companyPriority?: boolean
  companies?: Record<string, import('./companies').Company>
  nextCompany?: number
  companyDay?: number
  scenario?: 'countries'
  randomNations?: boolean
  hearings?: Record<string, { baseId: Id; name: string }[]>
  cpiBase?: number
  lastMile?: import('./transshipment').RoadDelivery[]
  transshipments?: {
    started: number
    ships: number
    roadFirst: number
    delivered: number
    lost: number
    profit: number
    days: number
  }
  agreements?: Record<string, import('./agreements').Agreement>
  slots?: import('./freightSlots').SlotBook
  lines?: Record<string, import('./lines').SupplyLine>
  // Day since which small cargo has been waiting, by route
  quays?: Record<string, number>
  tradeRecord?: {
    since: number
    imports: Record<string, TradeTotal>
    exports: Record<string, TradeTotal>
  }
  movementHistory?: import('./movementHistory').MovementHistory
  freightHistory?: import('./freightHistory').FreightLeg[]
  usdPerCr?: number
  bodyAccounts?: Record<string, Accounts>
  deals?: Deal[]
  unposted?: Deal[]
  sectorRates?: number[]
  // Set once older colonies have received building material for a kiln.
  kits?: boolean
  // Every product has a plant of its own.
  plants?: boolean
  // Merchants are paid for exports that no local maker booked.
  exportsPaid?: boolean
  // Makers keep goods at sea in their books. Older saves are converted once.
  cargoBooks?: boolean
  // Food keeps for a year and the surplus of older saves is sorted out.
  pantries?: boolean
  // Output of each mined product since mining began, by body, in game units.
  extraction?: Record<string, number[]>
  // Initial body-wide estimate and cumulative output for each worked district.
  oreDistricts?: Record<string, { initial: number[]; local: Record<number, number[]> }>
  basePrices?: number[]
  serviceBasePrices?: number[]
  // Price basis and running totals of the chain-linked real GDP
  chain?: import('./chain').Chain
  accountsDay?: number
  seed: number
  rngState: number
  day: number
  factions: Record<Id, Faction>
  bases: Record<Id, Base>
  ships: Record<Id, Ship>
  people: Record<Id, Person>
  unionLedger?: import('./unionLedger').UnionLedger
  treaties?: Record<string, import('./treaties').Treaty>
  treatyDay?: number
  relations: Record<string, number>
  chronicle: HistoryEvent[]
  wars: War[]
  postwar?: import('./postwar').PeaceTerms[]
  transactions?: {
    day: number
    owner: string
    from: string
    to: string
    resource: Resource
    quantity: number
    net: number
    forecast: number
  }[]
  markets?: Record<string, Market>
  flows: Record<string, Goods>
  commands: Command[]
  serial: number
  activePeople: Id[]
}
