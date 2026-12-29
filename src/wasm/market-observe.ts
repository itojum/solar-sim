// Reference balances never enter the replay input. Only changes caused by
// other simulation systems between consecutive local settlements are sent.
import type { Base, Business, World } from '../sim/types'
import type { Plant } from '../sim/accounts'

const zero = (n: number) => Array<number>(n).fill(0)
const firms = 128
export function observe(b: Base, w: World) {
  const p = b.plant!
  const ids = new Map<Business, number>()
  const balances = zero(firms)
  function index(shop: Business) {
    let i = ids.get(shop)
    if (i === undefined) {
      i = ids.size
      if (i >= firms) throw Error('単独市場の事業者数が試験上限を超えました')
      ids.set(shop, i)
    }
    return i
  }
  for (const shop of Object.values(b.businesses ?? {}))
    if (shop) balances[index(shop)] = shop.reserves
  let savings = b.households?.groups.map((g) => g.savings) ?? zero(4)
  let treasury = w.factions[b.ownerId].budget?.reserves ?? 0
  const opening = [
    ...p.price,
    ...(p.freight ?? zero(40)),
    ...(p.useTrend ?? zero(40)),
    ...savings,
    ...zero(4),
    treasury,
    ...zero(7),
    ...balances,
  ]
  let market: number[] = [],
    home: number[] = [],
    government: number[] = [],
    tickets: number[] = []
  let receipt: number[] = [],
    spent = zero(4)
  let civil = 0,
    defense = 0
  let active = false
  const touched = new Set<Business>()
  const hooks = {
    open(site: Base, rivals: number) {
      if (site !== b) return
      active = true
      touched.clear()
      market = [
        ...(p.netback ?? zero(40)),
        ...(p.freight ?? zero(40)).slice(0, 5),
        rivals,
        p.robotBid ?? -1,
        b.households?.basics ?? 0,
        Number(!!b.cycles),
      ]
      home = []
      government = []
      tickets = []
      spent = zero(4)
    },
    bill(site: Base, shop: Business, kind: number, bid: number, loan: number) {
      if (site !== b || !active) return
      const i = index(shop)
      tickets.push(
        i,
        kind,
        bid,
        loan,
        touched.has(shop) ? 0 : shop.reserves - balances[i],
      )
      touched.add(shop)
    },
    sold(site: Base) {
      if (site !== b) return
      active = false
      for (const shop of touched) balances[index(shop)] = shop.reserves
      civil = p.warrant?.civil ?? 0
      defense = p.warrant?.delivered ?? 0
      receipt = [
        ...p.price,
        ...(p.freight ?? zero(40)),
        ...(p.useTrend ?? zero(40)),
        p.household ?? 0,
        p.essentialPaid ?? 0,
        civil,
        defense,
        p.privateOrders ?? 0,
        p.nutrientBill ?? 0,
        b.households?.durableBought ?? 0,
      ]
    },
    home(site: Base, net: number, service: number, tax: number) {
      if (site !== b) return
      const h = b.households!
      home = [
        1,
        net,
        service,
        tax,
        b.dividends ?? 0,
        b.serviceDemand ?? 0,
        b.population,
        h.durableOrder ?? 0,
      ]
      h.groups.forEach((g, i) =>
        home.push(
          g.savings - savings[i],
          g.population,
          g.essential,
          g.optional,
          g.durableOrder ?? 0,
          g.serviceOrder ?? 0,
        ),
      )
    },
    paid(site: Base) {
      if (site !== b) return
      savings = b.households!.groups.map((g) => g.savings)
      spent = b.households!.groups.map((g) => g.spent)
    },
    warrant(plant: Plant, a: NonNullable<Plant['warrant']>, cash: number) {
      if (plant === p)
        government = [
          1,
          cash - treasury,
          (a.civil ?? 0) - civil,
          (a.delivered ?? 0) - defense,
        ]
    },
    released(plant: Plant, cash: number) {
      if (plant === p) treasury = cash
    },
  }
  return {
    opening,
    hooks,
    finish() {
      if (market.length !== 49 || receipt.length !== 127 || active)
        throw Error('販売の記録が不完全です')
      const result = {
        input: new Float64Array([
          ...market,
          ...(home.length ? home : zero(32)),
          ...(government.length ? government : zero(4)),
        ]),
        tickets: new Float64Array(tickets),
        expected: [
          ...receipt.slice(0, 120),
          ...savings,
          ...spent,
          treasury,
          ...receipt.slice(120),
          ...balances,
        ],
      }
      market = []
      receipt = []
      return result
    },
  }
}
type Hooks = ReturnType<typeof observe>['hooks']
export const probe: Partial<Hooks> = {}
