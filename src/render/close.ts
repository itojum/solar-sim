import { cameraKeys, renderClock, zoomGestures } from './close/motion'
import { position } from '../orbit'
import { primaryRadius, satellites, plutoSpin } from './close/satellites'
import { fallback } from './close/fallback'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { globe } from './close/planet'
import { orientation } from './close/axis'
import { colony, fleet, skirmish, station } from './close/yard'

import { atmosphere } from './close/weather'
import type { Weather } from '../sim/types'
export type CloseState = {
  weather: Weather
  damage: number
  population: number
  regions: {
    weather: Weather
    damage: number
    population: number
    color: string
    level: number
  }[]
  mode: 'planet' | 'base' | 'fleet'
  body: string
  day: number
  paused: boolean
  color: string
  level: number
  war: boolean
  cargoClass?: number
  cargoFill?: number
  kind: string
  baseCount: number
}

function clear(scene: T.Scene) {
  const materials = new Set<T.Material>(),
    geometry = new Set<T.BufferGeometry>(),
    maps = new Set<T.Texture>()
  scene.traverse((n) => {
    if (n instanceof T.InstancedMesh) n.dispose()
    if (!(n instanceof T.Mesh || n instanceof T.Line)) return
    geometry.add(n.geometry)
    for (const m of [n.material].flat()) {
      materials.add(m)
      if (m.map) maps.add(m.map)
      if (m instanceof T.ShaderMaterial) {
        for (const u of Object.values(m.uniforms))
          if (u.value instanceof T.Texture) maps.add(u.value)
      }
    }
  })
  geometry.forEach((g) => g.dispose())
  materials.forEach((m) => m.dispose())
  maps.forEach((t) => t.dispose())
  scene.clear()
}

function build(
  scene: T.Scene,
  s: CloseState,
  invalidate: () => void,
  epoch: number,
) {
  const sunlight = new T.Vector3(-0.76, 0.47, 0.42).normalize()
  const key = new T.DirectionalLight(0xfff2d5, 2.43)
  key.position.copy(sunlight)
  const rim = new T.DirectionalLight(0x699fff, 3.25)
  rim.position.set(0.3, 0.27, -1)
  scene.add(key, rim, new T.HemisphereLight(0xdceeff, 0x415273, 1.32))
  const planet = s.mode === 'planet'
  const orbit =
    s.mode === 'fleet' || (s.mode === 'base' && s.kind === 'station')
  const main = planet || orbit ? globe(s.body, sunlight, invalidate) : null
  const { north, rate } = orientation(s.body)
  const up = new T.Vector3(0, 1, 0)
  if (main) {
    main.group.quaternion.setFromUnitVectors(up, north)
    main.group.scale.setScalar(planet ? primaryRadius(s.body) : 5.5)
    if (!planet) main.group.position.set(0, -6.65, -6)
    scene.add(main.group)
  }
  if (!planet) scene.add(s.mode === 'fleet' ? fleet(s) : colony(s))
  const orbital = new T.Group()
  orbital.quaternion.setFromUnitVectors(up, north)
  const orbitalScale = primaryRadius(s.body)
  const platform = planet && s.baseCount > 0 ? station(s) : null
  if (platform) {
    platform.scale.setScalar(
      s.body === 'saturn' ? 0.023 : orbitalScale < 2.2 ? 0.037 : 0.117,
    )
    orbital.add(platform)
  }
  const moveSatellites = planet ? satellites(s.body, s.day, scene) : undefined
  const satellite =
    planet && s.body === 'earth' ? globe('moon', sunlight, invalidate) : null
  if (satellite) {
    satellite.group.scale.setScalar(0.32)
    satellite.group.quaternion.setFromUnitVectors(up, orientation('moon').north)
    scene.add(satellite.group)
  }
  const battle = s.war ? skirmish() : null
  if (battle) {
    if (planet) {
      battle.group.scale.setScalar(0.46)
      battle.group.position.set(0.59, 0.24, 2.18)
    }
    scene.add(battle.group)
  }
  scene.add(orbital)
  const weather = !orbit && !planet ? atmosphere(key, scene) : null
  return (t: number, current: CloseState, day: number) => {
    main?.forecast(current.regions)
    weather?.(current, t)
    const orbitalDay = moveSatellites?.(day)
    main?.spin(
      s.body === 'pluto' && orbitalDay !== undefined
        ? plutoSpin(epoch, orbitalDay)
        : rate * t,
    )
    if (satellite) {
      // Keep the Moon in the same ecliptic frame as other close orbits.
      const m = position('moon', day),
        e = position('earth', day)
      const v = satellite.group.position.set(
        m[0] - e[0],
        m[2] - e[2],
        e[1] - m[1],
      )
      v.applyAxisAngle(up, T.MathUtils.degToRad(145)).multiplyScalar(
        3.08 / 0.002569555,
      )
      satellite.spin(Math.atan2(v.z, -v.x) - 0.4)
    }
    if (platform) {
      const a = 0.126 * t + 0.46
      const radius =
        orbitalScale +
        (s.body === 'saturn' ? 0.1 : orbitalScale < 2.2 ? 0.14 : 0.55)
      platform.position.set(radius * Math.cos(a), 0, -radius * Math.sin(a))
      platform.rotation.set(0.42, a, 0.25)
    }
    battle?.animate(t)
  }
}

// The render clock is purely visual. Input and texture completion wake the
// renderer on demand, so a paused world costs no idle animation frames.
export function mountClose(host: HTMLElement, initial: CloseState) {
  let state = initial,
    disposed = false,
    frame = 0,
    last = 0,
    elapsed = 0,
    epoch = initial.day
  const surface = document.createElement('canvas')
  const context = surface.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  })
  if (!context) return fallback(host, initial)
  const renderer = new T.WebGLRenderer({
    context,
    canvas: surface,
    alpha: true,
    antialias: true,
  })
  renderer.setPixelRatio(Math.min(1.65, window.devicePixelRatio))
  const canvas = renderer.domElement
  canvas.style.cssText =
    'display:block;width:100%;height:100%;cursor:grab;touch-action:none;'
  host.appendChild(canvas)
  const camera = new T.PerspectiveCamera(41, 0.99, 0.085, 60)
  const scene = new T.Scene()
  const controls = new OrbitControls(camera, canvas)
  const clock = renderClock()
  clock.update(initial.day, true)
  controls.enablePan = true
  controls.zoomSpeed = 1.65
  const unzoom = zoomGestures(
    canvas,
    (factor) => controls.dollyIn(1 / factor),
    false,
  )
  const keys = cameraKeys((dx, dy, r, f) => {
    if (dx || dy) controls.pan(dx * host.clientWidth, dy * host.clientHeight)
    if (r) controls.rotateLeft(r)
    if (f !== 1) controls.dollyIn(1 / f)
  })
  controls.minDistance = 4.2
  controls.maxDistance = 22
  function reset() {
    keys.stop()
    controls.target.set(0, 0, 0)
    controls.minPolarAngle = 0.05
    controls.maxPolarAngle =
      state.mode === 'base' && state.kind !== 'station' ? 1.52 : Math.PI - 0.05
    camera.position
      .set(
        ...((state.mode === 'planet'
          ? state.body === 'jupiter'
            ? [0, 0.48, 1]
            : [0, 0, 1]
          : state.mode === 'base'
            ? [0.51, 0.64, 1]
            : [-0.56, 0.48, 1]) as [number, number, number]),
      )
      .setLength(9.62)
    controls.update()
  }
  const invalidate = () => {
    if (!disposed && !frame) frame = requestAnimationFrame(render)
  }
  let animate = build(scene, state, invalidate, epoch)
  function render(now: number) {
    frame = 0
    if (!state.paused) {
      invalidate()
      if (last && now - last < 15) return
      if (last) elapsed += Math.min(0.1, (now - last) / 1000)
      last = now
    }
    animate(elapsed, state, clock.read(now))
    renderer.render(scene, camera)
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.zoom = Math.min(1, camera.aspect)
    camera.updateProjectionMatrix()
    invalidate()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', invalidate)
  reset()
  resize()
  return {
    update(s: CloseState) {
      const prev = state
      state = s
      const moved = prev.mode !== s.mode || prev.body !== s.body
      clock.update(s.day, moved || s.paused)
      const changed =
        moved ||
        s.war !== prev.war ||
        s.color !== prev.color ||
        s.level !== prev.level ||
        s.kind !== prev.kind ||
        s.cargoClass !== prev.cargoClass ||
        s.cargoFill !== prev.cargoFill ||
        s.baseCount !== prev.baseCount ||
        (s.mode === 'base' &&
          (Math.floor(s.damage * 4) !== Math.floor(prev.damage * 4) ||
            Math.floor(Math.log10(1 + s.population)) !==
              Math.floor(Math.log10(1 + prev.population))))
      if (moved) {
        epoch = s.day
        elapsed = 0
        last = 0
        reset()
      }
      if (changed) {
        clear(scene)
        animate = build(scene, s, invalidate, epoch)
      }
      if (
        changed ||
        prev.regions !== s.regions ||
        prev.damage !== s.damage ||
        prev.paused !== s.paused ||
        prev.day !== s.day
      )
        invalidate()
      if (s.paused) last = 0
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      keys.dispose()
      unzoom()
      controls.dispose()
      clear(scene)
      renderer.dispose()
      canvas.remove()
    },
  }
}
