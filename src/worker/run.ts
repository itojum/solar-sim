import { industrySnapshot } from '../sim/nationalAccounts'
import { researchSnapshot } from '../sim/researchHistory'
import { liveTail } from './history'
import { cpiSnapshot } from '../sim/cpi'
import type { Accounts } from '../sim/accounts'
import {
  captureClosing,
  summarize,
  type Closing,
  type PeriodReport,
} from './periods'
let closings: Closing[] = []
let average: PeriodReport | undefined
import { laborSnapshot } from '../sim/labor'
import { incremental } from './live'
import { restoreCalibration } from '../sim/calibration'
import { initializeAccounts, gdpSnapshot, tradeSnapshot } from '../sim/accounts'
import { fiscalSnapshot } from '../sim/budget'
import { freight } from '../sim/freight'
import { updateMarkets } from '../sim/market'
import { bodyPopulation } from '../sim/bodyStats'
import { completeValues, resources, techs } from '../sim/core'
import { upgradeResearchSave } from '../sim/researchSave'
import { equipKilns, migrateSettlements, renewBookings } from '../sim/migrate'
import { createWorld, step, stats, intervene } from '../sim'
import type { World } from '../sim/types'
import { grid } from '../orbit'
import type { Sample, Policy, Request, Response, Save } from './types'
let lastSentDay = 0,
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
    world: w,
    fraction: credit % 1,
    version: 3,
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
function frame(reset = false) {
  // Only ship incremental events and living people. Long histories stay here.
  const world = {
    ...w,
    factions: Object.fromEntries(
      Object.entries(w.factions).map(([id, f]) => [
        id,
        {
          ...f,
          budget: f.budget ? { ...f.budget, finance: undefined } : undefined,
          accounts: f.accounts && lightweight(f.accounts),
          // Live inspectors need only the active path; ledgers and licenses
          // travel in the detailed analysis or persistent snapshot.
          knowledge: f.knowledge
            ? {
                ...f.knowledge,
                partial: {},
                spread: {},
                licenses: {},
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
    bodyAccounts:
      w.bodyAccounts &&
      Object.fromEntries(
        Object.entries(w.bodyAccounts).map(([id, a]) => [id, lightweight(a)]),
      ),
    treaties: undefined,
    deals: undefined,
    lines: undefined,
    agreements: undefined,
    tradeRecord: undefined,
    freightHistory: undefined,
    unposted: undefined,
    bases: Object.fromEntries(
      Object.entries(w.bases).map(([k, b]) => [
        k,
        {
          ...b,
          plant: undefined,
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
        },
      ]),
    ),
    people: Object.fromEntries(w.activePeople.map((k) => [k, w.people[k]])),
    commands: [],
    chronicle: reset ? liveTail(w.chronicle) : w.chronicle.slice(sent),
  }
  sent = w.chronicle.length
  send({ type: 'frame', world, speed, reset, renderDay: w.day + (credit % 1) })
  lastSentDay = w.day
  frameTime = performance.now()
}
function baseCounts() {
  return Object.fromEntries(
    Object.values(w.bases).map((b) => [b.id, Math.round(b.population)]),
  )
}
function sample(after = false) {
  const closing = !after && w.accountsDay === w.day
  const point = {
    closing,
    mix: closing ? industrySnapshot(w) : undefined,
    cpi: closing ? cpiSnapshot(w) : undefined,
    day: w.day + (after ? 0.00001 : 0),
    gdp: gdpSnapshot(w),
    realGdp: gdpSnapshot(w, 'real'),
    fiscal: fiscalSnapshot(w),
    labor: laborSnapshot(w),
    research: closing ? researchSnapshot(w) : undefined,
    trade: !after && w.accountsDay === w.day ? tradeSnapshot(w) : undefined,
    basePopulation: baseCounts(),
    population: bodyPopulation(w),
    freight: freight(w),
    prices: Object.fromEntries(
      Object.entries(w.markets ?? {}).map(([key, m]) => [
        key,
        resources.map((r) => m.prices[r]),
      ]),
    ),
    data: Object.fromEntries(
      Object.keys(w.factions)
        .filter((id) => !w.factions[id].mergedInto)
        .map((id) => [id, stats(w, id)]),
    ),
  }
  if (series.at(-1)?.day === point.day) series.pop()
  series.push(point)
}
function month() {
  // Calendar months can miss a 30-day closing or duplicate its trade totals.
  if (w.accountsDay !== w.day) return
  if (closings.length >= 12) closings.shift()
  closings.push(captureClosing(w))
  average = undefined
  sample()
  const year = (day: number) =>
    new Date(946728000000 + day * 86400000).getUTCFullYear()
  if (year(w.day) !== year(w.day - 30)) {
    let lastYear = -Infinity
    series = series.filter((s) => {
      if (s.day > w.day - 3653) return true
      if (s.closing === false) return false
      const y = year(s.day)
      if (y === lastYear) return false
      lastYear = y
      return true
    })
  }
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
    step(w)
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
onmessage = (e: MessageEvent<Request>) => {
  const m = e.data
  switch (m.type) {
    case 'start':
      clearTimeout(timer)
      speed = 0
      credit = m.save?.fraction ?? 0
      w = m.save?.world ?? createWorld(m.seed)
      if (m.save) {
        // Legacy points predate newly introduced technologies. Every
        // historical faction starts with one level per newly added field.
        const fields =
          m.save.techFields ??
          Object.keys(Object.values(w.factions)[0]?.tech ?? {}).length
        const added = techs.length - fields
        if (added > 0)
          for (const point of m.save.series)
            for (const values of Object.values(point.data)) values[2] += added
        // A legacy partner was selected on trust alone and has no negotiated terms.
        if (!w.treaties)
          for (const f of Object.values(w.factions)) delete f.customsPartner
        completeValues(w)
        migrateSettlements(w)
        if (m.save.version !== 3) upgradeResearchSave(w, m.save.version)
        if (!w.markets) updateMarkets(w)
        initializeAccounts(w)
        equipKilns(w)
        const opening = restoreCalibration(w, createWorld)
        const first = m.save.series[0]
        if (opening && first?.day === opening.day) {
          first.gdp ??= gdpSnapshot(opening)
          first.realGdp ??= gdpSnapshot(opening, 'real')
        }
        if (m.save.fraction === undefined) renewBookings(w)
      }
      closings = m.save?.closings?.slice(-12) ?? []
      average = undefined
      series = m.save?.series ?? []
      if (!series.at(-1)?.population || !series.at(-1)?.basePopulation) {
        const last = series.at(-1)
        if (last && last.day >= w.day) {
          last.population ??= bodyPopulation(w)
          last.basePopulation ??= baseCounts()
        } else sample()
      }
      frame(true)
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
    case 'save':
      send({ type: 'save', save: { ...snapshot(), closings }, slot: m.slot })
      break
    case 'analysis':
      send({
        type: 'analysis',
        ...incremental(
          {
            ...snapshot(),
            world: {
              ...w,
              // Forecast inputs stay in the worker; views only need the decisions.
              bases: Object.fromEntries(
                Object.entries(w.bases).map(([id, b]) => [
                  id,
                  {
                    ...b,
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
    case 'grid':
      send({ type: 'grid', grid: grid(m.from, m.to, m.day ?? w.day) })
      break
  }
}
