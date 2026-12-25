// Presentation-only clock. Rendering lags by one measured sample, never
// predicts beyond the worker, and snaps to its exact time on pause or rewind.
export function renderClock() {
  let start = 0,
    span = 0,
    from = NaN,
    target = NaN
  function read(now: number) {
    return span === 0
      ? target
      : from + (target - from) * Math.max(0, Math.min(1, (now - start) / span))
  }
  function update(next: number, paused: boolean, now = performance.now()) {
    if (
      paused ||
      !Number.isFinite(target) ||
      next < target ||
      now - start > 1800
    ) {
      target = from = next
      start = now
      span = 0
    } else if (next !== target) {
      from = read(now)
      const interval = Math.max(16, Math.min(1050, now - start))
      span =
        span && Math.abs(span - interval) < 100
          ? 0.35 * span + 0.65 * interval
          : interval
      target = next
      start = now
    }
  }
  return { update, read, moving: (now: number) => now < start + span }
}

export function wheelFactor(delta: number, mode: number, pinch: boolean) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 300 : 1)
  return Math.exp(
    Math.max(-0.75, Math.min(0.75, -pixels * (pinch ? 0.023 : 0.0029))),
  )
}

const controls = new Set([
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Equal',
  'Minus',
  'NumpadAdd',
  'NumpadSubtract',
])
export function cameraKeys(
  move: (x: number, y: number, rotation: number, scale: number) => void,
) {
  let frame = 0,
    last: number | undefined
  const held = new Set<string>(),
    velocity = [0, 0, 0, 0]
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    held.clear()
    velocity.fill(0)
    last = undefined
  }
  function blocked() {
    const el = document.activeElement
    return (
      document.hidden ||
      document.querySelector('dialog[open],[role="dialog"]') ||
      el?.matches('input,textarea,select,[role=textbox]') ||
      (el instanceof HTMLElement && el.isContentEditable)
    )
  }
  function down(e: KeyboardEvent) {
    if (
      !controls.has(e.code) ||
      e.isComposing ||
      e.defaultPrevented ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      blocked()
    )
      return
    e.preventDefault()
    if (e.repeat) return
    held.add(e.code)
    last ??= performance.now()
    if (!frame) frame = requestAnimationFrame(advance)
  }
  function up(e: KeyboardEvent) {
    if (!held.has(e.code)) return
    // Preserve taps shorter than a frame.
    cancelAnimationFrame(frame)
    advance(performance.now())
    held.delete(e.code)
  }
  function advance(now: number) {
    frame = 0
    if (last === undefined) return
    if (blocked()) {
      stop()
      return
    }
    const dt = Math.max(0, Math.min(0.065, (now - last) / 1000))
    last = Math.max(now, last)
    const pressed = (a: string, b?: string) =>
      Number(held.has(a) || (!!b && held.has(b)))
    const desired = [
      pressed('KeyA', 'ArrowLeft') - pressed('KeyD', 'ArrowRight'),
      pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'),
      pressed('KeyQ') - pressed('KeyE'),
      pressed('Equal', 'NumpadAdd') - pressed('Minus', 'NumpadSubtract'),
    ]
    const response = 1 - Math.exp(-18 * dt)
    const [x, y, r, z] = desired.map((v, i) => {
      const dv = (v - velocity[i]) * response
      velocity[i] += dv
      return v * dt - dv / 18
    })
    move(x * 0.58, y * 0.58, r * 1.26, Math.exp(z * 2.35))
    if (held.size || velocity.some((v) => Math.abs(v) > 0.003))
      frame = requestAnimationFrame(advance)
    else stop()
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', stop)
  document.addEventListener('visibilitychange', stop)
  return {
    stop,
    dispose() {
      stop()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    },
  }
}

type Zoom = (factor: number, x?: number, y?: number) => void
export function zoomGestures(
  canvas: HTMLCanvasElement,
  zoom: Zoom,
  touch = true,
) {
  const cleanup = new AbortController()
  const options = { capture: true, passive: false, signal: cleanup.signal }
  let gestureScale = 0
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!gestureScale)
        zoom(
          wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey),
          e.offsetX,
          e.offsetY,
        )
    },
    options,
  )
  // WebKit sends gesturechange for a desktop pinch instead of ctrl-wheel.
  function gesture(e: Event) {
    e.preventDefault()
    const g = e as MouseEvent & { scale: number }
    if (e.type === 'gestureend') {
      gestureScale = 0
      return
    }
    if (gestureScale && g.scale > 0) {
      const bounds = canvas.getBoundingClientRect()
      zoom(
        (g.scale / gestureScale) ** 1.75,
        g.clientX - bounds.left,
        g.clientY - bounds.top,
      )
    }
    gestureScale = g.scale || 1
  }
  for (const key of ['gesturestart', 'gesturechange', 'gestureend'])
    canvas.addEventListener(key, gesture, options)
  if (touch) {
    const points = new Map<number, [number, number]>()
    let pinching = false
    function pointers(e: PointerEvent) {
      if (e.pointerType !== 'touch') return
      if (e.type === 'pointerdown') {
        canvas.setPointerCapture(e.pointerId)
        points.set(e.pointerId, [e.offsetX, e.offsetY])
        pinching = points.size > 1
      }
      if (e.type === 'pointermove' && points.size === 2) {
        const [[ax, ay], [bx, by]] = points.values()
        const before = Math.hypot(ax - bx, ay - by)
        points.set(e.pointerId, [e.offsetX, e.offsetY])
        const [[x, y], [u, v]] = points.values()
        const after = Math.hypot(x - u, y - v)
        if (before > 2 && after > 2 && !gestureScale)
          zoom((after / before) ** 1.65, (x + u) / 2, (y + v) / 2)
      }
      if (pinching) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      if (e.type === 'pointerup' || e.type === 'pointercancel') {
        points.delete(e.pointerId)
        if (!points.size) pinching = false
      }
    }
    for (const key of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
    ] as const)
      canvas.addEventListener(key, pointers, options)
  }
  return () => cleanup.abort()
}
