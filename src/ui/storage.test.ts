import { expect, it, vi } from 'vitest'
import { createWorld } from '../sim'
import type { Save } from '../worker/types'

// 読み込みの処理だけを確かめる。保存領域はテスト環境にない。
vi.stubGlobal('indexedDB', { open: () => ({}) })
const { readSave } = await import('./storage')

const save: Save = { version: 3, world: createWorld(2026), series: [] }
it('reads plain and compressed saves and rejects anything else', async () => {
  const text = JSON.stringify(save)
  const expected = JSON.parse(text)
  expect(await readSave(new Blob([text]))).toEqual(expected)
  const gzip = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  const packed = await new Response(gzip).blob()
  expect(packed.size).toBeLessThan(text.length / 2)
  expect(await readSave(packed)).toEqual(expected)
  for (const bad of ['', 'x', '{}', JSON.stringify({ ...save, version: 1 })])
    await expect(readSave(new Blob([bad]))).rejects.toThrow()
})
