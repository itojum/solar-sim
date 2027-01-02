import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { closeAccounts } from './accounts'
import { countryEquipment } from '../data/countryEquipment'
import { earthCountries } from '../data/earthCountries'
import {
  openingEarnings,
  operatorPremium,
  toolsAt,
  systemScope,
} from './workstations'
import { laborEfficiency } from './staffingFactor'
import { prepareServices } from './services'
import { reviewMethods } from './methods'

const countryOf = (f: { countryId?: string }) =>
  earthCountries.find((c) => c.id === f.countryId)!
const total = (key: 'gdpMillion' | 'population') =>
  earthCountries.reduce((sum, c) => sum + c[key], 0)

it('equips all 58 cities with their national tools at opening', () => {
  const w = createWorld(2026)
  const cities = Object.values(w.bases).filter((b) => b.kind === 'city')
  expect(cities).toHaveLength(58)
  for (const b of cities) {
    const country = countryOf(w.factions[b.ownerId])
    const [machines, systems, farm] = countryEquipment[country.id].tools
    expect(b.equipment!.製鋼所.tools, b.name).toBe(machines)
    const city = country.cities.find((x) => x.id === b.cityId)
    expect(b.equipment!.情報通信.tools, b.name).toBe(
      city?.officeTools ?? systems,
    )
    expect(b.equipment!.農場.tools, b.name).toBe(farm)
  }
})

it('estimates previous pay from installed equipment without a country lookup', () => {
  const b = createWorld(2026).bases.b0
  b.stock.energy = 1
  b.maintenancePaid = 1
  b.damage = 0
  expect(openingEarnings(b)).toBeCloseTo((8 * 4 * 4) ** 0.2)
  b.ownerId = 'f4'
  expect(openingEarnings(b)).toBeCloseTo((8 * 4 * 4) ** 0.2)
  b.stock.energy = 0
  expect(openingEarnings(b)).toBe(1)
  delete b.equipment
  expect(openingEarnings(b)).toBe(1)
})

it.each([2026, 0])(
  'improves on population shares without pinning GDP to forecasts (%i)',
  (seed) => {
    const w = createWorld(seed)
    for (const day of [0, 30]) {
      if (day) for (let i = 0; i < day; i++) step(w)
      let error = 0,
        populationError = 0
      for (const f of Object.values(w.factions)) {
        const country = countryOf(f)
        const target = country.gdpMillion / total('gdpMillion')
        const a = f.accounts!
        expect(a.gdp).toBeCloseTo(a.gross - a.intermediate, 3)
        error += Math.abs(a.gdp / w.bodyAccounts!.earth.gdp - target)
        populationError += Math.abs(
          country.population / total('population') - target,
        )
      }
      expect(error).toBeLessThan(populationError)
      // Sum of absolute differences in world output shares.
      if (!day) expect(error).toBeLessThan(0.12)
    }
  },
)

it('requires staff and electricity and cannot revalue completed production', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  const name = '製鋼所'
  const gear = b.equipment![name],
    shop = b.businesses![name]
  Object.assign(shop, { workers: 100, openings: 100, trainedLimit: 100 })
  b.stock.energy = 1
  b.maintenancePaid = 1
  const full = laborEfficiency(b, name)
  expect(toolsAt(b, name)).toBeGreaterThan(1)
  b.stock.energy = 0
  expect(toolsAt(b, name)).toBe(1)
  b.stock.energy = 1
  delete gear.tools
  expect(laborEfficiency(b, name)).toBeLessThan(full)
  shop.workers = 0
  expect(laborEfficiency(b, name)).toBe(0)
  // Same prices, quantities and completed service orders, different machinery.
  b.plant!.made[15] = 100
  const other = structuredClone(w)
  other.bases.b0.equipment![name].tools = 5
  closeAccounts(w)
  closeAccounts(other)
  expect(b.accounts!.gdp).toBe(other.bases.b0.accounts!.gdp)
})

it('requires paying customers for premium services and keeps local tools on ownership changes', () => {
  const w = createWorld(0)
  const b = w.bases.b0
  const before = toolsAt(b, '情報通信')
  b.ownerId = 'f4'
  expect(toolsAt(b, '情報通信')).toBe(before)
  b.serviceDemand = 0
  prepareServices(b)
  expect(b.serviceMarket!.情報通信.quality).toBe(1)
  b.serviceDemand = b.population
  prepareServices(b)
  const quality = b.serviceMarket!.情報通信.quality!
  delete b.equipment!.情報通信.tools
  prepareServices(b)
  expect(b.serviceMarket!.情報通信.quality).toBeLessThan(quality)
})

it('modernises older equipment only after a funded automation retrofit', () => {
  const w = createWorld(0),
    b = w.bases.b4,
    f = w.factions[b.ownerId]
  const x = b.equipment!.製鋼所,
    shop = b.businesses!.製鋼所
  const old = x.tools!
  Object.assign(shop, {
    workers: 10,
    jobs: 10,
    arrears: 0,
    rate: 1,
    state: '稼働',
    reserves: 100,
  })
  x.trial = {
    branch: 'automation',
    level: 2,
    cost: 2,
    metal: 1,
    power: 1,
    improvement: 1,
    duration: 1,
    done: 0,
    pilot: false,
  }
  b.stock.energy = 0
  reviewMethods(w, b, f)
  expect(x.tools).toBe(old)
  b.stock.energy = b.reserves.energy
  b.stock.metal = b.reserves.metal
  b.maintenancePaid = 1
  for (let i = 0; i < 5 && x.trial; i++) reviewMethods(w, b, f)
  expect(x.tools).toBe(old + 1)
  expect(shop.reserves).toBeCloseTo(98)
})

it('keeps the common opening equipment for random nations', () => {
  const w = createWorld(0, true)
  expect(
    Object.values(w.bases).every((b) =>
      Object.values(b.equipment ?? {}).every((x) => x.tools == null),
    ),
  ).toBe(true)
})

it('records contractor purchases on both sides without adding GDP', () => {
  const w = createWorld(2026)
  const earth = w.bodyAccounts!.earth
  const nations = Object.values(w.factions)
  expect(nations.reduce((n, f) => n + f.accounts!.services!, 0)).toBeCloseTo(
    earth.services!,
    3,
  )
  expect(earth.services! / earth.gdp).toBeGreaterThan(0.5)
  for (const f of nations) {
    const a = f.accounts!
    expect(a.knowledge!, f.name).toBeGreaterThan(0)
    expect(a.knowledge!, f.name).toBeLessThan(a.services!)
  }
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  const copy = structuredClone(w)
  const office = copy.bases.b0.businessOffice!
  office.sales += 30
  office.purchases += 30
  closeAccounts(w)
  closeAccounts(copy)
  const a = b.accounts!,
    other = copy.bases.b0.accounts!
  expect(other.gdp).toBeCloseTo(a.gdp, 3)
  expect(other.real).toBe(a.real)
  for (const key of ['gross', 'intermediate', 'services'] as const)
    expect(other[key]! - a[key]!).toBeCloseTo(365.2425, 3)
})

it.each([2026, 0, 1, 3])(
  'has a higher mean farm employment share at lower mechanisation levels (%i)',
  (seed) => {
    const w = createWorld(seed)
    for (const day of [0, 30]) {
      for (let i = 0; i < day; i++) step(w)
      // 各国の産業構成や契約価格でも比率は変わる。機械化段階ごとに国を等しく重み付けする。
      const shares: number[][] = []
      for (const f of Object.values(w.factions)) {
        const sites = Object.values(w.bases).filter(
          (b) => b.ownerId === f.id && b.kind === 'city',
        )
        const share =
          sites.reduce((n, b) => n + b.businesses!.農場.workers!, 0) /
          sites.reduce((n, b) => n + b.labor!.employed, 0)
        expect(share, f.name).toBeGreaterThan(0)
        expect(share, f.name).toBeLessThan(1)
        for (const b of sites) expect(b.stock.food, b.name).toBeGreaterThan(0)
        const level = w.bases[f.capitalId].equipment!.農場.tools!
        const group = (shares[level] ??= [])
        group.push(share)
      }
      const levels = shares.filter(Boolean)
      expect(levels).toHaveLength(5)
      const mean = (group: number[]) =>
        group.reduce((sum, share) => sum + share, 0) / group.length
      expect(Math.min(...levels[0])).toBeGreaterThan(Math.max(...levels[4]))
      for (let i = 1; i < levels.length; i++)
        expect(mean(levels[i - 1]), `day ${day}, level ${i}`).toBeGreaterThan(
          mean(levels[i]),
        )
    }
  },
)

it('shares scarce qualifications between existing employers at the first close', () => {
  const w = createWorld(2026)
  w.bases.b0.academy!.engineers = Math.floor(w.bases.b0.academy!.engineers / 2)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  const clinic = b.businesses!.医療
  expect(clinic.trainedLimit).toBeGreaterThan(0)
  expect(clinic.trainedLimit).toBeLessThan(clinic.workers!)
  expect(b.serviceMarket!.医療.served).toBeGreaterThan(0)
  expect(b.businesses!.情報通信.specialists).toBeGreaterThan(0)
})

it('shares equipment gains with automation without raising the productivity of old tools', () => {
  const b = createWorld(2026).bases.b0
  const gear = b.equipment!.情報通信
  gear.levels.automation = 1
  expect(operatorPremium(b, '情報通信', 4)).toBe(4)
  gear.levels.automation = 5
  expect(operatorPremium(b, '情報通信', 4)).toBeCloseTo(Math.SQRT2)
  expect(operatorPremium(b, '情報通信', 0.5)).toBe(0.5)
})

it('nets purchases within services and includes housing in service value added', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const copy = structuredClone(w)
  const b = copy.bases.b0
  const c = b.serviceMarket!.情報通信.clients!
  c.sales += 30
  c.bought += 30
  const buyer = b.businesses!.医療
  buyer.clientCost = (buyer.clientCost ?? 0) + 30
  b.housing!.imputed += 60
  closeAccounts(w)
  closeAccounts(copy)
  const before = w.bases.b0.accounts!,
    after = b.accounts!
  expect(after.knowledge! - before.knowledge!).toBeCloseTo(365.2425, 3)
  expect(after.services! - before.services!).toBeCloseTo(730.485, 3)
  expect(after.gdp - before.gdp).toBeCloseTo(730.485, 3)
})

it('limits the scope of advanced services to the powered installation', () => {
  const b = createWorld(2026).bases.b0
  b.equipment!.情報通信.tools = 5
  b.maintenancePaid = 1
  b.damage = 0
  b.stock.energy = 10
  expect(systemScope(toolsAt(b, '情報通信'))).toBe(10)
  b.stock.energy = 0
  expect(systemScope(toolsAt(b, '情報通信'))).toBe(1)
  expect(systemScope(0.25)).toBe(1)
})
