import { worldState } from './state'
import { journal, type JournalAPI } from './journal'
import type { UtilityAPI } from './utilities'
import { populationShares, regions } from '../data/regions'
import { navigation } from './navigation'
import type { World } from '../sim/types'

type LiveExports = UtilityAPI &
  JournalAPI & {
    navigationLimit(): number
    navigationTable(): number
    configureNavigation(count: number): number
    randomBlock(state: number): number
    calendar(day: number): number
    ruleInput(): number
    ruleOutput(): number
    founders(count: number): number
    closeLedger(kind: number, start: number, words: number): boolean
    runRule(kind: number, count: number): number
  }

// This instance is private to a worker. Scratch views must never enter a World.
export function liveWorld(
  memory: WebAssembly.Memory,
  exports: WebAssembly.Exports,
  beforeGrow?: () => void,
) {
  const api = exports as unknown as LiveExports
  if (navigation.length > api.navigationLimit())
    throw Error('天体数が上限を超えました')
  new Float64Array(memory.buffer, api.navigationTable(), navigation.length).set(
    navigation,
  )
  if (!api.configureNavigation(navigation.length))
    throw Error('天体・推進機の定義が不正です')
  let input = new Float64Array(memory.buffer, api.ruleInput(), 4096)
  let output = new Float64Array(memory.buffer, api.ruleOutput(), 4096)
  function refresh() {
    if (input.buffer !== memory.buffer) {
      input = new Float64Array(memory.buffer, api.ruleInput(), 4096)
      output = new Float64Array(memory.buffer, api.ruleOutput(), 4096)
    }
  }
  const counts = new Uint32Array(257)
  // The production range is reserved first. This scratch space may grow after
  // closing, so callers must consume their results before the next ledger.
  let start = memory.buffer.byteLength
  let portfolioBytes = 0
  // Keep a round of ground invoices in place during nested credit,
  // contract and retry ledgers. The block ends before the next round.
  let lotBytes = 0
  let groundBytes = 0
  // The stable world prefix grows only between days. Production starts
  // above it, followed by company histories and the transient ledgers.
  function moveScratch(next: number, extra = 0) {
    const end = next + portfolioBytes + extra
    if (end >= 2 ** 32) throw new RangeError('月次生産の作業領域がwasm32の上限を超えました')
    if (end > memory.buffer.byteLength) {
      beforeGrow?.()
      memory.grow(Math.ceil((end - memory.buffer.byteLength) / 65536))
    }
    if (next !== start && portfolioBytes)
      new Uint8Array(memory.buffer).copyWithin(next, start, start + portfolioBytes)
    start = next
    return end
  }
  const state = worldState(memory, exports, (end) => {
    if (lotBytes || groundBytes) throw Error('決済中は常駐領域を拡張できません')
    moveScratch(Math.max(start, end))
  })
  function holdLots(data: Float64Array) {
    if (lotBytes || groundBytes || data.buffer !== memory.buffer ||
        data.byteOffset !== start + portfolioBytes)
      throw Error('地上取引の在庫領域が不正です')
    lotBytes = data.byteLength
  }
  function releaseLots() {
    lotBytes = 0
  }
  function holdGround(data: Float64Array) {
    if (groundBytes || data.buffer !== memory.buffer ||
        data.byteOffset !== start + portfolioBytes + lotBytes)
      throw Error('地上取引の見積領域が不正です')
    groundBytes = data.byteLength
  }
  function releaseGround() {
    groundBytes = 0
  }
  function ledger(
    kind: number,
    words: number,
    write: (data: Float64Array) => void,
  ) {
    // Keep the last eleven observations of each company between closings.
    // All transient ledgers reuse the space following that high-water mark.
    if ((lotBytes || groundBytes) && kind === 56) throw Error('地上取引中に企業履歴は更新できません')
    const offset = kind === 56 ? start : start + portfolioBytes + lotBytes + groundBytes
    const end = offset + 8 * words
    if (!Number.isSafeInteger(words) || words < 0 || end >= 2 ** 32)
      throw new RangeError('月次台帳がwasm32の上限を超えました')
    if (end > memory.buffer.byteLength) {
      beforeGrow?.()
      memory.grow(Math.ceil((end - memory.buffer.byteLength) / 65536))
    }
    if (kind === 56) portfolioBytes = Math.max(portfolioBytes, 8 * words)
    const data = new Float64Array(memory.buffer, offset, words)
    write(data)
    if (!api.closeLedger(kind, offset, words))
      throw Error('月次台帳が不正です ' + kind)
    counts[kind]++
    return data
  }
  function run(kind: number, row: number[], expected: number) {
    refresh()
    input.set(row)
    if (!expected || api.runRule(kind, row.length) !== expected)
      throw Error('Wasmの判断処理が失敗しました ' + kind)
    counts[kind]++
    return output.subarray(0, expected)
  }
  const areas = Object.values(regions)
  let cities = 0
  for (const [i, area] of areas.entries()) {
    const count = area.cities.length
    cities += count
    input.set([area.millions, count, ...populationShares[count]], 9 * i)
  }
  if (api.founders(areas.length) !== cities * 3)
    throw Error('都市の初期化に失敗しました')
  const founders = Array.from({ length: cities }, (_, i) => ({
    nation: output[3 * i],
    city: output[3 * i + 1],
    population: output[3 * i + 2],
  }))
  let random: Uint32Array | undefined, calendar: Float64Array | undefined
  let next = -1,
    offset = 0,
    dayIndex = 0
  return {
    run,
    ledger,
    holdLots,
    releaseLots,
    holdGround,
    releaseGround,
    reserveProduction(end: number, scratchWords = 0) {
      return moveScratch(Math.max(start, end), 8 * scratchWords)
    },
    state,
    counts,
    postReceipts: journal(memory, api, counts),
    founders,
    utilities: { memory, api },
    roll(w: Pick<World, 'rngState'>) {
      if (
        !random ||
        random.buffer !== memory.buffer ||
        w.rngState !== next ||
        offset === random.length
      ) {
        counts[0]++
        random = new Uint32Array(
          memory.buffer,
          api.randomBlock(w.rngState),
          512,
        )
        offset = 0
      }
      w.rngState = next = random[offset++]
      return random[offset++] / 4294967296
    },
    advanceDay(w: World) {
      if (
        !calendar ||
        calendar.buffer !== memory.buffer ||
        calendar[dayIndex] !== w.day + 1
      ) {
        if (
          !Number.isInteger(w.day - 9496.5) ||
          w.day < 9496.5 ||
          w.day - 9496.5 > 0xffffffff
        )
          throw Error('シミュレーション日が不正です')
        calendar = new Float64Array(memory.buffer, api.calendar(w.day), 60)
        dayIndex = 0
      }
      counts[3]++
      w.day = calendar[dayIndex++]
      return calendar[dayIndex++]
    },
  }
}
