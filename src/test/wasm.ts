import { vi } from 'vitest'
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

// Install before instantiation so calls through cached function references
// and direct API access are counted as well as generic rules and ledgers.
export function traceExports() {
  const proto = WebAssembly.Instance.prototype
  const getExports = Object.getOwnPropertyDescriptor(proto, 'exports')!.get!
  const calls: string[] = []
  const spy = vi.spyOn(proto, 'exports', 'get').mockImplementation(function (
    this: WebAssembly.Instance,
  ) {
    const api: WebAssembly.Exports = { ...getExports.call(this) }
    for (const name of Object.keys(api)) {
      const fn = api[name]
      if (typeof fn !== 'function') continue
      api[name] = (...args: number[]) => {
        calls.push(name)
        return fn(...args)
      }
    }
    return api
  })
  return { calls, restore: () => spy.mockRestore() }
}
