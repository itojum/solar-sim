import * as jobFields from '../sim/workplaceColumns'
// Node-only recorder. Capture the actual stage-2 order book before each close.
import { START_DAY, createWorld, intervene, step } from '../sim'
import { observeArrivals } from './arrival-tape'
import { observe, probe } from './market-observe'
import { productionAreas } from '../sim/baseIndex'
import { domestic, capital, normal, products } from '../sim/products'
import { shipyardLevel } from '../sim/industry'
import { materialOrders } from '../sim/facilities'
import { reconstructionOrder } from '../sim/postwar'
import { basicDemand } from '../sim/planning'
import { resources } from '../sim/core'
import type { Base, World } from '../sim/types'
import type { Save } from '../worker/types'
import { createEngine, setEngine, type Region } from './engine'

export function start(seed: number): Save {
  const world = createWorld(seed)
  for (let i = 0; i < 31; i++) step(world)
  return { version: 3, world, series: [] }
}
function stock(b: Base) {
  const row = Array.from(b.plant!.stock)
  for (const [i, r] of resources.entries()) row[i] = b.stock[r]
  return row
}
function difference(a: number[], b: number[]) {
  return a.map((x, i) => x - b[i])
}

export const orderCatalog = new Float64Array([
  ...domestic,
  ...capital,
  ...normal,
  ...products.map((p) => (p.spoilage > 0.01 ? 2 : p.hazard ? 3 : 4)),
])

function orderInput(w: World, b: Base, last: number[]) {
  const p = b.plant!,
    h = b.households,
    f = w.factions[b.ownerId]
  const farm = b.businesses?.[b.facilities[3]?.type]
  const open = farm && jobFields.state(farm) !== '閉鎖' && !farm.arrears
  const values = new Float64Array(106)
  for (let i = 0; i < 40; i++) {
    values[i] = b.supplyOrders?.[i] ?? 0
    values[40 + i] = p.inquiries?.[i] ?? 0
  }
  values.set(
    [
      b.population,
      b.visitors ?? 0,
      b.industry ?? -1,
      Number(!!b.unmanned),
      Number(b.bodyId === 'earth'),
      f.values.military,
      Number(!!b.blockade),
      shipyardLevel(b),
      materialOrders(b) + reconstructionOrder(w, b),
      p.warrant?.works ?? 0,
      p.warrant?.arms ?? 0,
      open ? farm.reserves : 0,
      open ? (farm.payroll ?? 0) : 0,
      open ? (farm.revenue ?? 0) : 0,
      h?.essentials ?? 1,
      h?.extra ?? 1,
      h?.aspirations?.factor ?? 1,
      h?.clothingOrder ?? -1,
      h?.preparedOrder ?? -1,
      h?.durableOrder ?? -1,
      b.unmanned ? 0 : (b.cycles?.oxygenReturned ?? 0),
      ...last,
      b.kind !== 'city' && !b.unmanned ? basicDemand(b, 3, 0) / 30 : 0,
    ],
    80,
  )
  return values
}

function capture(area: Region, first: number, last: number, end: number) {
  const start = area.demand.baseline.byteOffset
  const buffer = area.params.buffer
  const input = new Float64Array(
    buffer,
    start,
    (area.params.byteOffset - start) / 8 + area.params.length,
  ).slice()
  // Offsets in the production buffer are global. Rebase to a single market.
  for (let i = 5; i < 40; i++)
    input[(area.production.recipeEnd.byteOffset - start) / 8 + i] -= first
  input[input.length - 2] -= first
  const pairs = new Float64Array(
    buffer,
    end + 16 * first,
    2 * (last - first),
  ).slice()
  for (const column of [
    area.production.stock,
    area.production.made,
    area.production.purchased,
    area.production.spoiled,
    area.production.plan,
    area.production.available,
  ]) {
    const offset = (column.byteOffset - start) / 8
    input.fill(0, offset, offset + 40)
  }
  // Skip generated inputs and output-only columns. Keep contiguous blocks
  // so replay never scans individual cells to detect changes.
  const d = area.demand,
    p = area.production
  const at = (row: Float64Array) => (row.byteOffset - start) / 8
  const spans = [
    [0, at(d.committed)],
    [at(d.replacements), at(d.minimum)],
    [at(area.costs.enabled), at(area.costs.total)],
    [at(area.prices.base), at(area.prices.cost)],
    [at(p.used), at(p.orders)],
    [at(p.exports), at(p.available)],
    [at(area.params), input.length],
  ].map(([offset, end]) => ({ offset, values: input.subarray(offset, end) }))
  // Prices of processed goods, their freight and the previous demand
  // trend now belong to the local market. Only basic spot prices arrive.
  const localSpans = [
    [0, at(d.previous)],
    [at(d.replacements), at(d.minimum)],
    [at(area.costs.enabled), at(area.costs.total)],
    [at(area.prices.base), at(area.prices.cost)],
    [at(p.used), at(p.price) + 5],
    [at(p.previousCost), at(p.exFreight)],
    [at(p.rate), at(p.orders)],
    [at(p.exports), at(p.available)],
    [at(area.params), input.length],
  ].map(([offset, end]) => ({ offset, values: input.subarray(offset, end) }))
  return { input, pairs, spans, localSpans }
}

export function record(
  save: Save,
  bytes: BufferSource,
  n: number,
  id?: string,
  commandsEnabled = false,
) {
  const w = structuredClone(save.world)
  const b = productionAreas(w)
    .sort((a, b) => b[0].population - a[0].population)
    .find(
      (s) =>
        s.length === 1 &&
        s[0].plant &&
        (id ? s[0].id === id : !s[0].unmanned && s[0].population > 0),
    )?.[0]
  if (!b) throw Error('単独の生産市場が必要です')
  const slot = (w.day - START_DAY) % 30
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    resources[3] !== 'food' ||
    resources.length !== 5
  )
    throw Error('日付または品目の並びが不正です')
  const initial = [
    ...stock(b),
    ...Array<number>(80).fill(0),
    0,
    slot,
    w.rngState,
    0,
    0,
    0,
    0,
  ]
  const arrivals = observeArrivals(w, b)
  const market = observe(b, w)
  const engine = createEngine(bytes, undefined, 'production')
  const monthly = engine.production
  const run = monthly.run
  let current = stock(b)
  type Frame = ReturnType<typeof capture> & {
    drivers: Float64Array
    check: Float64Array
  }
  let frame: Frame | undefined
  let last: number[] = []
  let before: number[] = []
  let revenue = 0
  let made = Array<number>(40).fill(0),
    sold = made.slice()
  monthly.run = () => {
    const groups = productionAreas(w)
    const i = groups.findIndex((s) => s.length === 1 && s[0] === b)
    if (i < 0) throw Error('市場構成が変化しました')
    const area = monthly.area(i)
    const prior = i ? monthly.area(i - 1) : undefined
    const first = prior ? prior.dockStart + 4 * prior.params[8] : 0
    const tail = monthly.area(groups.length - 1).params
    const base = capture(
      area,
      first,
      area.dockStart + 4,
      tail.byteOffset + tail.byteLength,
    )
    const opening = [...area.production.stock]
    before = difference(opening, current)
    const drivers = orderInput(w, b, last)
    run()
    const p = area.production
    frame = {
      ...base,
      drivers,
      check: new Float64Array([
        ...p.orders,
        ...area.demand.committed,
        ...area.demand.estimate,
        ...area.demand.target,
      ]),
    }
    current = [...p.stock]
    let amount = 0
    made = made.slice()
    sold = sold.slice()
    for (let j = 5; j < 40; j++) {
      made[j] = p.made[j]
      sold[j] = p.purchased[j]
      current[j] -= sold[j]
      amount += sold[j] * p.price[j]
    }
    arrivals.close(opening, current)
    revenue += amount
  }
  Object.assign(probe, market.hooks, arrivals.hooks)
  setEngine(engine)
  try {
    const days = []
    let closes = 0,
      commands = 0
    for (let day = 1; day <= n; day++) {
      frame = undefined
      if ((slot + day) % 30 === 0) {
        const p = b.plant!
        last = [p.target[27], p.target[28], p.made[27], p.made[28]]
      }
      arrivals.start(current)
      step(w)
      if (!b.plant || b.status === 'abandoned')
        throw Error('対象市場が廃止されました')
      const end = stock(b)
      const movement = difference(end, current)
      const closing = (slot + day) % 30 === 0
      if (closing !== Boolean(frame)) throw Error('決算日が不一致です')
      if (closing) closes++
      const accident = commandsEnabled && day === 30 - slot
      const discovery = accident || (commandsEnabled && day === 31 - slot)
      const previousCount = w.commands.length
      if (accident) {
        intervene(w, { kind: 'accident', target: b.id })
        commands++
      }
      if (discovery) {
        intervene(w, { kind: 'discovery', target: b.id, resource: 'food' })
        commands++
      }
      if (
        w.commands.length !==
        previousCount + Number(accident) + Number(discovery)
      )
        throw Error('介入が適用されませんでした')
      current = stock(b)
      days.push({
        input: [
          ...(closing ? before : movement),
          ...(closing ? movement : Array<number>(40).fill(0)),
          w.rngState,
          Number(accident),
          discovery ? b.reserves.food : -1,
        ],
        arrivals: arrivals.end(end),
        settlement: closing ? market.finish() : undefined,
        frame: frame as Frame | undefined,
        expected: [
          ...current,
          ...made,
          ...sold,
          day,
          (slot + day) % 30,
          w.rngState,
          closes,
          commands,
          revenue,
          -revenue,
        ],
      })
    }
    return { id: b.id, initial, days, opening: market.opening }
  } finally {
    for (const key of Object.keys(probe))
      delete probe[key as keyof typeof probe]
    setEngine(undefined)
  }
}

// Run the surrounding TS world only once. Do not let recording or the trial
// interventions modify the trajectory shared by the two samples.
export function samples(seed: number) {
  const world = createWorld(seed)
  let elapsed = 0
  const saves = [20, 200].map((year) => {
    const target = Math.ceil(year * 365.2425)
    while (elapsed < target) {
      step(world)
      elapsed++
    }
    return JSON.parse(JSON.stringify({ version: 3, world, series: [] })) as Save
  })
  const candidates = saves.map(({ world }) =>
    productionAreas(world)
      .filter(
        (s) =>
          s.length === 1 && s[0].plant && !s[0].unmanned && s[0].population > 0,
      )
      .map((s) => s[0]),
  )
  const common = candidates[0].filter((b) =>
    candidates[1].some((c) => c.id === b.id),
  )
  const id = common.sort((a, b) => b.population - a.population)[0]?.id
  if (!id) throw Error('両時点に共通する単独市場がありません')
  return { saves, id }
}
export { navigation } from './navigation'
export { bodyIndex } from './navigation'
export { freightRoute } from '../orbit/lowThrust'
