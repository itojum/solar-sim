import type { Save } from '../worker/types'

// `npm run simulate` が書き出したセーブを読む。圧縮の有無は先頭の値で見分ける。
export async function readSave(file: Blob): Promise<Save> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  const gzip = head[0] === 0x1f && head[1] === 0x8b
  const body = gzip
    ? file.stream().pipeThrough(new DecompressionStream('gzip'))
    : file.stream()
  const save: Save = await new Response(body).json()
  if (
    save?.version !== 3 ||
    !save.world?.plants ||
    !Number.isFinite(save.world.day) ||
    !Array.isArray(save.series)
  )
    throw new Error('unsupported save')
  return save
}
