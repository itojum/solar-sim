// Node-only recorder. Capture the actual stage-2 order book before each close.
import { START_DAY, createWorld, intervene, step } from '../sim'
import { productionAreas } from '../sim/baseIndex'
import { resources } from '../sim/core'
import type { Base } from '../sim/types'
import type { Save } from '../worker/types'
import { createEngine, setEngine, type Region } from './engine'

export function start(seed: number): Save {
  const world = createWorld(seed)
  for (let i = 0; i < 31; i++) step(world)
  return { version: 3, world, series: [] }
}
function stock(b: Base) {
  const row = b.plant!.stock.slice()
  for (const [i, r] of resources.entries()) row[i] = b.stock[r]
  return row
}
function difference(a: number[], b: number[]) {
  return a.map((x, i) => x - b[i])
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
  return { input, pairs }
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
  const engine = createEngine(bytes)
  const monthly = engine.production
  const run = monthly.run
  let current = stock(b)
  let frame: ReturnType<typeof capture> | undefined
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
    frame = capture(
      area,
      first,
      area.dockStart + 4,
      tail.byteOffset + tail.byteLength,
    )
    before = difference([...area.production.stock], current)
    run()
    const p = area.production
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
    revenue += amount
  }
  setEngine(engine)
  try {
    const days = []
    let closes = 0,
      commands = 0
    for (let day = 1; day <= n; day++) {
      frame = undefined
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
        frame: frame as ReturnType<typeof capture> | undefined,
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
    return { id: b.id, initial, days }
  } finally {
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
