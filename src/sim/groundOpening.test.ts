import { expect, it } from 'vitest'
import { groundMarket } from './ground'
import { coldWorld, relationKey } from './index'
import { processRecipe, products } from './products'

const row = () => Array<number>(products.length).fill(0)

for (const damage of [0, 0.8, 1])
  it(
    'opens the same surface market with terminal damage ' + damage,
    () => {
      const w = coldWorld(2026)
      const seller = w.bases.b0,
        buyer = w.bases.b1
      w.relations[relationKey(seller.ownerId, buyer.ownerId)] = 100
      for (const b of Object.values(w.bases)) {
        if (b !== seller && b !== buyer) {
          b.blockade = 'test'
          continue
        }
        b.merchants = 100000
        b.damage = b === buyer ? damage : 0
        b.maintenancePaid = 1
        b.stock.food = b === buyer ? 0 : b.reserves.food
        const p = (b.plant = {
          price: row(),
          target: row(),
          stock: row(),
          inputs: row(),
          made: row(),
          used: row(),
          welfare: 1,
          productionCost: row(),
        })
        p.price[3] = b === buyer ? 100 : 1
        p.target[3] = p.used[3] = 100
        p.stock[3] = b.stock.food
        for (const [i, units] of processRecipe(b, 15)) {
          if (i < 5 || !(units > 0)) continue
          p.inputs[i] = p.used[i] = 20
          p.price[i] = b === buyer ? 100 : 5
          p.target[i] = 100
          p.stock[i] = b === buyer ? 0 : 25
        }
        p.made[15] = 1
        p.price[15] = 10000
        p.productionCost[15] = 10
      }
      const pending = new Map<string, Float64Array>()
      groundMarket(w, [], pending, new Map())
      const load = w.ground!.transit[0]
      if (damage === 1) {
        expect(load.arrive - w.day).toBe(130)
        expect(pending.get(buyer.id)![load.items[0].item]).toBeGreaterThan(0)
      } else if (damage === 0) {
        expect(w.ground!.transit).toHaveLength(0)
        expect(w.unposted!.length).toBeGreaterThan(0)
      }
    },
  )
