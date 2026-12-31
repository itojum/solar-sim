import { orderNumber } from './loanLedger'
import {
  appendTransfer,
  currentTransfer,
  GroundTransfer,
} from './groundTransfers'
import { engine } from '../wasm/engine'
import type { Region, Request, Quote, Supply } from './ground'
import { released } from './resale'
import { exportLimit } from './exportFunds'
import { exportable } from './regionalPolicy'
import { pantry } from './spoilage'
import { stock } from './portQuotes'
import { products } from './products'
import { resources } from './core'
import { merchantLoan } from './credit'
import {
  groundInput,
  currentGroundTerms,
  portWords,
  type GroundFunding,
} from './shippingCreditWasm'
import { reopeningRoom } from './importFunds'
import { appendOffer, readOffer } from './externalCredit'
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
  private posts: number[] = []
  // Six-word links only. Each invoice still owns its Wasm output area.
  private funds: number[] = []
  private fundWords = 0
  private banks = new Map<string, number>()
  private offers: number[] = []
  private offerOffsets: number[] = []
  private quoted: ReturnType<typeof readOffer>[] = []
  private retryFunds: number[] = []
  private retryOffers: number[] = []
  private creditOffsets: number[] = []
  private funding: GroundFunding[] = []
  private openings = new Map<Request['depot'], number>()
  private retryOpening?: number[]
  private positions: number[] = []
  private postStart = 0
  private versions = new Map<Supply, number>()
  private replacement: number[] = []
  private retryOutput = new Float64Array(0)
  commit(supply: Supply, transfer: GroundTransfer) {
    // Never consume a speculative next owner account after a declined sale.
    // An exceptional payment used an independent snapshot.
    this.refresh()
    this.versions.set(
      supply,
      transfer.row.buffer !== this.outputs.buffer ? -1 : transfer.row[18],
    )
  }
  private copyInvoice(row: Float64Array) {
    this.invoice.set(row)
    return this.invoice
  }
  private region(r: Region) {
    let id = this.regions.get(r)
    if (id === undefined) this.regions.set(r, (id = this.regions.size))
    return id
  }
  private inputs: number[] = []
  private outputs: Float64Array = new Float64Array(0)
  private planOffset = 0
  private planWords = 0
  private invoice = new Float64Array(width)
  release() {
    engine!.world!.releaseGround()
    this.planWords = 0
  }
  private refresh() {
    if (this.planWords && !this.outputs.byteLength)
      this.outputs = new Float64Array(
        engine!.world!.utilities.memory.buffer,
        this.planOffset,
        this.planWords,
      )
  }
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
    credit = this.retryFunds,
    index = 0,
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
    const upper = Math.min(supply.columns.left[supply.id], order.columns.left[order.id]) * q.columns.unit[q.id]
    const initial = credit === this.funds
    if (!buyer.closed && buyer.eligible && !((to.merchants ?? 0) > upper)) {
      const first = initial ? this.openings.get(buyer) : undefined
      const opening =
        first === undefined
          ? groundInput(this.w, to)
          : this.funding[first].opening
      if (initial) {
        const at = this.fundWords
        const previous = this.banks.get(to.ownerId)
        const priorBuyer = this.buyers.get(order)
        const prior =
          priorBuyer === undefined ? undefined : this.creditOffsets[priorBuyer]
        // The immutable opening can be shared even after a cash-only
        // invoice breaks the chain of predicted borrower balances.
        if (first === undefined) this.openings.set(buyer, index)
        credit.push(
          index,
          previous ?? -1,
          prior === undefined ? 0 : -1 - prior,
          -1,
          first === undefined ? -1 : this.creditOffsets[first],
          opening.length,
        )
        this.banks.set(to.ownerId, at)
        this.creditOffsets[index] = at
        this.funding[index] = { opening }
        this.fundWords += 6 + opening.length + (prior === undefined ? 0 : 4)
      } else {
        this.retryOpening = opening
        credit.push(index, -1, 0, 0, 0, 0)
        for (const word of opening) credit.push(word)
      }
      if (
        q.days <= 30 &&
        !order.resale &&
        upper > 0 &&
        from.ownerId !== to.ownerId
      ) {
        const offers = initial ? this.offers : this.retryOffers
        if (initial) this.offerOffsets[index] = offers.length
        appendOffer(offers, this.w, from, to, i, q.columns.price[q.id], index)
      }
    }
    const protectedInput =
      !contract &&
      supply.use >= q.columns.net[q.id] &&
      i >= 5 &&
      seller.region.sites.length > 1 &&
      seller.region !== buyer.region
    data.push(
      supply.columns.left[supply.id],
      order.columns.left[order.id],
      order.columns.budget[order.id],
      to.merchants ?? 0,
      +buyer.eligible,
      +buyer.closed,
      +contract,
      limit,
      supply.use,
      q.columns.net[q.id],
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
      exportLimit(from, i, q.columns.price[q.id]),
      order.bid,
      to.plant.price[i],
      q.columns.landed[q.id],
      to.plant.used[i],
      +relief,
      relief ? to.balance[r] : 0,
      relief ? (to.maintenance?.[r] ?? 0) : 0,
      relief ? to.stock[r] : 0,
      relief && i === 3 ? pantry(to) : 0,
      buyer.pending?.[i] ?? 0,
      relief ? reopeningRoom(this.w, to) : 0,
      q.columns.unit[q.id],
      q.days,
      this.w.day,
      q.freight,
      p.unitCost?.[i] ?? p.price[i],
      p.embeddedFreight?.[i] ?? 0,
      p.price[i],
      0,
      0,
    )
  }

  // Price linked lots in settlement order together. Shared sellers, merged
  // lots and the manual remainder may change any of these inputs. Compare
  // the current row before using a proposal and requote only changed rows.
  prepare(
    i: number,
    quotes: Quote[],
    count: number,
    manual: (d: Request['depot'], i: number) => boolean,
    _settlement: number,
  ) {
    this.release()
    this.plans.clear()
    this.banks.clear()
    this.openings.clear()
    this.fundWords = 0
    this.funding.length = this.quoted.length = 0
    this.offerOffsets.length =
      this.offers.length =
      this.funds.length =
      this.creditOffsets.length =
        0
    this.versions.clear()
    this.posts.length = this.positions.length = 0
    this.buyers.clear()
    this.sellers.clear()
    this.regions.clear()
    this.requests.length = this.supplies.length = 0
    this.inputs.length = 0
    let n = 0
    for (let j = 0; j < count; j++) {
      const q = quotes[j]
      if (!q.columns.price[q.id]) continue
      this.plans.set(q, n)
      for (
        let order: Request | undefined = q.order;
        order;
        order = order.nextLot
      ) {
        if (!(order.columns.left[order.id] > 0)) continue
        for (
          let supply: Supply | undefined = q.supply;
          supply;
          supply = supply.nextLot
        ) {
          if (
            !(supply.columns.left[supply.id] > 0) ||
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
            orderNumber(q.agreement, 'quantity') ?? Infinity,
            this.funds,
            n,
          )
          const seller = supply.depot,
            buyer = order.depot
          const from = seller.b
          if (!supply.checked || !q.agreement) {
            this.inputs[n * stride] = Math.min(
              supply.columns.left[supply.id],
              released(this.w, from, i, stock(from, i)),
            )
          }
          const prior = this.sellers.get(supply)
          this.positions.push(
            appendTransfer(
              this.posts,
              i,
              q,
              supply,
              prior === undefined ? -1 : this.positions[prior],
            ),
          )
          this.inputs.push(
            prior ?? -1,
            this.buyers.get(order) ?? -1,
            this.region(seller.region),
            this.region(buyer.region),
            q.columns.price[q.id],
            q.duty,
            +(
              !q.agreement &&
              supply.use >= q.columns.net[q.id] &&
              i >= 5 &&
              seller.region.sites.length > 1 &&
              seller.region !== buyer.region
            ),
            stock(buyer.b, i),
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
    const start = 2 + this.regions.size
    this.offset = width * n
    this.postStart = n * (width + stride)
    // A negative prefix introduces optional external-credit offers. All
    // results following it retain the ordinary invoice and posting offsets.
    const prefix = this.offers.length ? 1 + this.offers.length : 0
    const plan = engine!.world!.ledger(
      158,
      prefix + 1 + this.fundWords + start + this.postStart + this.posts.length,
      (buffer) => {
        if (prefix) {
          buffer[0] = -this.offers.length
          buffer.set(this.offers, 1)
        }
        const all = buffer.subarray(prefix)
        all[0] = this.fundWords
        for (let k = 0; k < this.funds.length; k += 6) {
          const j = this.funds[k]
          const at = 1 + this.creditOffsets[j]
          for (let h = 0; h < 6; h++) all[at + h] = this.funds[k + h]
          if (this.funds[k + 4] !== -1) continue
          const opening = this.funding[j].opening
          const base = at + 6
          // Invoices may encounter a new loan or maturity between two
          // registrations. Resolve each account independently; an absent
          // address leaves only that part of the snapshot inline.
          const state = engine!.world!.state
          const buyer = this.requests[j].depot.b
          const bank = this.w.factions[buyer.ownerId].bank
          const loan = bank && merchantLoan(bank, buyer.id)
          const firstBank = this.funds[k + 1] === -1
          const bankAt = firstBank ? state.account(bank) : 0
          const portAt = state.account(buyer)
          const loanAt = state.account(loan)
          const officeAt = state.account(buyer.businesses?.商社)
          all[base + 34] = bankAt
          all[base + 35] = portAt
          all[base + 36] = loanAt
          all[base + 37] = officeAt
          if (firstBank) {
            if (!bankAt) {
              for (let h = 0; h < 6; h++) all[base + h] = opening[h]
              all[base + 15] = opening[15]
            }
            all[base + 12] = opening[12]
            for (let h = 17; h < 20; h++) all[base + h] = opening[h]
          }
          if (!loanAt) {
            for (let h = 6; h <= 8; h++) all[base + h] = opening[h]
            all[base + 16] = opening[16]
          } else all[base + 6] = +!!loan?.imports?.[0]?.late
          for (let h = 9; h < 12; h++) all[base + h] = opening[h]
          all[base + 13] = opening[13]
          all[base + 14] = opening[14]
          if (!portAt) all[base + 20] = opening[20]
          if (!officeAt)
            for (let h = 21; h < 24; h++) all[base + h] = opening[h]
          for (let h = 24; h < 34; h++) all[base + h] = opening[h]
          for (let h = portWords; h < opening.length; h += 2) {
            const drawAt = state.account(loan?.imports?.[(h - portWords) / 2])
            if (drawAt) {
              all[base + h] = -drawAt
              all[base + h + 1] = NaN
            } else {
              all[base + h] = opening[h]
              all[base + h + 1] = opening[h + 1]
            }
          }
        }
        const data = all.subarray(1 + this.fundWords)
        data[0] = start + this.postStart - 1
        data[1] = this.regions.size
        for (const [r, id] of this.regions) data[2 + id] = r.inventory
        data.set(this.inputs, start + this.offset)
        data.set(this.posts, start + this.postStart)
      },
    )
    // Reconstruct the opening just before each quote. The live check
    // compares every maturity before trusting the predicted reservation.
    let link = 0
    for (let j = 0; j < n; j++) {
      const at = this.creditOffsets[j]
      if (at !== undefined) {
        const port = prefix + 7 + at
        const prev = this.funds[link + 1]
        const linked = this.funds[link + 2] < 0
        link += 6
        const original = this.funding[j].opening
        if (prev >= 0) {
          const k = prefix + 3 + prev
          if (
            linked ||
            original[0] !== plan[k] ||
            original[4] !== plan[k + 1] ||
            original[15] !== plan[k + 2] ||
            original[17] !== plan[k + 3]
          ) {
            const next = linked
              ? original.slice(0, portWords)
              : original.slice()
            next[0] = plan[k]
            next[4] = plan[k + 1]
            next[15] = plan[k + 2]
            next[17] = plan[k + 3]
            if (linked) {
              // One extra maturity pair, then opening cash and reserves.
              const extra = port + original.length + 2
              next[7] = plan[port + 7]
              next[8] = plan[port + 8]
              next[16] = plan[port + 16]
              next[20] = plan[extra]
              next[21] = plan[extra + 1]
              next[28] = plan[port + 28]
              for (let k = 0; k < 2 * next[28]; k++)
                next.push(plan[port + portWords + k])
              this.inputs[j * stride + 3] = next[20]
            }
            this.funding[j].opening = next
          }
        }
        if (plan[port + 37])
          this.funding[j].reservation = plan.slice(port, port + portWords)
      }
      const external = this.offerOffsets[j]
      if (external !== undefined) this.quoted[j] = readOffer(plan, external + 3)
    }
    const skip = prefix + 1 + this.fundWords + start
    engine!.world!.holdGround(plan)
    this.outputs = plan.subarray(skip)
    this.planWords = this.outputs.length
    this.planOffset = this.outputs.byteOffset
  }

  // In a linked round the quote, tariff, commodity, route and terminal
  // mode are fixed. Check just the balances that earlier postings can
  // change. Closed desks and binding credit require the full live row.
  private unchanged(
    pos: number,
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    manual: boolean,
    contract: boolean,
    limit: number,
    funding?: GroundFunding,
  ) {
    const x = this.outputs,
      seller = supply.depot,
      buyer = order.depot
    const from = seller.b,
      to = buyer.b,
      p = from.plant
    const threshold = x[pos + stride - 1]
    if (
      buyer.closed ||
      threshold < 0 ||
      x[pos] !== supply.columns.left[supply.id] ||
      x[pos + 1] !== order.columns.left[order.id] ||
      x[pos + 2] !== order.columns.budget[order.id] ||
      x[pos + 3] !== (to.merchants ?? 0) ||
      x[pos + 7] !== limit ||
      x[pos + 16] !== (manual ? buyer.manualRoom : buyer.received) ||
      x[pos + 17] !== seller.sent ||
      (i < 5 && x[pos + 19] !== to.reserves[resources[i]] - stock(to, i)) ||
      x[pos + 20] !== exportLimit(from, i, q.columns.price[q.id]) ||
      x[pos + 36] !== (p.unitCost?.[i] ?? p.price[i]) ||
      x[pos + 37] !== (p.embeddedFreight?.[i] ?? 0)
    )
      return false
    if (!contract) {
      if (x[pos + 47] && x[pos + 12] !== seller.region.inventory) return false
      const policy = exportable(this.w, from, to, i, Infinity)
      // A limit above the entire lot cannot alter the accepted quantity.
      if (
        policy !== x[pos + 15] &&
        (policy < supply.columns.left[supply.id] || x[pos + 15] < supply.columns.left[supply.id])
      )
        return false
    }
    if (threshold === 0) return true
    if (
      funding &&
      // Earlier linked invoices may already have spent this opening cash.
      this.inputs[pos - this.offset + 3] === x[pos + 3] &&
      currentGroundTerms(this.w, to, funding.opening)
    )
      return x[pos + 39] > threshold
    return false
  }
  quote(
    i: number,
    q: Quote,
    supply: Supply,
    order: Request,
    manual: boolean,
    contract: boolean,
    limit: number,
    _settlement: number,
  ) {
    this.refresh()
    const data = this.row
    data.length = 0
    this.retryFunds.length = this.retryOffers.length = 0
    this.retryOpening = undefined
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
        const funding = this.funding[j]
        let valid = this.unchanged(
          pos,
          i,
          q,
          supply,
          order,
          manual,
          contract,
          limit,
          funding,
        )
        const external = this.offerOffsets[j]
        if (!valid) {
          this.append(data, i, q, supply, order, manual, contract, limit)
          // Compare all raw funding and offer inputs, including the whole
          // maturity book. An unchanged binding limit can reuse the original
          // quote without a separate trip for credit or a bank reservation.
          valid =
            data.every(
              (v, k) => k >= columns - 2 || v === this.outputs[pos + k],
            ) &&
            (funding
              ? this.inputs[pos - this.offset + 3] === this.outputs[pos + 3] &&
                this.retryFunds.length === 6 + funding.opening.length &&
                funding.opening.every((v, k) => this.retryFunds[k + 6] === v)
              : !this.retryFunds.length) &&
            (external !== undefined
              ? this.retryOffers.length > 0 &&
                this.retryOffers.every(
                  (v, k) => !k || this.offers[external + k] === v,
                )
              : !this.retryOffers.length)
        }
        if (valid) {
          const result = this.outputs.subarray(j * width, (j + 1) * width)
          const at = this.postStart + this.positions[j]
          if (
            !result[0] ||
            currentTransfer(
              this.outputs,
              at,
              supply.depot.b,
              order.depot.b,
              i,
              this.versions.get(supply) ?? 0,
              this.postStart,
            )
          )
            return {
              // Nested funding may grow memory before dispatch. Only an
              // accepted invoice needs a stable view across that call.
              result: result[0] ? this.copyInvoice(result) : result,
              funding,
              offer: result[15] ? this.quoted[j] : undefined,
              transfer: new GroundTransfer(
                this.outputs.subarray(at),
                engine!.world!.utilities.memory,
              ),
            }
        }
      }
    }
    // An external funding event, changed grade or manual remainder can
    // invalidate a planned sale. Use the same posting code with live balances.
    if (!data.length)
      this.append(data, i, q, supply, order, manual, contract, limit)
    const post = this.replacement
    post.length = 0
    appendTransfer(post, i, q, supply)
    const start = 3 + width + stride
    data.push(
      -1,
      -1,
      0,
      0,
      q.columns.price[q.id],
      q.duty,
      0,
      stock(order.depot.b, i),
      Infinity,
      0,
    )
    const funds = this.retryFunds,
      offers = this.retryOffers
    const prefix = offers.length ? 1 + offers.length : 0
    const offset = prefix + 1 + funds.length
    const updated = engine!.world!.ledger(
      158,
      offset + start + post.length,
      (all) => {
        if (prefix) {
          all[0] = -offers.length
          all.set(offers, 1)
        }
        all[prefix] = funds.length
        all.set(funds, prefix + 1)
        const values = all.subarray(offset)
        values[0] = start - 1
        values[1] = 1
        values[2] = 0
        values.set(data, 3 + width)
        values.set(post, start)
      },
    )
    // A replacement is consumed synchronously before the next quote. Retain
    // only its invoice, accepted purchase and transfer across later ledgers.
    const invoice = updated.subarray(offset + 3, offset + 3 + width)
    const accepted = invoice[0] === 1
    const reserved = this.retryOpening && updated[prefix + 7 + 37]
    const posting = width + (reserved ? portWords : 0)
    const words = posting + (accepted ? post.length : 0)
    if (this.retryOutput.length < words)
      this.retryOutput = new Float64Array(2 * words)
    const saved = this.retryOutput
    saved.set(invoice)
    if (reserved)
      saved.set(updated.subarray(prefix + 7, prefix + 7 + portWords), width)
    if (accepted) saved.set(updated.subarray(offset + start), posting)
    return {
      result: saved.subarray(0, width),
      funding: reserved
        ? {
            opening: this.retryOpening!,
            reservation: saved.subarray(width, posting),
          }
        : undefined,
      offer: invoice[15] && prefix ? readOffer(updated, 3) : undefined,
      transfer: new GroundTransfer(saved.subarray(posting, words)),
    }
  }
}
