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
      constructor(...args) {
        super(...args)
        window.sim = this
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'frame') {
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
    await page.goto(url + (zig ? '?engine=zig' : ''))
    await page.waitForFunction(() => window.frameState?.speed === 1)
    await send({ type: 'speed', speed: 0 })
    await page.waitForFunction(() => window.frameState.speed === 0)
    return page.evaluate(() => ({
      day: window.frameState.day,
      startupMs: window.started,
    }))
  }
  const load = async () => {
    await send({ type: 'load', slot: 1 })
    await page.waitForFunction(() => window.loaded)
    return page.evaluate(() => window.frameState.day)
  }
  let requests = 0
  page.on('request', (req) => {
    if (req.url().endsWith('.wasm')) requests++
  })
  const ts = await ready(false)
  assert.equal(requests, 0)
  const response = page.waitForResponse((r) => r.url().endsWith('.wasm'))
  const zig = await ready(true)
  assert.equal(zig.day, ts.day)
  assert.equal(requests, 1)
  assert.deepEqual(
    await (await response).body(),
    await readFile('src/wasm/economy.wasm'),
  )
  const enabled = logs.find((line) => line.startsWith('Zig/Wasm '))
  assert.ok(enabled, logs.join('\n'))
  await send({ type: 'speed', speed: 5 })
  await page.waitForFunction(
    (day) => window.frameState.day >= day + 30,
    zig.day,
  )
  await send({ type: 'speed', speed: 0 })
  await page.waitForFunction(() => window.frameState.speed === 0)
  const day = await page.evaluate(() => window.frameState.day)
  await send({
    type: 'command',
    command: { kind: 'insight', target: 'f0', tech: 'life' },
  })
  await page.waitForFunction(() => window.applied)
  await send({ type: 'save', slot: 1 })
  await page.waitForFunction(() => window.saved)
  await ready(true)
  assert.ok(logs.some((line) => line.startsWith('Zig/Wasm ')))
  assert.equal(await load(), day)
  await ready(false)
  assert.equal(await load(), day)
  await page.route('**/*.wasm', (route) => route.abort())
  await ready(true)
  assert.ok(
    logs.some((line) => line.includes('Wasm初期化失敗')),
    logs.join('\n'),
  )
  assert.equal(await load(), day)
  console.log(browser.version(), { ts, zig, enabled, restoredDay: day })
} finally {
  await server.close()
  await browser.close()
}
