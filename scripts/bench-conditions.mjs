// Benchmark processes emulate a cross-origin isolated browser. Set this
// before importing the simulation, including in the monthly worker.
export function configureMemory(memory) {
  if (memory === 'shared' && typeof SharedArrayBuffer !== 'function')
    throw Error('SharedArrayBuffer が使えません')
  if (memory !== 'shared' && memory !== 'copy') throw Error('不明なメモリ条件')
  globalThis.crossOriginIsolated = memory === 'shared'
}

export function conditions(mode) {
  switch (mode) {
    case 'worker': return ['shared', 'shared']
    case 'worker-copy': return ['copy', 'copy']
    case 'memory': return ['copy', 'shared']
    case 'parallel':
    case 'sync': return ['shared', 'shared']
    default: throw Error('不明なTS計測方式 ' + mode)
  }
}

// Only persistent input and statement pages are shared. Job masks and
// newly computed offers still change ownership via the transfer list.
export function checkPacket(page, shared) {
  const BufferType = shared ? SharedArrayBuffer : ArrayBuffer
  const input = page.input
  if (!(input?.facts?.buffer instanceof BufferType) ||
      !(input.ids?.buffer instanceof BufferType) ||
      !(page.statements?.buffer instanceof BufferType) ||
      (input.skills && (!(input.skills.values?.buffer instanceof BufferType) ||
                        !(input.skills.levels?.buffer instanceof BufferType))))
    throw Error('月次Workerの実バッファが計測条件と一致しません')
}

// Keep the output keyed by the original seed. Alternating by position alone
// would always start an even-sized rotation with the same side for each seed.
export function schedule(rows, round) {
  return rows.map((_, position) => {
    const index = (position + round) % rows.length
    const first = (index + round + Math.floor(round / 2)) % 2
    return { row: rows[index], sides: [first, 1 - first] }
  })
}
