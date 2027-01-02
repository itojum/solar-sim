import { restoreUnionLedger } from '../sim/unionLedger'
import { restoreCultures } from '../sim/cultureLedger'
import { overview } from './overview'
import { exportShop, exportWorld } from '../sim/branchLedger'
import { engine } from '../wasm/engine'
import { startMonthly, type Monthly } from './monthly'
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
import { createWorld, step, intervene } from '../sim'
import type { OpeningMode, World } from '../sim/types'
import { grid, solarExclusionAU } from '../orbit'
import type { Sample, Policy, Request, Response, Save } from './types'
import { listSlots, readSlot, writeSave } from './store'
let monthly: Monthly | undefined
let progress: () => void
function advanceDay() {
  step(w)
}
let lastSentDay = 0,
  loading = 0,
  w: World,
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
  return {
    world: exportWorld(w),
    fraction: credit % 1,
    version: 3,
    solarExclusionAU,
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
function frame(candidate?: World, fraction = credit, history = series) {
  const reset = candidate !== undefined
  const current = candidate ?? w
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
          // Briefings use the bank's crisis flag. Individual loans and
          // workshop lots are read from analysis snapshots, never live.
          bank: f.bank ? { ...f.bank, book: [] } : undefined,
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
    unionLedger: undefined,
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
          cultures: undefined,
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
          plots: undefined,
          households: undefined,
          enterpriseStock: undefined,
          supplyOrders: undefined,
          // The live inspector only needs the dock for the next investment.
          // Full ledgers travel with analytics and saves, never every frame.
          businesses: b.businesses?.造船所
            ? { 造船所: exportShop(b.businesses.造船所) }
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
    overview: overview(current, history),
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
  recordSample(w, series, after)
}
function month() {
  // Calendar months can miss a 30-day closing or duplicate its trade totals.
  if (w.accountsDay !== w.day) return
  average = undefined
  series = recordClosing(w, series, closings)
}
function tick() {
  const now = performance.now()
  credit +=
    (Math.min(250, now - last) * [0, 1 / 24, 7, 30, 180, 0][speed]) / 1000
  last = now
  // ブラウザは連続する setTimeout(0) を4 ms以上空ける。最高速では1回の計算を
  // 長くして、その待ち時間の割合を減らす。操作への応答は最大でこの時間だけ遅れる。
  const budget = speed === 5 ? 28 : 12
  let n = 0
  while (speed === 5 || credit >= 1) {
    const before = w.chronicle.length
    progress()
    month()
    if (speed !== 5) credit--
    let action = 2
    for (let i = before; i < w.chronicle.length; i++) {
      const mode = policy[w.chronicle[i].kind]
      if (mode === 'stop') action = 0
      else if (mode === 'slow') action = Math.min(action, 1)
    }
    if (action < 2) {
      speed = action
      credit = 0
      frame()
      break
    }
    if (++n % 8 === 0 && performance.now() - now >= budget) break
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
function prepare(seed: number, save?: Save, mode: OpeningMode = false) {
  const w = save ? save.world : createWorld(seed, mode)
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
    restoreUnionLedger(w)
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
    renewBookings(w, save.solarExclusionAU)
    restoreCultures(w)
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
function begin(seed: number, save?: Save, mode: OpeningMode = false) {
  // 補完が失敗しても現在の世界と進行タイマーを保持する。
  const next = prepare(seed, save, mode)
  frame(next.w, save?.fraction ?? 0, next.series)
  clearTimeout(timer)
  speed = 0
  credit = save?.fraction ?? 0
  monthly?.stop()
  // Only a successfully initialized Wasm engine owns a separate day loop.
  const controller = engine ? undefined : startMonthly()
  monthly = controller
  progress = controller
    ? () => controller.advance((w.day - START_DAY) % 30, advanceDay)
    : advanceDay
  w = next.w
  closings = next.closings
  series = next.series
  average = undefined
}
onmessage = (e: MessageEvent<Request>) => {
  const m = e.data
  switch (m.type) {
    case 'start':
      loading++
      begin(m.seed, m.save, m.scenario ?? m.randomNations)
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
    case 'command':
      if (!series.length || series.at(-1)!.day < w.day) sample()
      const count = w.commands.length
      intervene(w, m.command)
      send({ type: 'applied', success: count < w.commands.length })
      sample(true)
      frame()
      break
    case 'export': {
      const day = w.day
      try {
        const file = new Blob([JSON.stringify({ ...snapshot(), closings })], {
          type: 'application/json',
        })
        send({ type: 'export', file, day })
      } catch {
        send({ type: 'export', day })
      }
      break
    }
    case 'save':
      writeSave(m.slot, { ...snapshot(), closings }).then(
        () => send({ type: 'saved', slot: m.slot, success: true }),
        () => send({ type: 'saved', slot: m.slot, success: false }),
      )
      break
    case 'analysis': {
      const save = snapshot()
      send({
        type: 'analysis',
        ...analysisPacket(
          {
            ...save,
            regionDetail: m.regionDetail,
            world: {
              ...w,
              // Forecast inputs stay in the worker; views only need the decisions.
              bases: Object.fromEntries(
                Object.entries(save.world.bases).map(([id, b]) => [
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
      send({ type: 'grid', grid: grid(m.from, m.to, m.day ?? w.day) })
      break
  }
}
