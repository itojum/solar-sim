import type { Save, SlotHead } from './types'

// 保存領域の読み書き。画面を止めないよう、JSONへの変換も含めてWorkerで行う。
// 本体は枠の番号、保存画面に出す見出しは `head:番号` をキーにして同じ場所へ置く。
export const slots = [0, 1, 2, 3]
const key = (id: number) => 'head:' + id
let db: Promise<IDBDatabase> | undefined
function open() {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('solar-chronicle', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('worlds')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
async function transact<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => () => T,
) {
  const tr = (await open()).transaction('worlds', mode)
  return new Promise<T>((resolve, reject) => {
    tr.onabort = () => reject(tr.error)
    const result = work(tr.objectStore('worlds'))
    tr.oncomplete = () => {
      try {
        resolve(result())
      } catch (e) {
        reject(e)
      }
    }
  })
}
const head = (save: Save): SlotHead => ({
  day: save.world.day,
  seed: save.world.seed,
  version: save.version,
})

export async function writeSave(id: number, save: Save) {
  // 世界は次の日の計算で書き換わる。待つ前に、この時点の内容を固定する。
  const text = JSON.stringify(save),
    top = head(save)
  await transact('readwrite', (store) => {
    store.put(text, id)
    store.put(top, key(id))
    return () => {}
  })
}
export function readSlot(id: number) {
  return transact('readonly', (store) => {
    const req = store.get(id)
    return (): Save | undefined =>
      req.result === undefined ? undefined : JSON.parse(req.result)
  })
}
export function listSlots() {
  return transact('readonly', (store) => {
    const heads = slots.map((id) => store.get(key(id)))
    return () => heads.map((req): SlotHead | undefined => req.result)
  })
}
