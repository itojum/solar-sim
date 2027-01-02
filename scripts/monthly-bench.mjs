import { checkPacket, configureMemory } from './bench-conditions.mjs'
import { once } from 'node:events'
import { setImmediate as yieldToWorker } from 'node:timers/promises'
import { Worker, parentPort, workerData } from 'node:worker_threads'
import { pathToFileURL } from 'node:url'

// The worker keeps no world. Only the regional page crosses the boundary.
if (parentPort && workerData?.monthlyBundle) {
  configureMemory(workerData.memory)
  const { closeRegions, transfers } = await import(
    pathToFileURL(workerData.monthlyBundle).href
  )
  parentPort.on('message', (data) => {
    const start = workerData.trace && performance.now()
    closeRegions(data.page)
    if (workerData.trace) data.computeMs = performance.now() - start
    // Older monthly bundles sent a single packed array.
    const legacy = data.page.data?.buffer
    parentPort.postMessage(
      data,
      transfers
        ? transfers(data.page)
        : legacy instanceof ArrayBuffer
          ? [legacy]
          : [],
    )
  })
  parentPort.postMessage('ready')
}

async function connect(sim, bundle, counts, traffic) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { monthlyBundle: bundle, trace: !!traffic, memory: globalThis.crossOriginIsolated ? 'shared' : 'copy' },
  })
  await once(worker, 'message')
  let termination, invalidPacket
  const port = {
    postMessage(data, transfer) {
      try {
        checkPacket(data.page, globalThis.crossOriginIsolated)
      } catch (error) {
        // Monthly catches dispatch errors and falls back. Preserve the cause.
        invalidPacket = error
        throw error
      }
      traffic?.sent(data, transfer)
      worker.postMessage(data, transfer)
      counts.verified++
      counts.sent++
    },
    terminate() {
      termination ??= worker.terminate()
    },
  }
  const controller = new sim.Monthly(port)
  worker.on('message', (data) => {
    traffic?.received(data, sim.transfers)
    counts.replies++
    port.onmessage({ data })
  })
  worker.on('messageerror', (error) => {
    throw error
  })
  return {
    controller,
    worker,
    get invalidPacket() { return invalidPacket },
    get stopped() {
      return !!termination
    },
    async close() {
      controller.stop()
      await termination
    },
  }
}

// Both sides yield at identical day boundaries. The synchronous CLI loop
// would otherwise prevent delivery of every worker reply until the run ends.
export async function measureMonthly(sim, bundle, world, days, mode, observe, continueWith,
  { offset = 0, warmDays = 0, reset, afterDay } = {}) {
  const counts = {
    verified: 0,
    sent: 0,
    replies: 0,
    ready: 0,
    missed: 0,
    reused: 0,
    branchesReused: 0,
    migrated: 0,
    branchRows: 0,
    checks: 0,
  }
  const enabled = mode === 'worker' && !sim.single
  const economy = []
  const session = enabled ? await connect(sim, bundle, counts, observe?.traffic) : undefined
  const controller = mode === 'wasm' ? null : session?.controller ?? new sim.Monthly()
  const runDay = () => sim.step(world)
  const close = () => {
    const books = sim.regionalBooks
    if (mode === 'sync' && books) {
      const BufferType = globalThis.crossOriginIsolated ? SharedArrayBuffer : ArrayBuffer
      if (!(books.ledger.table.page.buffer instanceof BufferType))
        throw Error('同期台帳の実バッファが計測条件と一致しません')
    }
    if (books?.prior.packet.branches ?? books?.prior.packet.count) counts.ready++
    else if (counts.sent) counts.missed++
    runDay()
    if (books) {
      // Compare branch reuse on both revisions, excluding legacy factory rows.
      counts.reused += books.branchesReused ?? books.reused
      counts.branchesReused += books.branchesReused ?? 0
      counts.migrated = books.ledger?.migrated ?? 0
      counts.branchRows += books.current.packet.branches ?? 0
      counts.checks += books.checks ?? 0
    }
  }
  try {
    // Preserve the controller and its regional ledger across the warmup boundary.
    for (let day = 0; day < warmDays; day++) {
      controller.advance((world.day - sim.START_DAY) % 30, runDay)
      if ((day + 1) % 8 === 0) await yieldToWorker()
    }
    if (warmDays) for (const key of Object.keys(counts)) counts[key] = 0
    reset?.()
    if (observe?.begin) await observe.begin(session?.worker)
    let cpu = process.cpuUsage(),
      thread = process.threadCpuUsage(),
      start = performance.now()
    let wallUs = 0,
      progressUs = 0,
      cpuUs = 0
    function pause() {
      wallUs += (performance.now() - start) * 1000
      const progress = process.threadCpuUsage(thread)
      const total = process.cpuUsage(cpu)
      progressUs += progress.user + progress.system
      cpuUs += total.user + total.system
    }
    let peakClosingUs = 0
    for (let day = 0; day < days; day++) {
      const slot = (day + offset) % 30
      const before = observe && slot === 29 && process.cpuUsage()
      const startClosing = before && observe.monthEnd && performance.now()
      if (controller) controller.advance(slot, slot === 29 ? close : runDay)
      else runDay()
      afterDay?.(world)
      if (before) {
        if (observe.monthEnd) observe.monthEnd(performance.now() - startClosing)
        const cost = process.cpuUsage(before)
        peakClosingUs = Math.max(peakClosingUs, cost.user + cost.system)
      }
      const closing = observe && world.accountsDay === world.day
      const sample = observe && day + 1 === observe.next
      if ((controller && slot === 29) || closing || sample) {
        pause()
        if (controller && slot === 29) economy.push(metrics(world, sim.businessState))
        if (closing) observe.closing()
        if (sample && observe.interval) await observe.interval(day + 1, { cpuUs, progressUs, wallUs, missed: counts.missed })
        else if (sample) observe.sample(cpuUs, peakClosingUs)
        cpu = process.cpuUsage()
        thread = process.threadCpuUsage()
        start = performance.now()
      }
      if ((day + 1) % 8 === 0) await yieldToWorker()
    }
    pause()
    if (session?.invalidPacket) throw session.invalidPacket
    if (controller && !sim.single && (session?.stopped || !counts.ready || !counts.reused))
      throw Error(
        '月次Workerの結果を利用できませんでした ' + JSON.stringify(counts),
      )
    if (observe) continueWith(controller)
    return {
      cpuUs,
      progressUs,
      economy,
      wallUs,
      ...counts,
    }
  } finally {
    await session?.close()
  }
}

// Closing indicators are sampled outside the timed intervals.
function metrics(w, businessState = shop => shop.state) {
  let real = 0,
    cons = 0,
    exports = 0,
    debt = 0,
    force = 0,
    idle = 0,
    arrears = 0,
    closed = 0,
    pop = 0
  for (const f of Object.values(w.factions)) {
    if (f.mergedInto) continue
    real += f.accounts?.real ?? 0
    cons += f.accounts?.household ?? 0
    exports += f.accounts?.exports ?? 0
    debt += f.bank?.loans ?? 0
  }
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned') continue
    pop += b.population
    force += b.labor?.force ?? 0
    idle += b.labor?.unemployed ?? 0
    for (const x of Object.values(b.businesses ?? {})) {
      arrears += x.arrears ?? 0
      closed += +(businessState(x) === '閉鎖')
    }
  }
  return {
    real,
    cons,
    exports,
    debt,
    unemployment: (100 * idle) / force,
    arrears,
    closed,
    pop,
  }
}
