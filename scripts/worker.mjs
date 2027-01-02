// Exercise the production bundle with the browser's actual Worker and IndexedDB.
import assert from 'node:assert/strict'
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
  const ready = async (query = '') => {
    await page.goto(url + query)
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
              resolve({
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
  const initial = await ready()
  await send({ type: 'save', slot: 2 })
  await page.waitForFunction(() => window.saved)
  assert.equal(await load(2), initial.day)
  initial.run = await advance()
  const day = initial.run.day
  await send({
    type: 'command',
    command: { kind: 'insight', target: 'f0', tech: 'life' },
  })
  await page.waitForFunction(() => window.applied)
  const saved = await checkpoint()
  assert.equal(saved.commands.at(-1).kind, 'insight')
  await page.evaluate(() => { window.saved = undefined })
  await send({ type: 'save', slot: 1 })
  await page.waitForFunction(() => window.saved)
  // Bookmarks with the discontinued engine option still open the same game.
  for (const query of ['', '?engine=zig-live']) {
    await ready(query)
    assert.equal(await load(), day)
    assert.deepEqual(await checkpoint(), saved)
  }
  const resumed = await advance()
  assert.ok(resumed.day >= day + 30)
  assert.deepEqual((await checkpoint()).commands, saved.commands)
  console.log(browser.version(), { initial, restoredDay: day })
} finally {
  await server.close()
  await browser.close()
}
