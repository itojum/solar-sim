import { namedLedger } from './namedLedger'
import { invalidateWorkplaces } from './workplaces'
import { restoreLoan } from './loanRecord'
import { layOutShip } from './shipIds'
import { cooperative, newLot } from './plotRecords'
import { closeOccupations } from './occupations'
import type { Equipment } from './methods'
import { invalidateBases } from './baseIndex'
import type { Plant } from './accounts'
import type { Demography } from './demography'
import type { Institutions } from './institutions'
import type { Knowledge } from './technology'
import type { Base, Business, Faction, World } from './types'

// Keep the records read by daily operations and monthly closings in a common
// layout so V8 can use direct field access. Clear optional fields by assigning
// undefined. Only delete entries in variable-length dictionaries within them.
// JSON omits undefined, so rebuild the layout on load. Field order in older
// saves may differ. Full makes missing fields a compile-time error.
type Full<T> = { [K in keyof Required<T>]: T[K] }

export function layOutFaction(x: Faction): Faction {
  const full: Full<Faction> = {
    cycle: x.cycle,
    region: x.region,
    bank: x.bank,
    insurance: x.insurance,
    prospects: x.prospects,
    researchFreezeUntil: x.researchFreezeUntil,
    landingReview: x.landingReview,
    settlementBill: x.settlementBill,
    yardReceipts: x.yardReceipts,
    expansionReview: x.expansionReview,
    monitor: x.monitor,
    subsidyBudget: x.subsidyBudget,
    lastFreightDay: x.lastFreightDay,
    recovering: x.recovering,
    overlordId: x.overlordId,
    subjectSince: x.subjectSince,
    mergedInto: x.mergedInto,
    extinct: x.extinct,
    mergedAt: x.mergedAt,
    bilateral: x.bilateral,
    safeguards: x.safeguards,
    customsPartner: x.customsPartner,
    tradeWindow: x.tradeWindow,
    duties: x.duties,
    policy: x.policy,
    tradeCabinet: x.tradeCabinet,
    priceTerms: x.priceTerms,
    budget: x.budget,
    course: x.course,
    government: x.government,
    accounts: x.accounts,
    id: x.id,
    name: x.name,
    color: x.color,
    parentId: x.parentId,
    founded: x.founded,
    values: x.values,
    tech: x.tech,
    knowledge: x.knowledge,
    tradeProfit: x.tradeProfit,
    project: x.project,
    research: x.research,
    truce: x.truce,
    capitalId: x.capitalId,
    bonuses: x.bonuses,
  }
  return full
}

export function layOutKnowledge(x: Knowledge): Knowledge {
  const full: Full<Knowledge> = {
    support: x.support,
    shortfall: x.shortfall,
    upkeep: x.upkeep,
    lost: x.lost,
    peakFunding: x.peakFunding,
    count: x.count,
    levels: x.levels,
    partial: x.partial,
    aid: x.aid,
    reason: x.reason,
    rate: x.rate,
    capacity: x.capacity,
    immigrants: x.immigrants,
    proof: x.proof,
  }
  return full
}

export function layOutDemography(x: Demography): Demography {
  const full: Full<Demography> = {
    groundMove: x.groundMove,
    ages: x.ages,
    hazards: x.hazards,
    lifeExpectancy: x.lifeExpectancy,
    healthyLife: x.healthyLife,
    laborPressure: x.laborPressure,
    seniorParticipation: x.seniorParticipation,
    standardMortality: x.standardMortality,
    young: x.young,
    adult: x.adult,
    mature: x.mature,
    elder: x.elder,
    dailyBirth: NaN,
    dailyDeath: NaN,
    dailyWar: NaN,
    incoming: NaN,
    outgoing: NaN,
    births: NaN,
    deaths: NaN,
    war: NaN,
    crisis: NaN,
    recent: x.recent,
    trend: x.trend,
    stress: x.stress,
    transition: x.transition,
    prosperity: x.prosperity,
    strain: x.strain,
    usualMeans: x.usualMeans,
    // First landing adds these in this order after JSON omits undefined keys.
    workYears: x.workYears,
    pensionOrigins: x.pensionOrigins,
    pensionClaim: x.pensionClaim,
    pensionSupport: x.pensionSupport,
  }
  // Daily population flows start at zero but accumulate fractional people.
  full.births = x.births
  full.deaths = x.deaths
  full.war = x.war
  full.crisis = x.crisis
  full.dailyBirth = x.dailyBirth
  full.dailyDeath = x.dailyDeath
  full.dailyWar = x.dailyWar
  full.incoming = x.incoming
  full.outgoing = x.outgoing
  return full
}

export function layOutInstitutions(x: Institutions): Institutions {
  const full: Full<Institutions> = {
    risk: NaN,
    pool: x.pool,
    premiums: x.premiums,
    claims: NaN,
    losses: x.losses,
    loan: x.loan,
    defaults: NaN,
    repaid: x.repaid,
    cohort: x.cohort,
    graduates: x.graduates,
    tuition: x.tuition,
    ai: x.ai,
    safety: x.safety,
    autonomy: x.autonomy,
    computing: x.computing,
    ready: x.ready,
  }
  full.risk = x.risk
  full.claims = x.claims
  full.defaults = x.defaults
  return full
}

export function layOutBase(x: Base): Base {
  // These quantities often start as whole numbers on Earth. Reserve
  // double fields before copying the actual values so the first fractional
  // update or off-world site does not invalidate optimized Base readers.
  // All placeholders are overwritten before the record escapes.
  // Creating all 133 fields in one literal causes V8 (Node 24) to
  // allocate separate shapes for the first sites. Insert the colony
  // lifecycle as a group, preserving the save's property order.
  const lifecycle = {
    status: x.status,
    stability: x.stability,
    settledAt: x.settledAt,
    criticalMonths: x.criticalMonths,
    abandonedAt: x.abandonedAt,
    evacuationBoardings: x.evacuationBoardings,
    salvageable: x.salvageable,
    estate: x.estate,
    lastAbandonment: x.lastAbandonment,
    secureMonths: x.secureMonths,
    visitors: x.visitors,
    tradeAfter: x.tradeAfter,
  }
  const full: Full<Base> = {
    orbitalLink: x.orbitalLink,
    operationBatch: x.operationBatch,
    larder: x.larder,
    capital: x.capital,
    insurance: x.insurance,
    local: x.local,
    serviceMarket: x.serviceMarket,
    demography: x.demography,
    institutions: x.institutions,
    ring: x.ring,
    deposit: x.deposit,
    grid: x.grid,
    works: x.works,
    climate: x.climate,
    occupations: x.occupations,
    businessOffice: x.businessOffice,
    infrastructure: x.infrastructure,
    academy: x.academy,
    equipment: x.equipment,
    methodHistory: x.methodHistory,
    cycles: x.cycles,
    depot: x.depot,
    dispatchHold: x.dispatchHold,
    hails: x.hails,
    externalInvestment: x.externalInvestment,
    externalCapital: x.externalCapital,
    households: x.households,
    incomeRate: x.incomeRate,
    publicPay: x.publicPay,
    pension: x.pension,
    merchants: x.merchants,
    merchantRefundLoss: x.merchantRefundLoss,
    office: x.office,
    merchantCredit: x.merchantCredit,
    oreLots: x.oreLots,
    mineAgreements: x.mineAgreements,
    transfer: x.transfer,
    subsidy: x.subsidy,
    dividends: x.dividends,
    serviceDemand: x.serviceDemand,
    serviceSales: x.serviceSales,
    enterpriseStock: x.enterpriseStock,
    supplyOrders: x.supplyOrders,
    labor: x.labor,
    businesses: x.businesses,
    plots: x.plots,
    yardActivity: x.yardActivity,
    dockParts: x.dockParts,
    recycling: x.recycling,
    factories: x.factories,
    factoryProjects: x.factoryProjects,
    recovery: x.recovery,
    shipOrders: x.shipOrders,
    buildUntil: x.buildUntil,
    handling: x.handling,
    escapeSeats: x.escapeSeats,
    localLimits: x.localLimits,
    earthShare: x.earthShare,
    cityFocus: x.cityFocus,
    parked: x.parked,
    plant: x.plant,
    meter: x.meter,
    accounts: x.accounts,
    welfare: x.welfare,
    basicCoverage: x.basicCoverage,
    openingContracts: x.openingContracts,
    industry: x.industry,
    standbyIndustry: x.standbyIndustry,
    industrialInputs: x.industrialInputs,
    utilization: x.utilization,
    industryProjects: x.industryProjects,
    vintage: x.vintage,
    maintenance: x.maintenance,
    maintenancePaid: x.maintenancePaid,
    repairs: x.repairs,
    lastInvestment: x.lastInvestment,
    housing: x.housing,
    housingProjects: x.housingProjects,
    homesite: x.homesite,
    slipway: x.slipway,
    waiting: x.waiting,
    liners: x.liners,
    buildMethod: x.buildMethod,
    kit: x.kit,
    recoveryDividends: x.recoveryDividends,
    fundDividends: x.fundDividends,
    suspended: x.suspended,
    construction: x.construction,
    ...lifecycle,
    unmanned: x.unmanned,
    weather: x.weather,
    damage: NaN,
    climateSeed: x.climateSeed,
    normalFood: NaN,
    normalEnergy: NaN,
    energyDelta: NaN,
    foodDelta: NaN,
    normalProduction: NaN,
    cooling: NaN,
    id: x.id,
    name: x.name,
    bodyId: x.bodyId,
    ownerId: x.ownerId,
    kind: x.kind,
    founded: x.founded,
    population: NaN,
    stock: x.stock,
    facilities: x.facilities,
    habitat: x.habitat,
    unrest: NaN,
    independence: x.independence,
    movementStage: x.movementStage,
    lastMovement: x.lastMovement,
    identity: NaN,
    production: NaN,
    blockade: x.blockade,
    capacity: NaN,
    distance: NaN,
    balance: x.balance,
    reserves: x.reserves,
    growth: NaN,
    shortages: NaN,
  }
  full.damage = x.damage
  full.normalFood = x.normalFood
  full.normalEnergy = x.normalEnergy
  full.energyDelta = x.energyDelta
  full.foodDelta = x.foodDelta
  full.normalProduction = x.normalProduction
  full.cooling = x.cooling
  full.population = x.population
  full.unrest = x.unrest
  full.identity = x.identity
  full.production = x.production
  full.capacity = x.capacity
  full.distance = x.distance
  full.growth = x.growth
  full.shortages = x.shortages
  return full
}

export function layOutPlant(x: Plant): Plant {
  const full: Full<Plant> = {
    rations: x.rations,
    buildGrant: x.buildGrant,
    ownSales: x.ownSales,
    inputLots: x.inputLots,
    publicOrders: x.publicOrders,
    privateOrders: x.privateOrders,
    warrant: x.warrant,
    nutrientBill: x.nutrientBill,
    openingStock: x.openingStock,
    origins: x.origins,
    quality: x.quality,
    outputGrade: x.outputGrade,
    inputGrade: x.inputGrade,
    consumerBase: x.consumerBase,
    homeFood: x.homeFood,
    unpaid: x.unpaid,
    salePrice: x.salePrice,
    essentialPaid: x.essentialPaid,
    spoiled: x.spoiled,
    available: x.available,
    forecast: x.forecast,
    plan: x.plan,
    useTrend: x.useTrend,
    pilotOrder: x.pilotOrder,
    glassBoards: x.glassBoards,
    resinDays: x.resinDays,
    dockWait: x.dockWait,
    robotBid: x.robotBid,
    digging: x.digging,
    inquiries: x.inquiries,
    prospects: x.prospects,
    netback: x.netback,
    afloat: x.afloat,
    periodServices: x.periodServices,
    periodGross: x.periodGross,
    periodInputs: x.periodInputs,
    household: x.household,
    unitCost: x.unitCost,
    embeddedFreight: x.embeddedFreight,
    lastBasicCost: x.lastBasicCost,
    deliveries: x.deliveries,
    productionCost: x.productionCost,
    productionFreight: x.productionFreight,
    halted: x.halted,
    freight: x.freight,
    stockFreight: x.stockFreight,
    stock: x.stock,
    price: x.price,
    target: x.target,
    made: x.made,
    used: x.used,
    inputs: x.inputs,
    welfare: NaN,
  }
  full.welfare = x.welfare
  return full
}

// Regional consolidation opens a fresh account with no prior balances.
// Skip the per-field reads for this common case, keeping the same layout.
export function layOutBusiness(x?: Business): Business {
  // A new pooled account starts empty. Monthly pooling can retain the
  // outer row once all settlements using its previous balances are over.
  const full: Full<Business> = {
    utility: undefined,
    serviceOffer: undefined,
    clientCost: undefined,
    serviceCoverage: undefined,
    state: '休止',
    rate: NaN,
    profit: NaN,
    reserves: NaN,
    losses: 0,
    reason: '',
    revenue: undefined,
    cost: undefined,
    payroll: undefined,
    capacity: undefined,
    wage: undefined,
    workers: undefined,
    jobs: undefined,
    openings: undefined,
    specialists: undefined,
    trainedLimit: undefined,
    manualShift: undefined,
    hours: undefined,
    method: undefined,
    hired: undefined,
    departures: undefined,
    dismissed: undefined,
    mobilityFraction: undefined,
    exitRemainder: undefined,
    quitRemainder: undefined,
    quits: undefined,
    strike: undefined,
    disbursed: undefined,
    arrears: undefined,
    delinquent: undefined,
    badDebt: undefined,
    writtenOffWages: undefined,
    earningsTrend: undefined,
    openingSales: undefined,
    turnoverTrend: undefined,
    recentOutput: undefined,
    liquidationDeferred: undefined,
    valueAdded: undefined,
    inventory: undefined,
    soldCost: undefined,
    stockChange: undefined,
    subsidy: undefined,
    grant: undefined,
    tax: undefined,
    expansion: undefined,
    reinvested: undefined,
    capital: undefined,
    capitalBase: undefined,
    originalBase: undefined,
    investor: undefined,
    turnaround: undefined,
    recoveryShares: undefined,
    outside: undefined,
    raised: undefined,
    customerFunds: undefined,
    merchantDue: undefined,
    advanced: undefined,
    float: undefined,
    wageClaim: undefined,
    robots: undefined,
    pit: undefined,
    newHire: undefined,
    closedDay: undefined,
    converted: undefined,
  }
  full.rate = full.profit = full.reserves = 0
  return x ? Object.assign(full, x) : full
}

export function layOutEquipment(x: Equipment): Equipment {
  const full: Full<Equipment> = {
    procedures: x.procedures,
    levels: x.levels,
    reason: x.reason,
    samples: x.samples,
    head: x.head,
    trial: x.trial,
    offer: x.offer,
    commissioned: x.commissioned,
    tools: x.tools,
    cluster: x.cluster,
  }
  return full
}

// Rebuild the optional fields that JSON omitted, before the next shipment
// or renewal can append them in a different order.
type SavedAgreement = NonNullable<World['agreements']>[string]
function restoreAgreement(x: SavedAgreement): Full<SavedAgreement> {
  return {
    from: x.from,
    to: x.to,
    item: x.item,
    seller: x.seller,
    buyer: x.buyer,
    start: x.start,
    expires: x.expires,
    next: x.next,
    interval: x.interval,
    quantity: x.quantity,
    unitPrice: x.unitPrice,
    ordered: x.ordered,
    delivered: x.delivered,
    inTransit: x.inTransit,
    renewals: x.renewals,
    misses: x.misses,
    state: x.state,
    reason: x.reason,
    payment: x.payment,
    segregated: x.segregated,
    deposit: x.deposit,
    ended: x.ended,
    fulfilledAtRenewal: x.fulfilledAtRenewal,
    suppliers: x.suppliers,
    reprice: x.reprice,
  }
}

type SavedStock = NonNullable<Base['enterpriseStock']>
function restoreStock(x: SavedStock): Full<SavedStock> {
  return {
    quantity: x.quantity,
    value: x.value,
    shipped: x.shipped,
    loaded: x.loaded,
    aboard: x.aboard,
    transit: x.transit,
    transitValue: x.transitValue,
    landed: x.landed,
    paid: x.paid,
    direct: x.direct,
    purchases: x.purchases,
  }
}

type SavedService = NonNullable<Base['serviceMarket']>[keyof NonNullable<Base['serviceMarket']>]
function restoreService(x: SavedService): Full<SavedService> {
  return {
    need: x.need,
    orders: x.orders,
    served: x.served,
    capacity: x.capacity,
    waiting: x.waiting,
    price: x.price,
    remoteIn: x.remoteIn,
    remoteOut: x.remoteOut,
    remoteIncome: x.remoteIncome,
    quality: x.quality,
    basic: x.basic,
    exports: x.exports,
    imports: x.imports,
    remoteExpense: x.remoteExpense,
    importedTraining: x.importedTraining,
    clients: x.clients,
  }
}

// Fields of an older version that the types no longer know are kept.
function relay<T extends object>(
  book: Record<string, T> | undefined,
  lay: (x: T) => T,
) {
  for (const name in book)
    book[name] = Object.assign(lay(book[name]), book[name])
}
export const worldLedgers = {
  utilityControl: undefined,
  aidStudy: undefined,
  autonomyStudy: undefined,
  returnStudy: undefined,
  markets: undefined,
  tradeRecord: undefined,
  cpiBase: undefined,
  usdPerCr: undefined,
  basePrices: undefined,
  serviceBasePrices: undefined,
  accountsDay: undefined,
  bodyAccounts: undefined,
  freightHistory: undefined,
  oreDistricts: undefined,
  ground: undefined,
  chain: undefined,
  unposted: undefined,
  companyDay: undefined,
  regionalPolicy: undefined,
  treatyDay: undefined,
  treaties: undefined,
  deals: undefined,
  agreements: undefined,
  external: undefined,
  resale: undefined,
  slots: undefined,
  lines: undefined,
  hearings: undefined,
  transshipments: undefined,
  companies: undefined,
  nextCompany: undefined,
  quays: undefined,
  transactions: undefined,
  lastMile: undefined,
  priority: undefined,
  orbitCompanies: undefined,
  companyPriority: undefined,
  sectorRates: undefined,
  postwar: undefined,
} satisfies Partial<World>

export const academyFields = {
  active: undefined,
  professionalStudy: undefined,
  apprenticeship: undefined,
  scienceSeats: undefined,
  engineeringSeats: undefined,
  retraining: undefined,
  archive: undefined,
} satisfies Partial<import('./labs').Academy>

export const groupFields = {
  companyTransfer: undefined,
  durables: undefined,
  bonds: undefined,
  capitalIncome: undefined,
  reserveTarget: undefined,
  durableOrder: undefined,
  durableBought: undefined,
  serviceOrder: undefined,
  leisure: undefined,
  incomeRecord: undefined,
  fundUnits: undefined,
} satisfies Partial<import('./households').Household>

export const householdFields = {
  spillover: undefined,
  retiredGoods: undefined,
  secondary: undefined,
  recoveredMetal: undefined,
  aid: undefined,
  aspirations: undefined,
  leisure: undefined,
  clothingOrder: undefined,
  preparedOrder: undefined,
  durableOrder: undefined,
  durableBought: undefined,
  serviceCoverage: undefined,
  amenities: undefined,
  means: undefined,
  support: undefined,
  mortgage: undefined,
} satisfies Partial<import('./households').Households>

// Rebuild the fixed part just like a new settlement. Removing optional
// fields from decoded JSON first puts these hot records in dictionary
// mode. Assign the original row last so older extension fields survive.
function restoreAcademy(x: NonNullable<Base['academy']>) {
  return Object.assign({
    force: x.force,
    skilled: x.skilled,
    engineers: x.engineers,
    scientists: x.scientists,
    seats: x.seats,
    faculty: x.faculty,
    researchers: x.researchers,
    power: x.power,
    education: x.education,
    allowance: x.allowance,
    spent: x.spent,
    uptime: x.uptime,
    training: x.training,
    ...academyFields,
  }, x)
}

function restoreHouseholds(x: NonNullable<Base['households']>) {
  const h: NonNullable<Base['households']> = Object.assign({
    groups: x.groups,
    poverty: x.poverty,
    inequality: x.inequality,
    duration: x.duration,
    hardship: x.hardship,
    basics: x.basics,
    essentials: x.essentials,
    extra: x.extra,
    basicScale: x.basicScale,
    realized: x.realized,
    income: x.income,
    ...householdFields,
  }, x)
  h.groups = x.groups.map(g => Object.assign({
    population: g.population,
    savings: g.savings,
    wages: g.wages,
    support: g.support,
    dividends: g.dividends,
    benefits: g.benefits,
    spent: g.spent,
    standard: g.standard,
    essential: g.essential,
    optional: g.optional,
    ...groupFields,
  }, g))
  return h
}

function restoreOptional<T extends object>(record: T, fields: Partial<T>) {
  const saved = { ...record }
  const keys = Object.keys(fields) as (keyof T)[]
  for (let i = keys.length - 1; i >= 0; i--) delete record[keys[i]]
  for (const key of keys) record[key] = saved[key]
}

export function layOutWorld(w: World) {
  // Keep the world identity and the enumeration order inside each ledger.
  // Reinsert the optional fields in the same slots as a new world.
  // Only worlds that built a depot have this key, even before serialization.
  restoreOptional(
    w,
    Object.hasOwn(w, 'orbitalDepots')
      ? { ...worldLedgers, orbitalDepots: undefined }
      : worldLedgers,
  )
  if (w.agreements) {
    // A new ledger also invalidates any cached list of live agreements.
    w.agreements = { ...w.agreements }
    relay<SavedAgreement>(w.agreements, restoreAgreement)
  }
  relay(w.ships, layOutShip)
  relay(w.factions, layOutFaction)
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.bank?.book) f.bank.book = f.bank.book.map(restoreLoan)
    if (f.knowledge)
      f.knowledge = Object.assign(layOutKnowledge(f.knowledge), f.knowledge)
  }
  // The base table survives, but its indexed objects are about to change.
  invalidateBases(w)
  relay(w.bases, layOutBase)
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.methodHistory) b.methodHistory = namedLedger(b.methodHistory)
    if (b.equipment) b.equipment = namedLedger(b.equipment)
    if (b.plots) {
      b.plots = namedLedger(b.plots)
      for (const name in b.plots) {
        const p = b.plots[name]
        const plot = Object.assign(cooperative(p.item), p)
        plot.lots = p.lots.map((l) => Object.assign(newLot(l.owner, l.units), l))
        b.plots[name] = plot
      }
    }
    if (b.academy) b.academy = restoreAcademy(b.academy)
    if (b.households) b.households = restoreHouseholds(b.households)
    if (b.demography)
      b.demography = Object.assign(layOutDemography(b.demography), b.demography)
    if (b.institutions)
      b.institutions = Object.assign(
        layOutInstitutions(b.institutions),
        b.institutions,
      )
    if (b.plant) b.plant = Object.assign(layOutPlant(b.plant), b.plant)
    if (b.enterpriseStock)
      b.enterpriseStock = Object.assign(restoreStock(b.enterpriseStock), b.enterpriseStock)
    relay<SavedService>(b.serviceMarket, restoreService)
    if (b.businesses) {
      invalidateWorkplaces(b.businesses)
      b.businesses = namedLedger(b.businesses)
    }
    for (const name in b.businesses)
      b.businesses[name] = layOutBusiness(b.businesses[name])
    relay(b.equipment, layOutEquipment)
    if (!b.occupations && b.labor) closeOccupations(b)
  }
}
