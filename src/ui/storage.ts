import type { Save } from '../worker/types'
const db = new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open('solar-chronicle', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('worlds')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
export async function slot(id: number, save?: Save) {
  const database = await db
  return new Promise<Save | undefined>((resolve, reject) => {
    const tr = database.transaction('worlds', save ? 'readwrite' : 'readonly')
    const store = tr.objectStore('worlds')
    const req = save ? store.put(JSON.stringify(save), id) : store.get(id)
    tr.oncomplete = () =>
      resolve(save ?? (req.result ? JSON.parse(req.result) : undefined))
    tr.onabort = () => reject(tr.error)
  })
}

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
