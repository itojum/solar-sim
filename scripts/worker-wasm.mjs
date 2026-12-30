// Exercise the production bundle with the browser's actual Worker and IndexedDB.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const browser = await chromium.launch(
  process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' },
)
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  const logs = []
  page.on('console', (message) => logs.push(message.text()))
  page.on('pageerror', (error) => console.error(error))
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      postMessage(data, ...rest) {
        window.traffic?.sent.push(data)
        super.postMessage(data, ...rest)
      }
      constructor(...args) {
        super(...args)
        window.sim = this
        this.addEventListener('message', ({ data }) => {
          window.traffic?.received.push(data)
          if (data.type === 'frame') {
            window.calls = data.engineCalls
            window.frameState = { day: data.world.day, speed: data.speed }
            window.started ??= performance.now()
          } else if (['loaded', 'saved', 'applied'].includes(data.type))
            window[data.type] = data.success
        })
      }
    }
  })
  const url = server.resolvedUrls.local[0]
  const send = (message) =>
    page.evaluate((m) => window.sim.postMessage(m), message)
  const ready = async (zig) => {
    logs.length = 0
    await page.goto(url + (zig ? '?engine=' + zig : ''))
    await page.waitForFunction(() => window.frameState?.speed === 1)
    await send({ type: 'speed', speed: 0 })
    await page.waitForFunction(() => window.frameState.speed === 0)
    return page.evaluate(() => ({
      day: window.frameState.day,
      startupMs: window.started,
    }))
  }
  const load = async (slot = 1) => {
    await send({ type: 'load', slot })
    await page.waitForFunction(() => window.loaded)
    return page.evaluate(() => window.frameState.day)
  }
  const checkpoint = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(Error('analysis timeout')),
            15000,
          )
          function receive({ data }) {
            if (data.type !== 'analysis' || data.keep) return
            clearTimeout(timeout)
            window.sim.removeEventListener('message', receive)
            const { world, fraction, series } = data.save
            resolve({
              day: world.day,
              rng: world.rngState,
              commands: world.commands,
              fraction,
              lastSample: series.at(-1)?.day,
              closing: world.accountsDay,
            })
          }
          window.sim.addEventListener('message', receive)
          window.sim.postMessage({ type: 'analysis' })
        }),
    )
  // Short responsiveness sample only. The CPU comparison runs in Bench.
  const advance = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('Worker timeout')),
            30000,
          )
          const traffic = window.traffic = { sent: [], received: [] }
          const calls = window.calls
          const start = performance.now()
          const initial = window.frameState.day
          let pause
          function receive({ data }) {
            if (data.type !== 'frame') return
            const now = performance.now()
            const days = data.world.day - initial
            if (!pause && days >= 30 && now - start >= 1000) {
              pause = now
              window.sim.postMessage({ type: 'speed', speed: 0 })
            } else if (pause && data.speed === 0) {
              clearTimeout(timeout)
              window.sim.removeEventListener('message', receive)
              // Measure payloads only after the stop acknowledgement. JSON
              // bytes are a reproducible proxy, not structured-clone bytes.
              window.traffic = undefined
              const bytes = list => list.reduce((n, m) =>
                n + new TextEncoder().encode(JSON.stringify(m)).length, 0)
              resolve({
                engineCalls: data.engineCalls - calls,
                requests: traffic.sent.length, requestJsonBytes: bytes(traffic.sent),
                responses: traffic.received.length, responseJsonBytes: bytes(traffic.received),
                day: data.world.day,
                daysPerSecond: (days * 1000) / (now - start),
                pauseMs: now - pause,
              })
            }
          }
          window.sim.addEventListener('message', receive)
          window.sim.postMessage({ type: 'speed', speed: 5 })
        }),
    )
  let requests = 0
  page.on('request', (req) => {
    if (req.url().endsWith('.wasm')) requests++
  })
  const ts = await ready(false)
  await send({ type: 'save', slot: 2 })
  await page.waitForFunction(() => window.saved)
  assert.equal(await load(2), ts.day)
  ts.run = await advance()
  assert.ok(ts.run.engineCalls > 0)
  console.log('TS traffic', JSON.stringify(ts.run))
  assert.equal(requests, 0)
  const response = page.waitForResponse((r) => r.url().endsWith('.wasm'))
  const zig = await ready('zig')
  assert.equal(zig.day, ts.day)
  assert.equal(requests, 1)
  assert.deepEqual(
    await (await response).body(),
    await readFile('src/wasm/economy.wasm'),
  )
  const enabled = logs.find((line) => line.startsWith('Zig/Wasm zig '))
  assert.ok(enabled, logs.join('\n'))
  assert.equal(await load(2), ts.day)
  zig.run = await advance()
  const day = zig.run.day
  await send({
    type: 'command',
    command: { kind: 'insight', target: 'f0', tech: 'life' },
  })
  await page.waitForFunction(() => window.applied)
  const saved = await checkpoint()
  assert.equal(saved.commands.at(-1).kind, 'insight')
  await send({ type: 'save', slot: 1 })
  await page.waitForFunction(() => window.saved)
  await ready('zig')
  assert.ok(logs.some((line) => line.startsWith('Zig/Wasm zig ')))
  assert.equal(await load(), day)
  assert.deepEqual(await checkpoint(), saved)
  await ready(false)
  assert.equal(await load(), day)
  assert.deepEqual(await checkpoint(), saved)
  const resumed = await advance()
  assert.ok(resumed.day >= day + 30)
  assert.deepEqual((await checkpoint()).commands, saved.commands)
  await ready('zig-live')
  assert.ok(logs.some((line) => line.startsWith('Zig/Wasm zig-live ')))
  assert.equal(await load(), day)
  assert.deepEqual(await checkpoint(), saved)
  await advance()
  await page.route('**/*.wasm', (route) => route.abort())
  await ready('zig')
  assert.ok(
    logs.some((line) => line.includes('Wasm初期化失敗')),
    logs.join('\n'),
  )
  assert.equal(await load(), day)
  assert.deepEqual(await checkpoint(), saved)
  console.log(browser.version(), { ts, zig, enabled, restoredDay: day })
} finally {
  await server.close()
  await browser.close()
}
