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
