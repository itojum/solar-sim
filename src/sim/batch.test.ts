import { expect, it } from 'vitest'
import { createWorld, step, type World } from './index'

// 協定、関税、戦争、独立など、国家の意思決定による出来事を比べる。独立で国家数が
// 変わるのは数十年後なので、そこまでは待たない。独立や戦争が長期に起きるかどうかは
// `npm run simulate` の `missing` で確かめる。
const political = [
  'diplomacy',
  'war',
  'blockade',
  'capture',
  'peace',
  'independence',
]
const history = (w: World) =>
  w.chronicle
    .filter((e) => political.includes(e.kind))
    .map((e) => `${e.day} ${e.kind} ${e.actors} ${e.text}`)

it('gives different seeds different political histories', () => {
  const worlds = [createWorld(0), createWorld(1)]
  for (let day = 0; day < 360; day++) for (const w of worlds) step(w)
  const [a, b] = worlds.map(history)
  expect(a).not.toEqual([])
  expect(b).not.toEqual([])
  expect(a).not.toEqual(b)
})
