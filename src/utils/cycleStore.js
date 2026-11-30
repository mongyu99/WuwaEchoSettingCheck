// 사용자가 만든 딜 사이클을 브라우저 IndexedDB에 저장합니다(로그인 없이 이 기기에만).
// 구조: { id, title, team: [캐릭터 id, 최대 3명], steps: [{ type: 'char', id } | { type: 'key', key }], memo, updatedAt }
const DB_NAME = 'wuwa-cycles'
const STORE = 'cycles'

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function run(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const req = fn(tx.objectStore(STORE))
        tx.oncomplete = () => {
          db.close()
          resolve(req?.result)
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error)
        }
      }),
  )
}

/** 저장된 사이클 전체. 최근에 고친 것부터. */
export const loadCycles = () =>
  run('readonly', (store) => store.getAll()).then((rows) => (rows ?? []).sort((a, b) => b.updatedAt - a.updatedAt))

/** 사이클 하나를 저장합니다(같은 id면 덮어씀). */
export const saveCycle = (cycle) => run('readwrite', (store) => store.put(cycle))

export const deleteCycle = (id) => run('readwrite', (store) => store.delete(id))

export const newCycle = () => ({ id: `cycle_${Date.now()}`, title: '', team: [], steps: [], memo: '', updatedAt: Date.now() })
