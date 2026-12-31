import { removeShip, setShipNumber, shipNumber } from './shipColumns'
import { engine } from '../wasm/engine'
import { baseIndex } from './baseIndex'
import { dvLimit, empty, record, resources, START_DAY, YEAR } from './core'
import { available, berth, moorings } from './haul'
import { onboard } from './depot'
import { cargoSize, wearForLeg, type ParkedHull } from './freighter'
import { launch, transfer } from './logistics'
import { handlingRoom, reserveHandling } from './lines'
import { canLoad, combine, costForLeg, load } from './shipCosts'
import { marketPrices } from './market'
import type { Base, Goods, Ship, World } from './types'

export type Estate = {
  owner: string
  day: number
  stores: Goods
  levels: number[]
  pending?: string
}
type Mode = '修理回航' | '曳航' | '解体' | '資材搬出' | '設備解体'
export type Salvage = {
  mode: Mode
  day: number
  id?: string
  fixture?: number
  metal: number
  expense: number
  returning?: boolean
  tow?: ParkedHull
}
function transit(h: ParkedHull, r: NonNullable<Ship['route']>, repair = 0) {
  const u = h.usage ?? {
    days: 0,
    dv: 0,
    wear: 0,
    buildTech: 1,
    maintenanceCr: 0,
  }
  return {
    ...h,
    usage: {
      ...u,
      days: u.days + r.arrive - r.depart,
      dv: u.dv + r.dv,
      wear: Math.max(0, u.wear - repair) + wearForLeg(r, 1),
    },
  }
}
// At most one site's oldest unclaimed hull is quoted per month.
function selectSite(w: World) {
  const live = engine?.world
  if (live) {
    const all = baseIndex(w).all
    const rows = [w.day, START_DAY, -1]
    for (let i = 0; i < all.length; i++) {
      const b = all[i]
      if (b.status !== 'abandoned') continue
      rows.push(
        i,
        b.parked?.length ?? 0,
        b.estate?.stores.metal ?? 0,
        +!!b.blockade,
        b.salvageable?.length ?? 0,
      )
      for (const stock of b.salvageable ?? []) rows.push(stock)
    }
    if (rows.length === 3) return
    const result = live.ledger(102, rows.length, (d) => d.set(rows))
    return all[result[2]]
  }
  const sites = baseIndex(w).all.filter(
    (b) =>
      b.status === 'abandoned' &&
      (b.parked?.length ||
        b.estate?.stores.metal ||
        b.salvageable?.some((n) => n > 0)),
  )
  if (!sites.length) return
  return sites[Math.floor((w.day - START_DAY) / 30) % sites.length]
}
export function reviewSalvage(w: World) {
  const b = selectSite(w)
  if (!b || b.blockade) return
  const estate = (b.estate ??= {
    owner: b.ownerId,
    day: b.abandonedAt ?? w.day,
    stores: empty(),
    levels: b.facilities.map((x) => x.level),
  })
  if (estate.owner !== b.ownerId || (estate.pending && w.ships[estate.pending]))
    return
  const home = w.bases[w.factions[estate.owner]?.capitalId]
  if (home) return salvage(w, home, b, estate)
}
export function salvage(w: World, home: Base, b: Base, e: Estate) {
  const f = w.factions[home.ownerId]
  if (
    b.status !== 'abandoned' ||
    home.ownerId !== b.ownerId ||
    e.owner !== home.ownerId ||
    b.estate !== e ||
    b.blockade ||
    home.blockade ||
    home.status === 'abandoned' ||
    home.status === 'evacuating' ||
    home.population < 10 ||
    home.damage >= 0.5 ||
    handlingRoom(w, home) < 2 ||
    !home.parked ||
    home.parked.length < 2 ||
    home.stock.fuel < 0.9 * home.reserves.fuel ||
    (e.pending && w.ships[e.pending])
  )
    return
  const tug = home.parked.find((h) => available(home, h))
  if (!tug) return
  const target = b.parked?.find(
    (h) => h.ownerId === e.owner && h.bodyId === b.bodyId && h.home === b.id,
  )
  const tech = onboard(f, tug.engine)
  const out = transfer(w, home.bodyId, b.bodyId, tech)
  if (!out) return
  const back = transfer({ day: out.arrive + 15 }, b.bodyId, home.bodyId, tech)
  if (!back || transit(transit(tug, out), back).usage.wear >= 1) return
  const prices = marketPrices(w, home.bodyId)
  const age = Math.max(0, w.day - e.day) / YEAR
  const condition = Math.max(0, 1 - 0.5 * b.damage - 0.01 * age)
  let best = 0,
    choice: { task: Salvage; cost: Goods } | undefined
  const proposals = engine?.world
    ? ([] as { task: Salvage; cost: Goods }[])
    : undefined
  const values: number[] = []
  function consider(
    mode: Mode,
    metal: number,
    weight: number,
    value: number,
    extra: Goods = empty(),
    fixture?: number,
  ) {
    const cargo = empty()
    cargo.metal = metal
    const size = cargoSize(cargo)
    if (
      size.mass + weight > tug!.maxMass ||
      size.volume + weight > tug!.maxVolume
    )
      return
    const ret = combine(
      extra,
      costForLeg(tech, back!, 'cargo', {
        returning: true,
        hullMass: tug!.hullMass,
        payloadMass: weight + size.mass,
      }),
    )
    const supplies = cargoSize(ret)
    if (supplies.mass > tug!.maxMass || supplies.volume > tug!.maxVolume) return
    const cost = combine(
      ret,
      costForLeg(tech, out!, 'cargo', {
        reused: true,
        hullMass: tug!.hullMass,
        payloadMass: supplies.mass,
      }),
    )
    if (proposals) {
      const task: Salvage = {
        mode,
        day: e.day,
        id: target?.hullId,
        metal,
        expense: 0,
      }
      if (fixture !== undefined) task.fixture = fixture
      proposals.push({ task, cost })
      values.push(value, ...resources.map((r) => cost[r]))
      return
    }
    // Remote operators and tooling consume home supplies during the work.
    cost.food += 0.15
    cost.energy += 1.5
    const expense = resources.reduce((n, r) => n + cost[r] * prices[r], 0)
    const gain =
      (value * condition) / (1 + (back!.arrive - w.day) / YEAR) - expense
    if (
      gain > best &&
      canLoad(home, empty(), cost, 0.55) &&
      resources.every((r) => home.stock[r] - cost[r] >= 0.25 * home.reserves[r])
    ) {
      best = gain
      choice = {
        task: { mode, day: e.day, id: target?.hullId, metal, expense },
        cost,
      }
    }
  }
  if (target) {
    const wear = target.usage?.wear ?? 0
    if (home.parked.length < moorings(home)) {
      if (available(b, target))
        consider('曳航', 0, target.hullMass, target.assetCr * (1 - wear))
      if (
        back.dv <= dvLimit(onboard(f, target.engine)) &&
        transit(target, back, 0.2).usage.wear < 1
      ) {
        const parts = costForLeg(onboard(f, target.engine), back, 'cargo', {
          returning: true,
          hullMass: target.hullMass,
        })
        parts.metal += target.hullMass * 0.1
        consider(
          '修理回航',
          0,
          0,
          target.assetCr * (1 - Math.max(0, wear - 0.2)),
          parts,
        )
      }
    }
    const scrap = 0.4 * target.hullMass * condition
    consider('解体', scrap, 0, scrap * prices.metal)
  }
  const recovered = Math.min(
    e.stores.metal * condition,
    0.5 * tug.maxMass,
    0.5 * tug.maxVolume,
    Math.max(0, home.reserves.metal - home.stock.metal),
  )
  if (recovered > 0)
    consider('資材搬出', recovered, 0, recovered * prices.metal)
  for (let i = 0; i < (b.salvageable?.length ?? 0); i++) {
    const stock = b.salvageable![i]
    const level = b.facilities[i]?.level
    if (!stock || !(level > 1) || e.levels[i] !== level) continue
    const metal = (stock * condition) / level
    const prior = best
    consider('設備解体', metal, 0, metal * prices.metal, undefined, i)
    if (best > prior && choice) choice.task.fixture = i
  }
  if (proposals?.length) {
    // Flight planning supplies leg costs for viable hulls. Rank all modes
    // together, including remote crew supplies and the home reserve floor.
    const result = engine!.world!.ledger(103, 21 + values.length, (data) => {
      data.set([condition, back.arrive - w.day, YEAR])
      data.set(
        resources.map((r) => home.stock[r]),
        3,
      )
      data.set(
        resources.map((r) => home.reserves[r]),
        8,
      )
      data.set(
        resources.map((r) => prices[r]),
        13,
      )
      data.set(values, 21)
    })
    const j = result[18]
    if (j >= 0) {
      choice = proposals[j]
      choice.task.expense = result[19]
      for (let k = 0; k < resources.length; k++)
        choice.cost[resources[k]] = result[22 + 6 * j + k]
    }
  }
  if (!choice) return
  const { task, cost } = choice
  load(home, empty(), cost)
  reserveHandling(w, home)
  home.parked.splice(home.parked.indexOf(tug), 1)
  const s = launch(w, 'cargo', f, home, out, b.id, cost)
  s.trade = true
  setShipNumber(s, 'engine', tug.engine)
  setShipNumber(s, 'dvLeft', dvLimit(tech) - out.dv)
  s.returnRoute = back
  s.salvage = task
  s.delivery = { buyer: f.id, hull: transit(tug, out), priceCr: 0 }
  s.purpose = task.mode
  e.pending = s.id
  record(
    w,
    'launch',
    b.name +
      'の' +
      task.mode +
      'へ出航、費用換算' +
      task.expense.toFixed(2) +
      ' Cr',
    [home.id, b.id, s.id],
    home.bodyId,
  )
  return s
}

export function salvageArrival(w: World, s: Ship) {
  const task = s.salvage!,
    tug = s.delivery!.hull,
    to = w.bases[s.targetId!]
  if (task.returning) {
    if (
      to &&
      to.ownerId === s.ownerId &&
      to.status !== 'abandoned' &&
      !to.blockade
    ) {
      berth(w, to, tug)
      if (task.tow) berth(w, to, task.tow)
      const metal = Math.min(
        s.cargo.metal,
        Math.max(0, to.reserves.metal - to.stock.metal),
      )
      to.stock.metal += metal
      if (to.plant) to.plant.stock[1] = to.stock.metal
      record(
        w,
        'development',
        to.name +
          'へ回収船帰着、船体' +
          Number(!!task.tow) +
          '隻、金属' +
          metal.toFixed(2),
        [s.ownerId, to.id, s.id],
        to.bodyId,
      )
    } else if (
      to?.blockade &&
      to.ownerId === s.ownerId &&
      to.status !== 'abandoned'
    )
      return
    removeShip(w.ships, s.id)
    return
  }
  const e = to?.estate,
    back = s.returnRoute!
  if (
    to?.status === 'abandoned' &&
    !to.blockade &&
    to.ownerId === s.ownerId &&
    e?.day === task.day &&
    e.pending === s.id
  ) {
    e.pending = undefined
    const k =
      to.parked?.findIndex(
        (h) => h.hullId === task.id && h.ownerId === s.ownerId,
      ) ?? -1
    if (task.mode === '設備解体') {
      const i = task.fixture!
      const level = to.facilities[i]?.level
      const stock = to.salvageable?.[i] ?? 0
      if (level > 1 && e.levels[i] === level && stock > 0) {
        s.cargo.metal = Math.min(task.metal, stock / level)
        to.salvageable![i] -= stock / level
        e.levels[i]--
        to.facilities[i].level--
      }
    } else if (task.mode === '資材搬出') {
      s.cargo.metal = Math.min(task.metal, e.stores.metal)
      e.stores.metal -= s.cargo.metal
    } else if (k >= 0) {
      const hull = to.parked!.splice(k, 1)[0]
      if (task.mode === '解体')
        s.cargo.metal = Math.min(task.metal, hull.hullMass * 0.4)
      else {
        const restored = { ...hull, home: tug.home, bodyId: tug.bodyId }
        if (task.mode === '曳航') task.tow = restored
        else {
          const ship = launch(
            w,
            'cargo',
            w.factions[s.ownerId],
            to,
            back,
            tug.home,
            empty(),
          )
          ship.trade = true
          setShipNumber(ship, 'engine', hull.engine)
          ship.delivery = {
            buyer: s.ownerId,
            hull: transit(restored, back, 0.2),
            priceCr: 0,
          }
        }
      }
    }
  }
  task.returning = true
  s.delivery!.hull = transit(tug, back)
  s.originId = to?.id
  s.targetId = tug.home
  s.route = back
  s.returnRoute = undefined
  setShipNumber(s, 'dvLeft', dvLimit(onboard(w.factions[s.ownerId], shipNumber(s, 'engine'))) - back.dv)
}
