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
  private stopped = false

  constructor(worker?: Worker) {
    if (!worker) return
    this.worker = worker
    worker.onmessage = ({ data }: MessageEvent<MonthlyPacket>) => {
      if (this.stopped || !this.pending || data.seq !== this.pending) return
      this.pending = 0
      // A late page has already been discarded at the closing.
      if (!this.books.busy) return
      this.books.complete(data.page)
    }
    worker.onerror = worker.onmessageerror = () => this.stop()
  }

  stop() {
    this.stopped = true
    this.worker?.terminate()
  }

  advance(slot: number, step: () => void) {
    if (!this.stopped && slot === 0 && this.books.current.packet.count) {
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
    if (slot !== 29 || this.stopped) return step()
    if (this.books.busy) this.books = new RegionalBooks(this.books.ledger)
    // If a worker has not replied for a whole extra month, avoid appending
    // another closing to the same write page.
    else if (this.pending) {
      this.stop()
      return step()
    }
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
    return undefined
  }
}
