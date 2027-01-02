import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { START_DAY } from '../sim/core'
import { closeRegions } from '../sim/regionalBooks'
import type { MonthlyPacket } from './monthly'
import type { Request, Save } from './types'

const slot = vi.hoisted(() => ({ save: undefined as Save | undefined }))
vi.mock('./store', () => ({
  async writeSave(_: number, save: Save) {
    slot.save = JSON.parse(JSON.stringify(save))
  },
}))

// 時計とタイマーを試験側で進め、1回のtickで計算する日数を決める。
let clock = 0
let perCall = 0
let timer: (() => void) | undefined
// 月次Workerの返信は、実際と同じくtickの合間にだけ届く。
const replies = { sent: 0, inTime: 0 }
let day = 0
let queue: { port: Port; data: MonthlyPacket; day: number }[] = []
class Port {
  onmessage?: (e: MessageEvent) => void
  postMessage(data: MonthlyPacket) {
    replies.sent++
    queue.push({ port: this, data, day })
  }
  terminate() {
    queue = queue.filter((x) => x.port !== this)
  }
}
function deliver() {
  for (const { port, data, day: from } of queue.splice(0)) {
    closeRegions(data.page)
    if (Math.floor(from / 30) === Math.floor(day / 30)) replies.inTime++
    port.onmessage!(new MessageEvent('message', { data }))
  }
}

beforeAll(async () => {
  vi.stubGlobal('performance', { now: () => (clock += perCall) })
  vi.stubGlobal('setTimeout', (f: () => void) => {
    timer = f
    return 1
  })
  vi.stubGlobal('clearTimeout', () => (timer = undefined))
  vi.stubGlobal('Worker', Port)
  vi.stubGlobal('postMessage', () => {})
  vi.stubGlobal('onmessage', undefined)
  await import('./run')
})
afterAll(() => vi.unstubAllGlobals())

function send(data: Request) {
  ;(globalThis.onmessage as (e: MessageEvent<Request>) => void)(
    new MessageEvent('message', { data }),
  )
}
function save() {
  slot.save = undefined
  send({ type: 'save', slot: 0 })
  return slot.save! as Save
}

// 1回のtickで進める最大日数。「最高速」は8日ごとの時間確認で区切る。
type Width = 1 | 7 | 44 | '最高速'
function tick(days: number, fastest = false) {
  // 速度変更の時点では時計が動かず、1日も進まない。
  if (fastest) {
    perCall = 30
    send({ type: 'speed', speed: 5 })
    perCall = 0
  } else {
    send({ type: 'speed', speed: days > 7 ? 4 : 3 })
    clock += ((days + 0.001) / (days > 7 ? 180 : 30)) * 1000
    timer!()
  }
  send({ type: 'speed', speed: 0 })
  day += days
  deliver()
}
function advance(to: number, width: Width) {
  while (day < to) {
    const left = to - day
    if (width === '最高速') tick(left < 8 ? 1 : 8, left >= 8)
    else tick(Math.min(left, width))
  }
  const point = save()
  expect(point.world.day).toBe(START_DAY + to)
  return point
}

function play(width: Width, resume: boolean) {
  day = 0
  Object.assign(replies, { sent: 0, inTime: 0 })
  send({ type: 'start', seed: 2026 })
  function stop(to: number) {
    const point = advance(to, width)
    if (resume) send({ type: 'start', seed: 2026, save: point })
  }
  const command = (c: Extract<Request, { type: 'command' }>['command']) =>
    send({ type: 'command', command: c })
  stop(29)
  command({ kind: 'migration', target: 'b0' })
  stop(30)
  command({ kind: 'accident', target: 'b1' })
  command({ kind: 'discovery', target: 'b1', resource: 'food' })
  stop(50)
  // 44日の幅では、60日と90日の決算を1回のtickで続けて処理する。
  stop(94)
  command({ kind: 'insight', target: 'f0', tech: 'life' })
  const { fraction, ...end } = advance(125, width)
  // 端数の繰越は分割回数で変わる。世界に影響する日数だけを揃える。
  expect(fraction).toBeLessThan(1)
  return { ...end, replies: { ...replies } }
}

it('reaches the same world and random state at any number of days per tick', () => {
  const reference = play(1, false)
  expect(reference.world.commands.map((c) => [c.kind, c.day! - START_DAY])).toEqual([
    ['migration', 29],
    ['accident', 30],
    ['discovery', 30],
    ['insight', 94],
  ])
  expect(reference.closings).toHaveLength(4)
  // 1日ずつなら全要求の返信が決算前に届く。
  expect(reference.replies).toEqual({ sent: 4, inTime: 4 })
  for (const width of [7, 44, '最高速'] as const) {
    const other = play(width, true)
    expect(other.world.rngState, String(width)).toBe(reference.world.rngState)
    expect(other.closings).toEqual(reference.closings)
    expect(other.series).toEqual(reference.series)
    expect(JSON.stringify(other.world) === JSON.stringify(reference.world)).toBe(true)
    // 幅が広いと返信が決算に間に合わず、同期計算へ切り替わる経路も通る。
    if (width === 44) expect(other.replies.inTime).toBeLessThan(other.replies.sent)
  }
}, 120_000)
