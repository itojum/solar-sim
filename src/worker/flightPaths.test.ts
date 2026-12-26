import { expect, it } from 'vitest'
import type { Knot } from '../orbit/lowThrust'
import type { World } from '../sim'
import { pathReceiver, pathSender } from './flightPaths'

const path = (x: number): Knot[] => [
  { t: 0, p: [x, 0, 0], v: [0, 1, 0] },
  { t: 9, p: [0, x, 0], v: [1, 0, 0] },
]
const ship = (id: string, samples?: Knot[]) =>
  ({
    id,
    route: {
      from: 'earth',
      to: 'mars',
      cruise: samples && { level: 2, samples },
    },
  }) as unknown as World['ships'][string]

it('sends the points of a cruise once and restores the same ships', () => {
  const send = pathSender(),
    receive = pathReceiver()
  const shared = path(1)
  const fresh: number[] = []
  const pass = (ships: World['ships'], reset = false) => {
    const before = structuredClone(ships)
    const message = structuredClone(send(ships, reset))
    fresh.push(message.paths.fresh.length)
    expect(receive(message.ships, message.paths, reset)).toEqual(ships)
    expect(ships).toEqual(before)
  }
  const a = ship('a', shared),
    b = ship('b', shared),
    c = ship('c', path(2)),
    d = ship('d')
  pass({ a, d }, true)
  pass({ a, b, d })
  pass({ b, c, d })
  pass({ c })
  pass({ a, c })
  pass({ a, c }, true)
  pass({ d: { id: 'd' } as typeof d })
  expect(fresh).toEqual([1, 0, 1, 0, 1, 2, 0])
})
