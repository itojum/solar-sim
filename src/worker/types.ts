import type { Freight } from '../sim/freight'
import type { World, Command, EventKind } from '../sim/types'
import type { Grid } from '../orbit'
export type Policy = Partial<Record<EventKind, 'stop' | 'slow' | 'keep'>>
type GDP = {
  nation: Record<string, number>
  base: Record<string, number>
  body: Record<string, number>
}
export type OutputRow = [
  base: string,
  owner: string,
  body: string,
  made: number[],
]
export type Sample = {
  housing?: Record<string, [number, number, number]>
  // Year to date, on the last recorded closing of each calendar year.
  output?: OutputRow[]
  annual?: {
    first: number
    count: number
    complete: boolean
    legacy?: boolean
    legacyFlows?: boolean
  }
  regionPeriod?: Record<string, number[]>
  movements?: Record<string, [number, number, number, number]>
  // Rolling means by sovereign and body at closing. Older samples predate this.
  regions?: Record<string, number[]>
  mix?: number[]
  research?: Record<string, import('../sim/researchHistory').ResearchPoint>
  cpi?: Record<string, number>
  closing?: boolean
  trade?: Record<string, [number, number]>
  occupations?: Record<string, number[]>
  labor?: Record<
    string,
    [number, number, number, number, number?, number?, number?, number?]
  >
  gdp?: GDP
  realGdp?: GDP
  fiscal?: Record<string, number[]>
  day: number
  data: Record<string, number[]>
  freight?: Freight
  prices?: Record<string, number[]>
  basePopulation?: Record<string, number>
  population?: Record<string, number>
}
export type Save = {
  annualView?: boolean
  // Only set on analysis responses, never required for persistent saves.
  regionDetail?: string
  closings?: import('./periods').Closing[]
  average?: import('./periods').PeriodReport
  version: 1 | 2 | 3
  // A missing plant in a current save can be awaiting its first closing.
  preserveAccounts?: boolean
  techFields?: number
  // Missing on saves made before the 0.3 AU booking rule.
  solarExclusionAU?: number
  fraction?: number
  // `npm run simulate` が書き出したときの、計算コードの識別子。
  code?: string
  world: World
  series: Sample[]
}
// 保存画面に出す見出し。世界の本体を展開せずに一覧を作る。
export type SlotHead = { day: number; seed: number; readable: boolean }
export type Request =
  | { type: 'export' }
  | { type: 'start'; seed: number; save?: Save; randomNations?: boolean; scenario?: 'countries' }
  | { type: 'speed'; speed: number }
  | { type: 'policy'; policy: Policy }
  | { type: 'command'; command: Command }
  | { type: 'grid'; from: string; to: string; day?: number }
  | { type: 'save'; slot: number }
  | { type: 'load'; slot: number }
  | { type: 'slots' }
  | { type: 'analysis'; from?: import('./live').Cursor; regionDetail?: string }
export type Response =
  | { type: 'export'; file?: Blob; day: number }
  | { type: 'applied'; success: boolean }
  | {
      type: 'frame'
      overview?: import('./overview').Overview
      world: World
      // Points left out of the routes in `world`
      paths: import('./flightPaths').FlightPaths
      speed: number
      reset: boolean
      renderDay: number
    }
  | { type: 'clock'; renderDay: number }
  | { type: 'grid'; grid: Grid }
  | { type: 'saved'; slot: number; success: boolean }
  | { type: 'loaded'; success: boolean }
  // 保存領域を開けないときは heads がない。
  | { type: 'slots'; heads?: (SlotHead | undefined)[] }
  | { type: 'analysis'; save: Save; keep?: { events: number; samples: number } }
