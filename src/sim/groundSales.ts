import { engine } from '../wasm/engine'
import type { Region, Request, Quote, Supply } from './ground'
import { released } from './resale'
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
  width = 16,
  stride = columns + 10
export class GroundSales {
  private w: World
  private plans = new Map<Quote, number>()
  private supplies: Supply[] = []
  private requests: Request[] = []
  private sellers = new Map<Supply, number>()
  private buyers = new Map<Request, number>()
  private regions = new Map<Region, number>()
  private offset = 0
  private region(r: Region) {
    let id = this.regions.get(r)
    if (id === undefined) this.regions.set(r, (id = this.regions.size))
    return id
  }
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
    this.plans.clear()
    this.buyers.clear()
    this.sellers.clear()
    this.regions.clear()
    this.requests.length = this.supplies.length = 0
    this.inputs.length = 0
    let n = 0
    for (let j = 0; j < count; j++) {
      const q = quotes[j]
      if (!q.price) continue
      this.plans.set(q, n)
      for (
        let order: Request | undefined = q.order;
        order;
        order = order.nextLot
      ) {
        if (!(order.left > 0)) continue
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
          this.supplies.push(supply)
          this.requests.push(order)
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
          const seller = supply.depot,
            buyer = order.depot
          const from = seller.b
          if (!supply.checked || !q.agreement) {
            this.inputs[n * stride] = Math.min(
              supply.left,
              released(this.w, from, i, stock(from, i)),
            )
          }
          this.inputs.push(
            this.sellers.get(supply) ?? -1,
            this.buyers.get(order) ?? -1,
            this.region(seller.region),
            this.region(buyer.region),
            q.price,
            q.duty,
            +(
              !q.agreement &&
              supply.use >= q.net &&
              i >= 5 &&
              seller.region.sites.length > 1 &&
              seller.region !== buyer.region
            ),
            i < 5 ? stock(buyer.b, i) : 0,
            i < 5 ? buyer.b.reserves[resources[i]] : Infinity,
            0,
          )
          this.sellers.set(supply, n)
          this.buyers.set(order, n++)
        }
      }
    }
    if (!n) return
    // Ground settlement may reuse the shared ledger. Keep both the
    // predictions and the corresponding invoices until the end of the round.
    const start = 1 + this.regions.size
    this.offset = width * n
    const plan = engine!.world!.ledger(
      141,
      start + n * (width + stride),
      (data) => {
        data[0] = this.regions.size
        for (const [r, id] of this.regions) data[1 + id] = r.inventory
        data.set(this.inputs, start + this.offset)
      },
    )
    const words = plan.length - start
    if (this.outputs.length < words) this.outputs = new Float64Array(2 * words)
    this.outputs.set(plan.subarray(start))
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
    let j = this.plans.get(q)
    if (j !== undefined) {
      // Only advance within a quote. A newly priced manual remainder
      // has no prediction and must never consume a later lot's invoice.
      while (
        j < this.requests.length &&
        (this.requests[j] !== order || this.supplies[j] !== supply)
      )
        j++
      if (j < this.requests.length) {
        this.plans.set(q, j + 1)
        const pos = this.offset + j * stride
        let k = 0
        while (k < 39 && data[k] === this.outputs[pos + k]) k++
        // A shared bank may change after an unrelated settlement. Only
        // reuse the invoice if Zig proved the changed limit non-binding.
        const threshold = this.outputs[pos + stride - 1]
        if (
          k === 39 &&
          (threshold === 0 ||
            (threshold > 0 && data[39] > threshold) ||
            (data[39] === this.outputs[pos + 39] &&
              data[40] === this.outputs[pos + 40]))
        ) {
          const result = this.outputs.subarray(j * width, (j + 1) * width)
          return { result, offer: result[15] ? offer : undefined }
        }
      }
    }
    const result = engine!.world!.run(63, data, width).slice()
    return { result, offer: result[15] ? offer : undefined }
  }
}
