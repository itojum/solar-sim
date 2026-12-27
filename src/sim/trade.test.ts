import { expect, it } from 'vitest'
import { empty } from './core'
import { addShip, withShipIds } from './shipIds'
import { exposure, resourceBook } from './trade'
import type { Base, Ship, World } from './types'

it('counts each new dispatch once against the next renewal’s room and credit', () => {
  const w = { ships: {} } as World
  const origin = { ownerId: 'seller' } as Base
  const target = { id: 'port' } as Base
  const send = (id: string, food: number, fields: object) =>
    addShip(w, {
      id,
      ownerId: origin.ownerId,
      targetId: target.id,
      cargo: { ...empty(), food },
      ...fields,
    } as Ship)
  send('removed', 50, {})
  withShipIds(w, () => {
    delete w.ships.removed
    const book = resourceBook()
    const check = (pending: number, locked: number) => {
      const read = () => exposure(w, origin, target, 'food', book)
      expect(read()).toEqual({ pending, locked })
      expect(read()).toEqual(exposure(w, origin, target, 'food'))
    }
    send('passengers', 9, { travel: {} })
    send('other', 2, { ownerId: 'another', quote: { cost: 100 } })
    check(2, 0)
    send('first', 8, { quote: { cost: 20 } })
    check(10, 20)
    send('product', 0, {
      contract: { cost: 11, quantity: 90 },
      quote: { cost: 99 },
      parcels: [{ contract: { cost: 7 } }],
    })
    send('reposition', 0, { targetId: 'elsewhere', quote: { cost: 2 } })
    check(10, 40)
    expect(book.read).toBe(6)
  })
})
