// Vitest reads the same Zig build as Vite, without starting an HTTP server.
import url from '../wasm/economy.wasm?url&inline'
import { createEngine } from '../wasm/engine'

const bytes = await (await fetch(url)).arrayBuffer()
export function testEngine(
  resident?: Parameters<typeof createEngine>[1],
  live = true,
) {
  return createEngine(bytes, resident, live ? 'live' : 'production')
}

// Same default as the opt-in Worker, without the experimental world rules.
export function marketEngine() {
  return createEngine(bytes)
}
