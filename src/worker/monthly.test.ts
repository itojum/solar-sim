import { captureSkills } from '../sim/skillSnapshot'
import { calculateSkills, plannedSkill, withSkills } from '../sim/skillPlans'
import { diffuse } from '../sim/households'
import { retrain } from '../sim/labor'
import { captureClosing } from './periods'
import { exportWorld } from '../sim/branchLedger'
import * as branchFacts from '../sim/branchFacts'
import { expect, it, vi } from 'vitest'
import { closeRegions, regionalBooks } from '../sim/regionalBooks'
import type { Branch } from '../sim/firmBranches'
import { type Business } from '../sim/types'
import { createWorld, step } from '../sim'
import { Monthly, startMonthly, transfers, type MonthlyPacket } from './monthly'

function fixture() {
  const queue: MonthlyPacket[] = []
  let stopped = false
  const worker = {
    postMessage(data: MonthlyPacket, transfer: Transferable[]) {
      queue.push(structuredClone(data, { transfer }))
    },
    terminate() {
      stopped = true
    },
  } as Worker
  const monthly = new Monthly(worker)
  function reply() {
    const data = queue.shift()!
    closeRegions(data.page)
    worker.onmessage!(
      new MessageEvent('message', {
        data: structuredClone(data, { transfer: transfers(data.page) }),
      }),
    )
  }
  return { monthly, queue, worker, reply, stopped: () => stopped }
}

it('preserves the entire world and sends only one page per populated month', () => {
  const { monthly, queue, reply } = fixture()
  const world = createWorld(2026)
  const reference = structuredClone(world)
  const local = structuredClone(world)
  const sync = new Monthly()
  let resumedJSON: string | undefined
  for (let day = 0; day < 90; day++) {
    const slot = day % 30
    monthly.advance(slot, () => step(world))
    step(reference)
    sync.advance(slot, () => step(local))
    // A save taken while the worker owns the output page needs only the
    // canonical columns. It must also be usable by a plain TS simulation.
    if (day === 60) {
      const resumed = structuredClone(exportWorld(world))
      for (let d = 61; d < 90; d++) step(resumed)
      resumedJSON = JSON.stringify(resumed)
    }
    if (slot === 28 && day >= 30) {
      expect(queue).toHaveLength(1)
      expect(queue[0].page.count).toBeGreaterThan(0)
      reply()
    }
    if (slot === 29) {
      const saved = JSON.stringify(reference)
      const summary = JSON.stringify(captureClosing(reference))
      expect(JSON.stringify(captureClosing(world)) === summary).toBe(true)
      expect(JSON.stringify(captureClosing(local)) === summary).toBe(true)
      if (day === 89) expect(resumedJSON === saved).toBe(true)
      expect(JSON.stringify(exportWorld(world)) === saved).toBe(true)
      expect(JSON.stringify(exportWorld(local)) === saved).toBe(true)
    }
  }
  expect(queue).toHaveLength(0)
  expect(regionalBooks).toBeUndefined()
}, 30000)

it('reuses unchanged groups and preserves zero and missing sales', () => {
  const { monthly, reply } = fixture()
  const a = { profit: 2 ** 54, losses: 4 } as Business
  const b = { profit: 1, revenue: 0, losses: 2 } as Business
  const list = [{ shop: a }, { shop: b }] as Branch[]
  monthly.advance(29, () => {
    regionalBooks!.record(list)
  })
  monthly.advance(0, () => {})
  reply()
  monthly.advance(29, () => {
    const book = regionalBooks!
    expect(book.start(list)).toBe(0)
    expect(book.prior.statements.columns.anyRevenue[0]).toBe(1)
    expect(book.prior.statements.columns.minLosses[0]).toBe(2)
    branchFacts.setRevenue(b, undefined)
    expect(book.start(list)).toBe(-1)
  })
})

it('discards late results, ignores stale sequences and falls back on worker failure', () => {
  const { monthly, queue, worker, reply, stopped } = fixture()
  const x = { profit: 2, losses: 0 } as Business
  const list = [{ shop: x }] as Branch[]
  const record = () => regionalBooks!.record(list)
  monthly.advance(29, record)
  monthly.advance(0, () => {})
  monthly.advance(29, () => {
    expect(regionalBooks!.start(list)).toBe(-1)
    record()
  })
  reply()
  monthly.advance(0, () => {})
  expect(queue[0].seq).toBe(2)
  worker.onmessage!(new MessageEvent('message', { data: { seq: 1 } }))
  reply()
  monthly.advance(29, () => expect(regionalBooks!.start(list)).toBe(0))
  worker.onmessageerror!(new MessageEvent('messageerror'))
  expect(stopped()).toBe(true)
  monthly.advance(29, record)
  monthly.advance(0, () => {})
  monthly.advance(29, () => expect(regionalBooks!.start(list)).toBe(0))
})

it('checks price, availability and actual output independently', () => {
  const { monthly, reply } = fixture()
  const shop = {} as Business
  monthly.advance(29, () => {
    const book = regionalBooks!
    const row = book.factory(shop, 5, 4, 3, 10, 2)
    expect(book.materials(row, 6, 100, 14, 3)).toBeUndefined()
  })
  monthly.advance(0, () => {})
  reply()
  monthly.advance(29, () => {
    const book = regionalBooks!
    const row = book.factory(shop, 5, 4, 3, 10, 2)
    expect(row.fixed).toBe(4 * 3 * 10 * 0.012 * 2)
    expect(book.materials(row, 6, 100, 14, 3)).toEqual({
      materials: 144,
      batch: 84,
      made: 18,
    })
    expect(book.materials(row, 6, 100, 15, 3)).toEqual({
      materials: undefined,
      batch: undefined,
      made: 18,
    })
    expect(book.materials(row, 6, 100, 14, 0)?.made).toBeUndefined()
    expect(book.factory(shop, 5, 4, 3, 11, 2).fixed).toBeUndefined()
  })
})

it('keeps the authoritative rows writable during a request and invalidates only the edited firm', () => {
  const { monthly, reply, queue } = fixture()
  const a = { profit: 2, cost: 3, losses: 0 } as Business
  const b = { profit: 4, losses: 1 } as Business
  const first = [{ shop: a }] as Branch[]
  const second = [{ shop: b }] as Branch[]
  const record = () => {
    regionalBooks!.record(first)
    regionalBooks!.record(second)
  }
  monthly.advance(29, record)
  monthly.advance(0, () => {})
  const request = queue[0]
  branchFacts.setCost(a, 5)
  branchFacts.setProfit(b, 4)
  reply()
  expect(request.page.input).toBeUndefined()
  monthly.advance(29, () => {
    const book = regionalBooks!
    expect(book.start(first)).toBe(-1)
    expect(book.start(second)).toBe(1)
    expect(branchFacts.cost(a)).toBe(5)
    record()
  })
  monthly.advance(0, () => {})
  reply()
  monthly.advance(29, () => {
    const book = regionalBooks!
    expect(book.start(first)).toBe(0)
    expect(book.prior.statements.columns.totalCost[0]).toBe(5)
    expect(book.ledger.migrated).toBe(2)
  })
})

it('commits new rows once when a late reply spans the next opening and membership is rebuilt', () => {
  const { monthly, queue, reply } = fixture()
  const old = { profit: 8, losses: 0 } as Business
  const shop = { profit: 7, cost: 3, losses: 1, revenue: 10 } as Business
  const record = (shop: Business) =>
    monthly.advance(29, () => {
      regionalBooks!.record([{ shop }] as Branch[])
    })
  record(old)
  monthly.advance(0, () => {})
  record(shop)
  monthly.advance(0, () => {})
  expect(queue).toHaveLength(1)
  reply()
  record(shop)
  monthly.advance(0, () => {})
  expect(queue[0].page.branches).toBe(1)
  reply()
  expect(branchFacts.profit(shop)).toBe(7)
  expect(branchFacts.cost(shop)).toBe(3)
  expect(branchFacts.losses(shop)).toBe(1)
  expect(branchFacts.revenue(shop)).toBe(10)
})

it('keeps page IDs aligned across reuse, insertions and reordered firms', () => {
  const { monthly, reply } = fixture()
  const [a, b, c] = [3, 7, 11].map(
    (profit) => [{ shop: { profit, losses: 0 } }] as Branch[],
  )
  let prior: Branch[][] = []
  for (const groups of [
    [a, b],
    [a, b],
    [a, b],
    [a, b],
    [c, a, b],
    [b, a],
    [b, c, a],
    [],
  ]) {
    monthly.advance(29, () => {
      const book = regionalBooks!
      for (const list of prior) {
        const index = book.start(list)
        expect(book.prior.statements.columns.totalProfit[index]).toBe(
          branchFacts.profit(list[0].shop),
        )
      }
      for (const list of groups) book.record(list)
    })
    if (groups.length) {
      monthly.advance(0, () => {})
      reply()
    }
    prior = groups
  }
})

it('plans only scheduled sites in the existing packet and invalidates edited groups', () => {
  const { monthly, queue, reply } = fixture()
  const site = { id: 'b0' } as Branch['site']
  const other = { id: 'b1' } as Branch['site']
  const list = Array.from({ length: 35 }, (_, i) => ({
    site: i === 31 || i === 34 ? site : other,
    shop: { profit: -2, cost: 4, revenue: 3, losses: 1 } as Business,
    weight: 1,
  }))
  const a = list[31].shop
  const b = list[34].shop
  b.earningsTrend = 1
  monthly.advance(29, () => {
    regionalBooks!.current.jobs.due.add(site)
    regionalBooks!.record(list)
  })
  monthly.advance(0, () => {})
  expect(queue).toHaveLength(1)
  expect(queue[0].page.input?.jobs?.count).toBe(2)
  expect(queue[0].page.input?.jobs?.mask.byteLength).toBe(8)
  reply()
  monthly.advance(29, () => {
    const book = regionalBooks!
    expect(book.offerIndex(site, a)).toBe(0)
    expect(book.offerIndex(site, b)).toBe(1)
    expect(book.offerIndex(other, a)).toBe(-1)
    expect(book.offerIndex(other, list[0].shop)).toBe(-1)
    const factors = book.prior.jobs.result!.columns
    expect(factors.margin[0]).toBe(-0.5)
    expect(factors.headroom[0]).toBe(1 / (1 + 5 * (2 / 5.001)))
    expect(factors.headroom[1]).toBe(1)
    branchFacts.setCost(a, 5)
    expect(book.offerIndex(site, a)).toBe(-1)
    book.record(list)
  })
  monthly.advance(0, () => {})
  expect(queue[0].page.input?.jobs).toBeUndefined()
  reply()
  monthly.advance(29, () => expect(regionalBooks!.offerIndex(site, a)).toBe(-1))
})

it('ignores a hiring factor changed during the request and a delayed reply', () => {
  const { monthly, reply } = fixture()
  const site = { id: 'b0' } as Branch['site']
  const shop = { profit: 1, losses: 0 } as Business
  const list = [{ site, shop, weight: 1 }]
  function register() {
    regionalBooks!.current.jobs.due.add(site)
    regionalBooks!.record(list)
  }
  monthly.advance(29, register)
  monthly.advance(0, () => {})
  branchFacts.setRevenue(shop, 3)
  reply()
  monthly.advance(29, () => {
    expect(regionalBooks!.offerIndex(site, shop)).toBe(-1)
    register()
  })
  monthly.advance(0, () => {})
  monthly.advance(29, () => {
    expect(regionalBooks!.offerIndex(site, shop)).toBe(-1)
    register()
  })
  reply()
  monthly.advance(0, () => {})
  reply()
  monthly.advance(29, () => {
    expect(regionalBooks!.offerIndex(site, shop)).toBe(0)
    expect(regionalBooks!.prior.jobs.result!.columns.margin[0]).toBe(1 / 3)
  })
})

it('ignores old factory slots after a product disappears from a reused page', () => {
  const { monthly, reply } = fixture()
  const shop = {} as Business
  const other = {} as Business
  let previous: Business | undefined
  for (const head of [shop, shop, other, shop, shop]) {
    monthly.advance(29, () => {
      const book = regionalBooks!
      const row = book.factory(head, 5, 4, 3, 10, 2)
      expect(row.fixed !== undefined).toBe(head === shop && previous === shop)
    })
    monthly.advance(0, () => {})
    reply()
    previous = head
  }
})

it('keeps grown branch IDs shared and read-only during the monthly request', () => {
  vi.stubGlobal('crossOriginIsolated', true)
  try {
    const { monthly, queue, reply } = fixture()
    const list = Array.from({ length: 300 }, (_, profit) => ({
      shop: { profit, losses: 0 },
    })) as Branch[]
    monthly.advance(29, () => regionalBooks!.record(list))
    for (let month = 0; month < 3; month++) {
      monthly.advance(0, () => {})
      const ids = queue[0].page.input!.ids
      expect(ids.buffer).toBeInstanceOf(SharedArrayBuffer)
      expect(ids[299]).toBe(299)
      reply()
      expect(ids[299]).toBe(299)
      monthly.advance(29, () => {
        const book = regionalBooks!
        expect(book.prior.statements.columns.totalProfit[0]).toBe(44850)
        if (month < 2) book.record(list)
      })
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps the SoA closing when nested workers are unavailable', () => {
  vi.stubGlobal('Worker', class {
    constructor() { throw Error('unavailable') }
  })
  try {
    const monthly = startMonthly()
    const list = [{ shop: { profit: 8, losses: 0 } }] as Branch[]
    monthly.advance(29, () => regionalBooks!.record(list))
    monthly.advance(0, () => {})
    monthly.advance(29, () => expect(regionalBooks!.start(list)).toBe(0))
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each(['error', 'timeout', 'send'])('continues on the same ledger after %s', (failure) => {
  const { monthly, worker, stopped, reply } = fixture()
  const x = { profit: 4, losses: 0 } as Business
  const list = [{ shop: x }] as Branch[]
  const record = () => regionalBooks!.record(list)
  monthly.advance(29, record)
  if (failure === 'send') worker.postMessage = () => { throw Error('send') }
  monthly.advance(0, () => {})
  if (failure === 'error') worker.onerror!(new Event('error') as ErrorEvent)
  if (failure === 'timeout') {
    monthly.advance(29, record)
    monthly.advance(0, () => {})
  }
  monthly.advance(29, record)
  expect(stopped()).toBe(true)
  if (failure !== 'send') reply()
  monthly.advance(0, () => {})
  monthly.advance(29, () => {
    expect(regionalBooks!.start(list)).toBe(0)
    expect(regionalBooks!.prior.statements.columns.totalProfit[0]).toBe(4)
    expect(regionalBooks!.ledger.migrated).toBe(1)
  })
})

it.each([true, false])('uses the prior closing for skills with timely reply %s', (timely) => {
  const { monthly, queue, reply } = fixture()
  const world = createWorld(2026)
  const b = world.bases.b0
  const shop = b.businesses!.浄水施設
  b.businesses = { 浄水施設: shop }
  b.equipment = { 浄水施設: b.equipment!.浄水施設 }
  shop.workers = 50
  shop.openings = 150
  shop.delinquent = 0
  b.equipment.浄水施設.levels.automation = 5
  b.serviceMarket = {
    '教育・職業訓練': { need: 4, served: 1 },
    情報通信: { need: 1, served: 1 },
  } as typeof b.serviceMarket
  monthly.advance(29, () => {
    regionalBooks!.current.skills = captureSkills(world, [b])
  })
  monthly.advance(0, () => {})
  expect(queue).toHaveLength(1)
  shop.openings = 0
  b.equipment.浄水施設.levels.automation = 1
  world.day += 30
  if (timely) reply()
  else monthly.advance(29, () => {})
  const plan = world.skillPlan!
  const saved = structuredClone(plan)
  expect(saved.rows.b0[0]).toBe(0.375)
  expect(saved.rows.b0[2]).toBeCloseTo(21)
  if (!timely) reply()
  expect(world.skillPlan!.rows).toEqual(saved.rows)
  b.labor!.unemployed = 2
  b.academy!.retraining = 0
  const skilled = b.academy!.skilled
  const h = b.households!
  h.spillover = 0
  withSkills(world, () => {
    diffuse(b, h)
    retrain(b, 10)
  })
  expect(h.spillover).toBeCloseTo(0.375 * 0.012)
  expect(b.academy!.skilled).toBe(skilled + 2)
})

it('keeps compact skill inputs independent and reads flat results without expanding save rows', () => {
  const w = createWorld(0)
  const b = w.bases.b0
  const x = b.businesses!.浄水施設
  b.businesses = { 浄水施設: x }
  x.workers = 1.5
  x.openings = 11.75
  x.delinquent = 0
  b.equipment!.浄水施設.levels.automation = 10
  b.serviceMarket = {
    '教育・職業訓練': { need: 1, served: 1 },
    情報通信: { need: 1, served: 1 },
  } as typeof b.serviceMarket
  const first = captureSkills(w, [b])
  const plan = w.skillPlan!
  const read = vi.spyOn(plan, 'rows', 'get')
  x.openings = 0
  b.equipment!.浄水施設.levels.automation = 1
  captureSkills(w, [b])
  expect(first.input.levels.buffer).toBe(first.input.values.buffer)
  expect(Array.from(first.input.levels)).toEqual([10, 10])
  expect(() => calculateSkills({ ...first.input, levels: new Uint8Array(1) })).toThrow(RangeError)
  first.result = calculateSkills(first.input)
  w.skillPlan = plan
  w.day += 30
  withSkills(w, () => {
    expect(plannedSkill(b.id, 0)).toBe(1)
    expect(plannedSkill(b.id, 2)).toBeCloseTo(10.25 * 0.385)
    expect(plannedSkill('new', 0)).toBeUndefined()
  })
  expect(read).not.toHaveBeenCalled()
  w.skillPlan = structuredClone(plan)
  withSkills(w, () => expect(plannedSkill(b.id, 2)).toBeCloseTo(10.25 * 0.385))
})
