import './run'
import wasmUrl from '../wasm/economy.wasm?url&no-inline'
import { createEngine, setEngine } from '../wasm/engine'

// Only the opt-in worker waits for Wasm. Keep start, speed and load in order.
if (self.name === 'zig' || self.name === 'zig-live') {
  const receive = self.onmessage!
  const pending: MessageEvent[] = []
  self.onmessage = (event) => pending.push(event)
  async function start() {
    try {
      const response = await fetch(wasmUrl)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const engine = createEngine(
        await response.arrayBuffer(),
        undefined,
        self.name === 'zig-live' ? 'live' : 'markets',
      )
      setEngine(engine)
      // Don't accept autosaves of a partially updated world after a trap.
      self.addEventListener('error', () => self.close())
      console.info('Zig/Wasm', self.name, engine.memory.buffer.byteLength)
    } catch (error) {
      console.warn('Wasm初期化失敗。TypeScriptで開始します', error)
    }
    self.onmessage = receive
    for (const event of pending) receive.call(self, event)
  }
  void start().catch((error) => {
    // Surface a queued start failure like an error in a normal message handler.
    queueMicrotask(() => {
      throw error
    })
  })
}
