import { once } from 'node:events'
import { setImmediate as yieldToWorker } from 'node:timers/promises'
import { Worker, parentPort, workerData } from 'node:worker_threads'
import { pathToFileURL } from 'node:url'

// The worker keeps no world. Only the regional page crosses the boundary.
if (parentPort && workerData?.monthlyBundle) {
  const { closeRegions } = await import(
    pathToFileURL(workerData.monthlyBundle).href
  )
  parentPort.on('message', (data) => {
    closeRegions(data.page)
    const buffer = data.page.data.buffer
    parentPort.postMessage(data, buffer instanceof ArrayBuffer ? [buffer] : [])
  })
  parentPort.postMessage('ready')
}

async function connect(sim, bundle, counts) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { monthlyBundle: bundle },
  })
  await once(worker, 'message')
  let termination
  const port = {
    postMessage(data, transfer) {
      worker.postMessage(data, transfer)
      counts.sent++
    },
    terminate() {
      termination ??= worker.terminate()
    },
  }
  const controller = new sim.Monthly(port)
  worker.on('message', (data) => {
    counts.replies++
    port.onmessage({ data })
  })
  worker.on('messageerror', (error) => {
    throw error
  })
  return {
    controller,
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
export async function measureMonthly(sim, bundle, world, days, enabled) {
  const counts = { sent: 0, replies: 0, ready: 0, missed: 0, reused: 0 }
  const session = enabled ? await connect(sim, bundle, counts) : undefined
  const runDay = () => sim.step(world)
  const close = () => {
    const books = sim.regionalBooks
    if (books?.prior.packet.count) counts.ready++
    else if (counts.sent) counts.missed++
    runDay()
    if (books) counts.reused += books.reused
  }
  try {
    const cpu = process.cpuUsage()
    const thread = process.threadCpuUsage()
    const start = performance.now()
    for (let day = 0; day < days; day++) {
      const slot = day % 30
      if (session)
        session.controller.advance(slot, slot === 29 ? close : runDay)
      else runDay()
      if ((day + 1) % 8 === 0) await yieldToWorker()
    }
    const wallUs = (performance.now() - start) * 1000
    const progress = process.threadCpuUsage(thread)
    const total = process.cpuUsage(cpu)
    if (enabled && (session.stopped || !counts.ready || !counts.reused))
      throw Error(
        '月次Workerの結果を利用できませんでした ' + JSON.stringify(counts),
      )
    return {
      cpuUs: total.user + total.system,
      progressUs: progress.user + progress.system,
      wallUs,
      ...counts,
    }
  } finally {
    await session?.close()
  }
}
