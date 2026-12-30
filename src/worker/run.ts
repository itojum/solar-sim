import { displayPlant } from '../wasm/state'
import { restoreIdentities } from '../sim/companyNames'
import { beginMovements } from '../sim/movementHistory'
import { larder } from '../sim/spoilage'
import { liveTail } from './history'
import { pathSender } from './flightPaths'
import type { Accounts } from '../sim/accounts'
import { summarize, type Closing, type PeriodReport } from './periods'
import { baseCounts, recordClosing, recordSample } from './series'
let closings: Closing[] = []
let average: PeriodReport | undefined
import { analysisPacket } from './live'
import { restoreCalibration } from '../sim/calibration'
import { initializeAccounts, gdpSnapshot } from '../sim/accounts'
import { updateMarkets } from '../sim/market'
import { bodyPopulation } from '../sim/bodyStats'
import { completeValues, START_DAY, techs } from '../sim/core'
import { upgradeResearchSave } from '../sim/researchSave'
import {
  bookCargoes,
  dropUnpaidExports,
  equipKilns,
  stockPantries,
  estimateDeposits,
  migrateSettlements,
  renewBookings,
} from '../sim/migrate'
import { layOutWorld } from '../sim/shapes'
import { createWorld } from '../sim'
import { createEngine } from './engine'
import type { World } from '../sim/types'
import { grid } from '../orbit'
import type { Sample, Policy, Request, Response, Save } from './types'
import { listSlots, readSlot, writeSave } from './store'
let lastSentDay = 0,
  loading = 0,
  simulation: ReturnType<typeof createEngine>,
  series: Sample[] = [],
  sent = 0,
  speed = 0,
  policy: Policy = {},
  last = 0,
  credit = 0,
  frameTime = 0,
  timer: number
function send(r: Response) {
  postMessage(r)
}
function snapshot(): Save {
  const w = simulation.world
  return {
    world: w,
    fraction: credit % 1,
    version: 3,
    preserveAccounts: true,
    techFields: techs.length,
    series,
  }
}
function lightweight(a: Accounts) {
  return { ...a, incoming: [], outgoing: [] }
}
// Detailed claims stay on the worker. Analytics needs just the maturity
// ladder and the three sector totals. Save snapshots always use the full book.
type Book = NonNullable<
  NonNullable<World['factions'][string]['budget']>['finance']
>
const ladders = new WeakMap<Book, Book>()
function ladder(t: Book) {
  let view = ladders.get(t)
  if (!view) {
    view = {
      ...t,
      lots: t.lots.map(({ due, rate, claims }) => {
        let total = 0
        for (const name in claims) total += claims[name]
        return { due, rate, claims: { total } }
      }),
    }
    ladders.set(t, view)
  }
  return view
}
// Unlike JSON, structured clone also transmits keys with undefined values.
// Leave the complete records in the simulation and omit empty slots on the wire.
function compactFrame<T extends object>(view: T): T {
  const result = {} as T
  for (const key in view) {
    if (view[key] !== undefined) result[key] = view[key]
  }
  return result
}
let sendPaths = pathSender()
function frame(candidate?: World, fraction = credit) {
  const reset = candidate !== undefined
  const current = candidate ?? simulation.world
  const sender = reset ? pathSender() : sendPaths
  const { ships, paths } = sender(current.ships, reset)
  // Only ship incremental events and living people. Long histories stay here.
  const world = {
    ...current,
    // Company books are part of analysis and persistent saves only.
    companies: undefined,
    ships,
    factions: Object.fromEntries(
      Object.entries(current.factions).map(([id, f]) => [
        id,
        {
          ...f,
          budget: f.budget ? { ...f.budget, finance: undefined } : undefined,
          accounts: f.accounts && lightweight(f.accounts),
          // Live inspectors need only the active path; ledgers and trials
          // travel in the detailed analysis or persistent snapshot.
          knowledge: f.knowledge
            ? {
                ...f.knowledge,
                partial: {},
                proof: {},
                immigrants: undefined,
              }
            : undefined,
          bilateral: undefined,
          monitor: undefined,
          tradeWindow: undefined,
          subsidyBudget: undefined,
          duties: undefined,
          safeguards: undefined,
        },
      ]),
    ),
    basePrices: undefined,
    chain: undefined,
    bodyAccounts:
      current.bodyAccounts &&
      Object.fromEntries(
        Object.entries(current.bodyAccounts).map(([id, a]) => [
          id,
          lightweight(a),
        ]),
      ),
    treaties: undefined,
    deals: undefined,
    ground: undefined,
    resale: undefined,
    regionalPolicy: undefined,
    lines: undefined,
    agreements: undefined,
    tradeRecord: undefined,
    external: undefined,
    freightHistory: undefined,
    lastMile: undefined,
    movementHistory: undefined,
    unposted: undefined,
    bases: Object.fromEntries(
      Object.entries(current.bases).map(([k, b]) => [
        k,
        compactFrame({
          ...b,
          plant: undefined,
          operationBatch: undefined,
          larder: larder(b),
          institutions: undefined,
          demography: undefined,
          serviceMarket: undefined,
          local: undefined,
          grid: undefined,
          works: undefined,
          climate: undefined,
          equipment: undefined,
          methodHistory: undefined,
          households: undefined,
          enterpriseStock: undefined,
          supplyOrders: undefined,
          // The live inspector only needs the dock for the next investment.
          // Full ledgers travel with analytics and saves, never every frame.
          businesses: b.businesses?.造船所
            ? { 造船所: b.businesses.造船所 }
            : undefined,
          yardActivity: undefined,
          parked: undefined,
          shipOrders: undefined,
          meter: undefined,
          accounts: b.accounts && lightweight(b.accounts),
        }),
      ]),
    ),
    people: Object.fromEntries(
      current.activePeople.map((k) => [k, current.people[k]]),
    ),
    commands: [],
    chronicle: reset
      ? liveTail(current.chronicle)
      : current.chronicle.slice(sent),
  }
  send({
    type: 'frame',
    engineCalls: reset ? 0 : simulation.calls,
    world,
    paths,
    speed: reset ? 0 : speed,
    reset,
    renderDay: current.day + (fraction % 1),
  })
  sendPaths = sender
  sent = current.chronicle.length
  lastSentDay = current.day
  frameTime = performance.now()
}
function sample(after = false) {
  recordSample(simulation.world, series, after)
}
function month() {
  average = undefined
  series = recordClosing(simulation.world, series, closings)
}
function tick() {
  const w = simulation.world
  const now = performance.now()
  credit +=
    (Math.min(250, now - last) * [0, 1 / 24, 7, 30, 180, 0][speed]) / 1000
  last = now
  // ブラウザは連続する setTimeout(0) を4 ms以上空ける。最高速では1回の計算を
  // 長くして、その待ち時間の割合を減らす。決算中は予算を超えても日末まで処理する。
  const budget = speed === 5 ? 28 : 12
  const limit = speed === 5 ? 256 : Math.floor(credit)
  if (limit > 0) {
    const result = simulation.advance(limit, [], policy, () => performance.now() - now >= budget)
    if (speed !== 5) credit -= result.days
    if (result.reason === 'stop' || result.reason === 'slow') {
      speed = result.reason === 'stop' ? 0 : 1
      credit = 0
      frame()
    }
  }
  if (
    (w.day !== lastSentDay && performance.now() - frameTime >= 94) ||
    (w.chronicle.length !== sent && speed < 4)
  )
    frame()
  else if (speed > 0 && speed < 5 && performance.now() - frameTime >= 94) {
    // A sub-day clock update needs no copy of ships, bases or history.
    send({ type: 'clock', renderDay: w.day + (credit % 1) })
    frameTime = performance.now()
  }
  if (speed) timer = setTimeout(tick, speed === 5 ? 0 : 15)
}
function change(s: number) {
  clearTimeout(timer)
  credit %= 1
  last = performance.now()
  speed = s
  frame()
  if (speed) tick()
}
function prepare(seed: number, save?: Save, randomNations = false) {
  const w = save ? save.world : createWorld(seed, randomNations)
  if (save) {
    if (
      ![1, 2, 3].includes(save.version) ||
      !Array.isArray(save.series) ||
      !Number.isInteger(w.day - START_DAY) ||
      w.day < START_DAY ||
      !Number.isInteger(w.rngState) ||
      (save.fraction !== undefined &&
        !(
          Number.isFinite(save.fraction) &&
          save.fraction >= 0 &&
          save.fraction < 1
        ))
    )
      throw new Error('unsupported save')
    layOutWorld(w)
    beginMovements(w)
    // Legacy points predate newly introduced technologies. Every
    // historical faction starts with one level per newly added field.
    const fields =
      save.techFields ??
      Object.keys(Object.values(w.factions)[0]?.tech ?? {}).length
    const added = techs.length - fields
    if (added > 0)
      for (const point of save.series)
        for (const values of Object.values(point.data)) values[2] += added
    // A legacy partner was selected on trust alone and has no negotiated terms.
    if (!w.treaties)
      for (const f of Object.values(w.factions)) f.customsPartner = undefined
    completeValues(w)
    migrateSettlements(w)
    restoreIdentities(w)
    upgradeResearchSave(w, save.version)
    if (!w.markets) updateMarkets(w)
    if (!save.preserveAccounts) initializeAccounts(w)
    equipKilns(w)
    dropUnpaidExports(w)
    bookCargoes(w)
    stockPantries(w)
    estimateDeposits(w)
    const opening = restoreCalibration(w, createWorld)
    const first = save.series[0]
    if (opening && first?.day === opening.day) {
      first.gdp ??= gdpSnapshot(opening)
      first.realGdp ??= gdpSnapshot(opening, 'real')
    }
    if (save.fraction === undefined) renewBookings(w)
  }
  const closings = save?.closings?.slice(-12) ?? []
  const series = save?.series ?? []
  if (!series.at(-1)?.population || !series.at(-1)?.basePopulation) {
    const last = series.at(-1)
    if (last && last.day >= w.day) {
      last.population ??= bodyPopulation(w)
      last.basePopulation ??= baseCounts(w)
    } else recordSample(w, series)
  }
  return { w, closings, series }
}
function begin(seed: number, save?: Save, randomNations = false) {
  // 補完が失敗しても現在の世界と進行タイマーを保持する。
  const next = prepare(seed, save, randomNations)
  frame(next.w, save?.fraction ?? 0)
  clearTimeout(timer)
  speed = 0
  credit = save?.fraction ?? 0
  simulation = createEngine(next.w, month)
  closings = next.closings
  series = next.series
  average = undefined
}
onmessage = (e: MessageEvent<Request>) => {
  const m = e.data
  switch (m.type) {
    case 'start':
      loading++
      begin(m.seed, m.save, m.randomNations)
      break
    case 'load': {
      const turn = ++loading
      readSlot(m.slot)
        .then((save) => {
          // 読み込みを待つ間に、別の世界へ切り替えた。
          if (turn !== loading) return
          if (!save?.world.plants) throw new Error('unsupported save')
          const resume = speed
          begin(save.world.seed, save)
          change(resume)
          send({ type: 'loaded', success: true })
        })
        .catch(() => {
          if (turn === loading) send({ type: 'loaded', success: false })
        })
      break
    }
    case 'slots':
      listSlots().then(
        (heads) => send({ type: 'slots', heads }),
        () => send({ type: 'slots' }),
      )
      break
    case 'speed':
      change(m.speed)
      break
    case 'policy':
      policy = m.policy
      break
    case 'command': {
      const w = simulation.world
      if (!series.length || series.at(-1)!.day < w.day) sample()
      send({ type: 'applied', success: simulation.advance(0, [m.command], policy).applied[0] })
      sample(true)
      frame()
      break
    }
    case 'save':
      writeSave(m.slot, { ...snapshot(), closings }).then(
        () => send({ type: 'saved', slot: m.slot, success: true }),
        () => send({ type: 'saved', slot: m.slot, success: false }),
      )
      break
    case 'analysis': {
      const w = simulation.world
      send({
        type: 'analysis',
        ...analysisPacket(
          {
            ...snapshot(),
            regionDetail: m.regionDetail,
            world: {
              ...w,
              // Forecast inputs stay in the worker; views only need the decisions.
              bases: Object.fromEntries(
                Object.entries(w.bases).map(([id, b]) => [
                  id,
                  {
                    ...b,
                    plant: displayPlant(b.plant),
                    methodHistory: undefined,
                    demography: b.demography
                      ? { ...b.demography, hazards: undefined }
                      : undefined,
                  },
                ]),
              ),
              factions: Object.fromEntries(
                Object.entries(w.factions).map(([id, f]) => [
                  id,
                  {
                    ...f,
                    tradeWindow: undefined,
                    subsidyBudget: undefined,
                    budget: f.budget?.finance
                      ? { ...f.budget, finance: ladder(f.budget.finance) }
                      : f.budget,
                  },
                ]),
              ),
            },
            average: (average ??= summarize(closings)),
          },
          m.from,
        ),
      })
      break
    }
    case 'grid':
      send({ type: 'grid', grid: grid(m.from, m.to, m.day ?? simulation.world.day) })
      break
  }
}
