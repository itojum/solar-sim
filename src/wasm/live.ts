import { journal, type JournalAPI } from './journal'
import type { UtilityAPI } from './utilities'
import { populationShares, regions } from '../data/regions'
import { navigation } from './navigation'
import type { World } from '../sim/types'

type LiveExports = UtilityAPI & JournalAPI & {
  navigationLimit(): number
  navigationTable(): number
  configureNavigation(count: number): number
  randomBlock(state: number): number
  calendar(day: number): number
  ruleInput(): number
  ruleOutput(): number
  founders(count: number): number
  runRule(kind: number, count: number): number
}

// This instance is private to a worker. Scratch views must never enter a World.
export function liveWorld(
  memory: WebAssembly.Memory,
  exports: WebAssembly.Exports,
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
  const counts = new Uint32Array(37)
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
  // A price enquiry often repeats before either party books a sale. Never
  // reuse the answer by port or date alone: other borrowers share the bank.
  const limits = new WeakMap<object, { args: number[]; value: number }>()
  let random: Uint32Array | undefined, calendar: Float64Array | undefined
  let next = -1,
    offset = 0,
    dayIndex = 0
  return {
    run,
    purchaseLimit(port: object, args: number[]) {
      const prior = limits.get(port)
      if (prior && prior.args.length === args.length) {
        let i = 0
        while (i < args.length && prior.args[i] === args[i]) i++
        if (i === args.length) return prior.value
      }
      const value = run(14, args, 1)[0]
      limits.set(port, { args, value })
      return value
    },
    counts,
    postReceipts: journal(memory, api, counts),
    founders,
    utilities: {memory,api},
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
