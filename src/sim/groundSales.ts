import { engine } from '../wasm/engine'
import type { Request, Quote, Supply } from './ground'
import { exportLimit } from './exportFunds'
import { exportable } from './regionalPolicy'
import { pantry } from './spoilage'
import { stock } from './portQuotes'
import { products } from './products'
import { resources } from './core'
import { approvedRoom, reopeningRoom } from './importFunds'
import { externalOffer } from './externalCredit'
import type { World } from './types'

const columns = 41,
  width = 16
export class GroundSales {
  private w: World
  private planned = new Map<Request, Map<Supply, number>>()
  private inputs: number[] = []
  private outputs: Float64Array = new Float64Array(0)
  private row: number[] = []
  constructor(w: World) {
    this.w = w
  }

  private append(
    data: number[],
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    manual: boolean,
    contract: boolean,
    limit: number,
    settlement: number,
  ) {
    const seller = supply.depot,
      buyer = order.depot
    const from = seller.b,
      to = buyer.b,
      p = from.plant
    const r = resources[i]
    const relief =
      buyer.closed &&
      manual &&
      to.kind === 'city' &&
      to.damage >= 0.65 &&
      i < 5 &&
      !!to.labor?.force
    // Upper bounds let the batch include financing without spending it.
    // Credit is invalidated by every accepted lot, even at another port.
    const upper = Math.min(supply.left, order.left) * q.unit
    let approved = 0,
      offer: ReturnType<typeof externalOffer>
    if (!buyer.closed && buyer.eligible && !((to.merchants ?? 0) > upper)) {
      if (order.fundsAt !== settlement) {
        order.cash = approvedRoom(this.w, to)
        if (!contract) order.fundsAt = settlement
      }
      approved = order.cash
      if (
        q.days <= 30 &&
        !order.resale &&
        upper > approved &&
        from.ownerId !== to.ownerId
      )
        offer = externalOffer(this.w, from, to, i, q.price)
    }
    const protectedInput =
      !contract &&
      supply.use >= q.net &&
      i >= 5 &&
      seller.region.sites.length > 1 &&
      seller.region !== buyer.region
    data.push(
      supply.left,
      order.left,
      order.budget,
      to.merchants ?? 0,
      +buyer.eligible,
      +buyer.closed,
      +contract,
      limit,
      supply.use,
      q.net,
      +(i >= 5 && seller.region.sites.length > 1),
      +(seller.region === buyer.region),
      protectedInput ? seller.region.inventory : 0,
      seller.region.need,
      supply.keep,
      contract ? Infinity : exportable(this.w, from, to, i, Infinity),
      manual ? buyer.manualRoom : buyer.received,
      seller.sent,
      products[i].mass,
      i < 5 ? to.reserves[r] - stock(to, i) : Infinity,
      exportLimit(from, i, q.price),
      order.bid,
      to.plant.price[i],
      q.landed,
      to.plant.used[i],
      +relief,
      relief ? to.balance[r] : 0,
      relief ? (to.maintenance?.[r] ?? 0) : 0,
      relief ? to.stock[r] : 0,
      relief && i === 3 ? pantry(to) : 0,
      buyer.pending?.[i] ?? 0,
      relief ? reopeningRoom(this.w, to) : 0,
      q.unit,
      q.days,
      this.w.day,
      q.freight,
      p.unitCost?.[i] ?? p.price[i],
      p.embeddedFreight?.[i] ?? 0,
      p.price[i],
      approved,
      offer?.limit ?? 0,
    )
    return offer
  }

  // Price linked lots in settlement order together. Shared sellers, merged
  // lots and the manual remainder may change any of these inputs. Compare
  // the current row before using a proposal and requote only changed rows.
  prepare(
    i: number,
    quotes: Quote[],
    count: number,
    manual: (d: Request['depot'], i: number) => boolean,
    settlement: number,
  ) {
    this.planned.clear()
    this.inputs.length = 0
    let n = 0
    for (let j = 0; j < count; j++) {
      const q = quotes[j]
      for (
        let order: Request | undefined = q.order;
        order;
        order = order.nextLot
      ) {
        if (!(order.left > 0)) continue
        const offers = new Map<Supply, number>()
        this.planned.set(order, offers)
        for (
          let supply: Supply | undefined = q.supply;
          supply;
          supply = supply.nextLot
        ) {
          if (
            !(supply.left > 0) ||
            order.depot === supply.depot ||
            supply.depot.b.id === order.resale?.outlet
          )
            continue
          offers.set(supply, n++)
          this.append(
            this.inputs,
            i,
            q,
            supply,
            order,
            manual(order.depot, i),
            !!q.agreement,
            q.agreement?.quantity ?? Infinity,
            settlement,
          )
        }
      }
    }
    if (!n) return
    // Another sale may reuse the same ledger for working capital.
    this.outputs = engine!
      .world!.ledger(65, n * (width + columns), (data) =>
        data.set(this.inputs, width * n),
      )
      .slice(0, width * n)
  }

  quote(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    manual: boolean,
    contract: boolean,
    limit: number,
    settlement: number,
  ) {
    const data = this.row
    data.length = 0
    const offer = this.append(
      data,
      i,
      q,
      supply,
      order,
      manual,
      contract,
      limit,
      settlement,
    )
    const j = this.planned.get(order)?.get(supply)
    const result =
      j !== undefined &&
      data.every((v, k) => v === this.inputs[j * columns + k])
        ? this.outputs.subarray(j * width, (j + 1) * width)
        : engine!.world!.run(63, data, width).slice()
    return { result, offer: result[15] ? offer : undefined }
  }
}
