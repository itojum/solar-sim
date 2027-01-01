import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { benchPlugin, readSave, restore, scanCounts } from './bench-save.mjs'
import { measureMonthly } from './monthly-bench.mjs'

test('plain and compressed saves load independently and changes are rejected', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bench-save-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'input')
  const world = { seed: 0, day: 12.5, rngState: 0, plants: {}, bases: {}, factions: {} }
  const json = JSON.stringify({ version: 3, world })
  await writeFile(path, json)
  const first = await readSave(path)
  first.world.day++
  await writeFile(path, gzipSync(json))
  await assert.rejects(readSave(path, first.info.sha256), /変更/)
  const next = await readSave(path)
  assert.deepEqual(next.world, world)
  assert.throws(() => restore({ START_DAY: 0 }, next), /日付/)
  await writeFile(path, '{}')
  await assert.rejects(readSave(path), /version 3/)
})

test('mid-month resume excludes warmup and samples only actual closings', async () => {
  const world = { day: 6, factions: {}, bases: {} }
  let visits = 0
  const slots = []
  const sim = {
    START_DAY: 0,
    regionalBooks: { prior: { packet: { branches: 1 } }, current: { packet: {} },
      ledger: { table: { page: { buffer: new ArrayBuffer(1) } } }, branchesReused: 1 },
    Monthly: class {
      advance(slot, run) {
        assert.equal(slot, world.day % 30)
        slots.push(slot)
        run()
      }
    },
    step(w) { w.day++; visits++ },
  }
  const timing = await measureMonthly(sim, '', world, 83, 'sync', null, null,
    { warmDays: 41, offset: 17, reset() { visits = 0 } })
  assert.equal(world.day, 130)
  assert.equal(visits, 83)
  assert.equal(timing.economy.length, 3)
  assert.equal(slots[41], 17)
})

test('probes count actual visits including early break and reject stale markers', () => {
  const plugin = benchPlugin(false, true)
  const id = '/src/sim/migration.ts'
  const source = 'for (const target of sites) { if (target) break }'
  const run = new Function('globalThis', 'sites', plugin.transform(source, id))
  const counts = scanCounts()
  run({ __benchScans: counts }, [false, true, false])
  assert.equal(counts.localTargets, 2)
  assert.throws(() => plugin.transform('', id), /特定/)
  assert.throws(() => plugin.transform(source + source, id), /特定/)
  assert.throws(() => plugin.buildEnd(), /走査対象/)
})
