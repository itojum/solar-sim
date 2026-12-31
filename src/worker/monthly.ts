import {
  RegionalBooks,
  closeRegions,
  transfers,
  withRegionalBooks,
  type RegionPacket,
} from '../sim/regionalBooks'

export type MonthlyPacket = { seq: number; page: RegionPacket }
export { transfers }
// One outstanding request at most. Never wait on the browser event loop:
// if all 30 days fit into one tick, use the original computation.
export class Monthly {
  private worker?: Worker
  private books = new RegionalBooks()
  private seq = 0
  private pending = 0

  constructor(worker?: Worker) {
    if (!worker) return
    this.worker = worker
    worker.onmessage = ({ data }: MessageEvent<MonthlyPacket>) => {
      if (this.worker !== worker || !this.pending || data.seq !== this.pending) return
      this.pending = 0
      // A late page has already been discarded at the closing.
      if (!this.books.busy) return
      this.books.complete(data.page)
    }
    worker.onerror = worker.onmessageerror = (event: Event) => {
      event.preventDefault()
      this.stop()
    }
  }

  stop() {
    this.worker?.terminate()
    this.worker = undefined
    this.pending = 0
    // Transferred pages may be detached. Keep the canonical ledger, and
    // recompute any missing totals from its rows at the next closing.
    if (this.books.busy) this.books = new RegionalBooks(this.books.ledger)
  }

  advance(slot: number, step: () => void) {
    if (slot === 0 && (this.books.current.packet.branches || this.books.current.skills)) {
      // A discarded request can still occupy the port at the next opening.
      // Commit the new rows exactly once even if we cannot dispatch. Otherwise
      // a rebuilt list could reserve the same unbound shop a second time.
      if (this.pending) {
        this.books.skipOpening()
        return step()
      }
      const page = this.books.begin()
      if (!this.worker) {
        closeRegions(page)
        this.books.complete(page)
      } else {
        try {
          this.pending = ++this.seq
          this.worker.postMessage({ seq: this.seq, page }, transfers(page))
        } catch {
          this.stop()
        }
      }
    }
    if (slot !== 29) return step()
    if (this.books.busy) this.books = new RegionalBooks(this.books.ledger)
    // skipOpening already committed the previous closing. Continue locally.
    else if (this.pending) this.stop()
    withRegionalBooks(this.books, step)
  }
}

export function startMonthly() {
  try {
    return new Monthly(
      new Worker(new URL('./monthlyTask.ts', import.meta.url), {
        type: 'module',
        name: 'regional-close',
      }),
    )
  } catch {
    return new Monthly()
  }
}
