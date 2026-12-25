import { moons } from '../../data/moons'
import * as T from 'three'
import type { CloseState } from '../close'

type P = [number, number, number]
type Tint = string | number
const steel = 0x8599ae,
  hull = 0xdce5ea,
  carbon = 0x25354a,
  iron = 0x475368,
  tile = 0x254578,
  gold = 0xf7ad45,
  plasma = 0xaeefff,
  red = 0xff5533
const yAxis = new T.Vector3(0, 1, 0)
const shapes = {
  box: () => new T.BoxGeometry(),
  tube: () => new T.CylinderGeometry(1, 1, 1, 12),
  bell: () => new T.CylinderGeometry(0.47, 1, 1, 12),
  globe: () => new T.SphereGeometry(1, 16, 10),
  ring: () => new T.TorusGeometry(1, 0.085, 8, 44),
}
type Shape = keyof typeof shapes
type Part = { matrix: T.Matrix4; color: T.Color }

// Batch stationary parts together regardless of paint or orientation.
class Yard {
  private batches = new Map<
    string,
    { parts: Part[]; shape: Shape; lit: boolean }
  >()
  private put(
    shape: Shape,
    color: Tint,
    p: P,
    size: P,
    rotation: P | T.Quaternion,
    lit = false,
  ) {
    const key = shape + (lit ? 'lit' : '')
    if (!this.batches.has(key)) this.batches.set(key, { parts: [], shape, lit })
    const q =
      rotation instanceof T.Quaternion
        ? rotation
        : new T.Quaternion().setFromEuler(new T.Euler(...rotation))
    const matrix = new T.Matrix4().compose(
      new T.Vector3(...p),
      q,
      new T.Vector3(...size),
    )
    this.batches.get(key)!.parts.push({ matrix, color: new T.Color(color) })
  }
  box(c: Tint, p: P, s: P, r: P = [0, 0, 0], lit = false) {
    this.put('box', c, p, s, r, lit)
  }
  dot(c: Tint, p: P, s: number) {
    this.put('globe', c, p, [s, s, s], [0, 0, 0], true)
  }
  ball(c: Tint, p: P, r: number, h = r) {
    this.put('globe', c, p, [r, h, r], [0, 0, 0])
  }
  tank(c: Tint, p: P, r: number, h: number) {
    this.put('tube', c, p, [r, h, r], [0, 0, 0])
  }
  hoop(c: Tint, p: P, r: number, vertical = false, lit = false) {
    this.put(
      'ring',
      c,
      p,
      [r, r, r],
      vertical ? [0, Math.PI / 2, 0] : [Math.PI / 2, 0, 0],
      lit,
    )
  }
  pipe(
    c: Tint,
    a: P,
    b: P,
    r: number,
    shape: 'tube' | 'bell' | 'box' = 'tube',
    lit = false,
  ) {
    const from = new T.Vector3(...a),
      to = new T.Vector3(...b)
    const dir = to.clone().sub(from)
    const p = from.lerp(to, 0.5).toArray()
    const h = dir.length()
    const q = new T.Quaternion().setFromUnitVectors(yAxis, dir.normalize())
    this.put(shape, c, p, [r, h, r], q, lit)
  }
  build() {
    const group = new T.Group()
    const paint = new T.MeshStandardMaterial({
      roughness: 0.54,
      metalness: 0.23,
      flatShading: true,
    })
    const glow = new T.MeshBasicMaterial()
    for (const { shape, parts, lit } of this.batches.values()) {
      const mesh = new T.InstancedMesh(
        shapes[shape](),
        lit ? glow : paint,
        parts.length,
      )
      parts.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, color)
      })
      group.add(mesh)
    }
    return group
  }
}

function array(y: Yard, x: number, h: number, z: number) {
  y.box(steel, [x, h, z], [0.82, 0.04, 0.43])
  for (let j = -2; j <= 2; j++)
    for (const k of [-1, 1])
      y.box(
        tile,
        [x + j * 0.156, h + 0.026, z + k * 0.102],
        [0.145, 0.022, 0.185],
      )
  y.pipe(iron, [x - 0.39, h - 0.05, z], [x + 0.39, h - 0.05, z], 0.035)
}

export function station(s: CloseState) {
  const y = new Yard()
  y.pipe(steel, [-1.4, 0, 0], [1.4, 0, 0], 0.13)
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.265
    y.pipe(
      i % 2 ? hull : s.color,
      [x - 0.115, 0, 0],
      [x + 0.115, 0, 0],
      i % 2 ? 0.18 : 0.15,
    )
    if (!i) continue
    y.pipe(gold, [x, 0.04, 0.15], [x, 0, 0.39], 0.035)
    y.box(steel, [x, 0, 0.39], [0.2, 0.16, 0.15])
    y.dot(plasma, [x, 0, 0.47], 0.034)
  }
  for (const side of [-1, 1]) {
    for (const i of [1, 2]) {
      const x = side * (1.1 + i * 0.51)
      y.pipe(iron, [side * 1.15, 0, 0], [x + 0.43 * side, 0, 0], 0.058)
      for (const z of [-1, 1]) {
        y.pipe(steel, [x, 0, 0], [x, 0, z * 1.85], 0.026)
        for (let k = 1; k <= 3; k++) array(y, x, 0.06, z * (k * 0.47 + 0.08))
      }
    }
    y.hoop(hull, [side * 0.51, 0, 0], 0.88, true)
    y.hoop(s.color, [side * 0.42, 0, 0], 0.9, true)
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3
      y.pipe(
        steel,
        [side * 0.51, 0, 0],
        [side * 0.51, 0.88 * Math.cos(a), 0.88 * Math.sin(a)],
        0.043,
      )
      y.dot(plasma, [side * 0.51, 0.94 * Math.cos(a), 0.94 * Math.sin(a)], 0.03)
    }
    y.dot(red, [side * 2.54, 0, 0], 0.052)
  }
  y.pipe(carbon, [0, -0.67, 0], [0, 0.66, 0], 0.21)
  y.pipe(hull, [0, 0.56, 0], [0, 0.82, 0], 0.34, 'bell')
  y.tank(s.color, [0, 0.85, 0], 0.17, 0.11)
  y.ball(hull, [0, 1.03, 0], 0.23, 0.19)
  if (s.level >= 3) y.hoop(s.color, [0, -0.23, 0], 0.58)
  return y.build()
}

function gun(y: Yard, c: Tint, p: P, k: number) {
  const [x, h, z] = p
  y.tank(carbon, p, 0.18 * k, 0.12 * k)
  y.box(c, [x, h + 0.11 * k, z], [0.31 * k, 0.17 * k, 0.29 * k])
  for (const j of [-1, 1]) {
    const zz = z + j * 0.077 * k
    y.pipe(
      iron,
      [x, h + 0.12 * k, zz],
      [x + 0.6 * k, h + 0.23 * k, zz],
      0.032 * k,
    )
    y.pipe(
      hull,
      [x + 0.48 * k, h + 0.21 * k, zz],
      [x + 0.59 * k, h + 0.23 * k, zz],
      0.045 * k,
    )
    y.dot(gold, [x - 0.16 * k, h + 0.11 * k, zz], 0.029 * k)
  }
}

function drone(y: Yard, x: number, h: number, z: number, c: Tint) {
  y.pipe(hull, [x - 0.2, h, z], [x + 0.32, h, z], 0.12, 'bell')
  for (const j of [-1, 1]) {
    y.box(
      iron,
      [x - 0.08, h, z + 0.16 * j],
      [0.22, 0.058, 0.29],
      [0, -j * 0.4, 0],
    )
    y.dot(c, [x - 0.15, h, z + 0.27 * j], 0.03)
  }
  y.dot(plasma, [x - 0.22, h, z], 0.081)
}

export function fleet(s: CloseState) {
  const y = new Yard(),
    c = s.color
  const military = s.kind === 'warship',
    colony = s.kind === 'colony'
  const accent = parseInt(c.slice(-2), 16) % 2 ? hull : steel
  const carrier = military && s.level >= 4
  // Backbone, stepped command deck and segmented prow
  y.box(iron, [0, 0, 0], [4.4, 0.52, 0.51])
  for (let i = -5; i < 6; i++) {
    const x = i * 0.35
    y.box(accent, [x, 0.26, 0], [0.32, 0.16, 0.48])
    y.box(carbon, [x, -0.26, 0], [0.31, 0.19, 0.58])
    for (const j of [-1, 1]) {
      y.pipe(
        steel,
        [x - 0.17, -0.26, 0.28 * j],
        [x + 0.17, 0.26, 0.28 * j],
        0.026,
      )
      y.dot(plasma, [x, -0.26, 0.29 * j], 0.019)
    }
  }
  y.pipe(hull, [1.26, 0, 0], [2.47, 0, 0], 0.52, 'bell')
  y.pipe(c, [1.58, 0, 0], [1.79, 0, 0], 0.461)
  y.pipe(iron, [2.22, 0, 0], [2.24, 0, 0], 0.32)
  y.pipe(carbon, [2.42, 0, 0], [2.61, 0, 0], 0.24)
  y.box(accent, [1.25, 0.4, 0], [0.56, 0.47, 0.46])
  y.box(carbon, [1.31, 0.6, 0], [0.54, 0.23, 0.68])
  y.box(plasma, [1.33, 0.61, 0], [0.54, 0.054, 0.69], [0, 0, 0], true)
  y.box(c, [1.29, 0.74, 0], [0.64, 0.08, 0.72])
  y.tank(steel, [1.18, 0.9, 0], 0.022, 0.29)
  y.dot(red, [1.18, 1.05, 0], 0.041)
  if (military) {
    y.box(steel, [-0.26, 0.03, 0], [2.79, 0.85, 1.41])
    for (const j of [-1, 1]) {
      y.box(carbon, [-0.47, 0.08, j * 0.68], [2.36, 0.62, 0.42])
      y.box(hull, [1, 0.04, j * 0.61], [1.61, 0.47, 0.34], [0, 0.22 * j, 0])
      for (let i = 0; i < 6; i++) {
        const x = -1.46 + 0.411 * i
        y.box(
          i === 1 ? c : hull,
          [x, 0.15, j * 0.62],
          [0.362, 0.73, 0.44],
          [0.27 * j, 0, 0],
        )
        y.box(iron, [x, 0.11, j * 0.87], [0.27, 0.18, 0.09])
        y.dot(plasma, [x, 0.11, j * 0.93], 0.027)
      }
      if (carrier) {
        y.box(carbon, [-0.57, 0.48, 0.74 * j], [2.74, 0.09, 0.67])
        for (let i = -2; i <= 2; i++)
          y.box(
            gold,
            [i * 0.5 - 0.58, 0.54, 0.95 * j],
            [0.24, 0.026, 0.023],
            [0, 0, 0],
            true,
          )
        drone(y, 0.37, 0.88, j * 1.34, c)
        drone(y, -1.2, 1.24, j * 1.92, c)
      } else gun(y, accent, [1.14, 0.32, 0.53 * j], 0.81)
    }
    for (let i = 0; i < Math.min(s.level + 1, 3); i++)
      gun(y, c, [0.39 - 0.85 * i, 0.46, 0], 1)
  } else if (colony) {
    for (let i = 0; i < 3; i++) {
      const x = -1.22 + i * 0.72
      for (let j = 0; j < 3; j++)
        y.hoop(j === 1 ? c : hull, [x + j * 0.145, 0, 0], 0.91, true)
      for (let j = 0; j < 10; j++) {
        const a = j * Math.PI * 0.2
        const h = Math.cos(a),
          z = Math.sin(a)
        y.pipe(steel, [x + 0.145, 0, 0], [x + 0.145, h * 0.87, z * 0.87], 0.039)
        y.box(
          plasma,
          [x + 0.145, h * 0.987, z * 0.987],
          [0.058, 0.032, 0.26],
          [a, 0, 0],
          true,
        )
      }
    }
  } else {
    // A return voyage retains the same rack even when no boxes are loaded.
    const bays = [2, 3, 4, 5][s.cargoClass ?? 3] ?? 5
    const rows = s.cargoClass === 0 ? 1 : s.cargoClass === 3 ? 5 : 3
    const loaded = Math.ceil((s.cargoFill ?? 1) * bays * rows * 2)
    const depth = 0.39
    for (const j of [-1, 1]) {
      const z = 0.53 * j
      for (const sign of [-1, 1]) {
        y.box(
          steel,
          [-0.26, (sign * rows * depth) / 2, z],
          [bays * 0.48, 0.035, 0.49],
        )
      }
      for (let i = 0; i < bays; i++) {
        const x = (i - (bays - 1) / 2) * 0.48 - 0.26
        y.box(iron, [x + 0.23, 0, z], [0.034, depth * rows, 0.49])
        for (let row = 0; row < rows; row++) {
          // Fill opposite sides in pairs, starting at the spine.
          if (2 * (row * bays + i) + (j > 0 ? 1 : 0) >= loaded) continue
          const h = Math.ceil(row / 2) * (row % 2 ? 1 : -1) * depth
          y.box(
            (i + row) % 3 === 0 ? c : i % 2 ? gold : hull,
            [x, h, z],
            [0.43, 0.345, 0.45],
          )
          for (let l = -1; l <= 1; l++)
            y.box(iron, [x + l * 0.105, h, 0.758 * j], [0.025, 0.277, 0.021])
        }
      }
    }
  }
  for (const side of [-1, 1]) {
    y.box(iron, [-1.81, 0, side * 0.72], [0.56, 0.34, 1.24])
    y.box(
      c,
      [-1.81, 0.22, side * 1.05],
      [0.41, 0.54, 0.111],
      [side * 0.2, 0, 0],
    )
    for (let i = 0; i < s.level; i++)
      y.box(
        steel,
        [-1.97 + i * 0.081, 0.15, side * 1.11],
        [0.05, 0.65, 0.25],
        [side * 0.2, 0, 0],
      )
  }
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.487
    y.pipe(hull, [-2.16, 0, z], [-1.61, 0, z], 0.236)
    y.pipe(carbon, [-2.43, 0, z], [-2.16, 0, z], 0.224, 'bell')
    y.pipe(plasma, [-2.44, 0, z], [-2.42, 0, z], 0.185, 'tube', true)
    y.pipe(
      c,
      [-2.46, 0, z],
      [-2.94 - (i % 2) * 0.18, 0, z],
      0.095,
      'bell',
      true,
    )
  }
  return y.build()
}

export function colony(s: CloseState) {
  if (s.kind === 'station') return station(s)
  const y = new Yard(),
    c = s.color
  const earth = s.body === 'earth'
  const stone =
    moons[s.body]?.color ??
    (earth ? 0x395766 : s.body === 'mars' ? 0x925844 : 0x646474)
  // Terraced foundation and landing lights
  y.tank(stone, [0, -0.49, 0], 2.87, 0.42)
  y.tank(iron, [0, -0.73, 0], 2.57, 0.12)
  y.tank(carbon, [0, -0.26, 0], 2.44, 0.12)
  y.tank(iron, [0, -0.17, 0], 2.29, 0.1)
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18
    const x = Math.cos(a),
      z = Math.sin(a)
    y.box(
      stone,
      [x * 2.56, -0.34, z * 2.56],
      [0.38, 0.35, 0.39],
      [Math.sin(i) * 0.54, -a, 0.5],
    )
    y.box(
      i % 3 ? steel : c,
      [x * 2.17, -0.12, z * 2.17],
      [0.08, 0.03, 0.28],
      [0, -a, 0],
      i % 3 === 0,
    )
    y.tank(carbon, [x * 2.01, -0.114, z * 2.01], 0.04, 0.019)
    y.dot(plasma, [x * 2.01, -0.085, z * 2.01], 0.022)
  }
  // Population controls the skyline, while siege damage disables windows.
  const developed = Math.floor(Math.log10(s.population + 1))
  for (let i = 0; i < Math.min(13, developed * 2 - 5); i++) {
    const x = (i - 6) * 0.227,
      z = -2.09 + x * x * 0.19
    const h =
      (0.28 + 0.143 * ((i * 7) % 5)) * (1 - Math.floor(4 * s.damage) * 0.19)
    y.box(i % 2 ? hull : steel, [x, h / 2 - 0.1, z], [0.194, h, 0.16])
    for (let k = 0.06; k < h - 0.11; k += 0.11) {
      y.box(
        s.damage > 0.25 ? carbon : plasma,
        [x, k, z + 0.082],
        [0.146, 0.024, 0.013],
        [0, 0, 0],
        s.damage <= 0.25,
      )
    }
  }
  if (s.body === 'io') {
    for (let i = -1; i < 2; i++) {
      y.box(iron, [i * 0.42, 0.05, 0], [0.31, 0.32, 0.92])
      for (const side of [-1, 1]) {
        y.pipe(
          gold,
          [i * 0.42, 0.16, side * 0.39],
          [i * 0.6, 0.82, side * 0.23],
          0.054,
        )
        y.pipe(
          steel,
          [i * 0.6, 0.82, side * 0.23],
          [i * 0.6, 0.12, side * 0.76],
          0.033,
        )
        y.dot(red, [i * 0.6, 0.85, side * 0.23], 0.044)
      }
    }
  }
  // Joined living modules with geodesic ribs
  const habitats: P[] = [
    [0, 0, 0],
    [-1, 0, 0.74],
    [0.9, 0, 0.78],
    [0.54, 0, -0.96],
    [-0.67, 0, -0.81],
  ]
  for (const [x, h, z] of habitats.slice(
    0,
    s.body === 'io'
      ? 0
      : Math.max(
          1,
          Math.min(5, s.level + Math.floor(developed / 3)) -
            Math.floor(4 * s.damage),
        ),
  )) {
    const r = x ? 0.398 : 0.641
    if (x) y.pipe(hull, [0, 0.05, 0], [x, h + 0.05, z], 0.106)
    y.tank(steel, [x, 0.02, z], r, 0.265)
    y.tank(c, [x, 0.079, z], r * 1.01, 0.072)
    y.ball(tile, [x, 0.16, z], r * 0.946)
    y.hoop(hull, [x, 0.16, z], r)
    y.hoop(plasma, [x, 0.465 * r + 0.16, z], r * 0.848, false, true)
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5
      const xx = Math.sin(a) * r,
        zz = Math.cos(a) * r
      y.pipe(
        hull,
        [x + xx, 0.16, z + zz],
        [x + xx * 0.72, 0.16 + r * 0.7, z + zz * 0.72],
        0.019,
      )
      y.pipe(
        hull,
        [x + xx * 0.72, 0.16 + r * 0.7, z + zz * 0.72],
        [x, 0.16 + r, z],
        0.019,
      )
    }
    y.tank(c, [x, 0.16 + r, z], r * 0.18, 0.067)
  }
  // Photovoltaic fields
  for (const x of [-0.52, 0.49])
    for (let i = 0; i < 2; i++) {
      const z = 1.35 + i * 0.48
      array(y, x, 0.17, z)
      y.tank(hull, [x, 0.018, z], 0.042, 0.275)
    }
  // Fuel cracking towers
  for (let i = 0; i < 3; i++) {
    const x = -1.52,
      z = -0.41 + 0.42 * i,
      h = 0.72 - i * 0.1
    y.tank(hull, [x, h * 0.5 - 0.05, z], 0.195, h)
    y.ball(steel, [x, h - 0.035, z], 0.193, 0.14)
    for (const dy of [0.36, 0.78])
      y.tank(c, [x, h * dy - 0.05, z], 0.199, 0.052)
    y.pipe(gold, [x, h + 0.09, z], [-1.23, h + 0.09, z], 0.025)
    y.pipe(gold, [-1.23, h + 0.09, z], [-1.23, -0.1, z], 0.025)
  }
  // Excavator, pit and shipyard
  for (let i = 0; i < 4; i++)
    y.tank(
      i % 2 ? carbon : steel,
      [1.54, -0.111 + i * 0.024, 0.33],
      0.42 - i * 0.075,
      0.032,
    )
  y.box(gold, [1.26, 0.09, -0.16], [0.38, 0.32, 0.39])
  y.pipe(gold, [1.26, 0.24, -0.18], [1.34, 0.74, 0.11], 0.067)
  y.pipe(steel, [1.34, 0.74, 0.11], [1.59, 0.13, 0.35], 0.053)
  y.box(gold, [1.59, 0.14, 0.35], [0.17, 0.17, 0.17], [0.4, 0, 0])
  y.box(steel, [0.09, -0.014, -1.47], [1.28, 0.19, 0.51])
  for (const x of [-0.49, 0.53]) {
    y.box(gold, [x, 0.41, -1.69], [0.085, 0.97, 0.085])
    y.box(steel, [x, 0.89, -1.44], [0.089, 0.069, 0.64])
    y.dot(red, [x, 0.95, -1.7], 0.035)
  }
  drone(y, 0.06, 0.3, -1.43, c)
  if (earth || s.level >= 3) {
    const x = -1.19,
      z = -0.94
    y.pipe(steel, [x, -0.11, z], [x, 1.51, z], 0.23, 'bell')
    y.tank(hull, [x, 1.64, z], 0.26, 0.33)
    y.tank(c, [x, 1.64, z], 0.265, 0.075)
    y.tank(steel, [x, 2.28, z], 0.021, 1.06)
    y.tank(hull, [x, 2.54, z], 0.094, 0.27)
    y.dot(red, [x, 2.86, z], 0.043)
  }
  if (s.war || s.level >= 2) gun(y, c, [1.43, 0.04, -0.89], 0.89)
  if (s.level >= 4) gun(y, hull, [-1.49, 0.08, 1.13], 1)
  const base = y.build()
  base.position.y = -0.39
  return base
}

// Reuse one beam geometry and shift the attacking craft together with the shot.
export function skirmish() {
  const f = new Yard(),
    group = new T.Group()
  for (let i = -1; i <= 1; i++) {
    drone(f, -1.2 + i * 1.17, 1.81, 1.48, red)
    f.pipe(
      iron,
      [-1.2 + i * 1.17, 1.65, 1.48],
      [-0.79 + i * 1.17, 1.65, 1.48],
      0.054,
    )
  }
  const attackers = f.build()
  const laser = new T.Mesh(
    new T.CylinderGeometry(0.009, 0.009, 1, 6),
    new T.MeshBasicMaterial({
      color: 0xff8c59,
      transparent: true,
      blending: T.AdditiveBlending,
    }),
  )
  const flash = new T.Mesh(
    new T.SphereGeometry(0.14, 10, 6),
    new T.MeshBasicMaterial({ color: 0xffb859 }),
  )
  group.add(attackers, laser, flash)
  const animate = (t: number) => {
    attackers.position.x = 0.77 * Math.sin(t)
    attackers.position.y = 0.17 * Math.cos(2 * t)
    const i = (Math.floor(2 * t) % 3) - 1
    const src = attackers.position
      .clone()
      .add(new T.Vector3(-1.2 + i * 1.17, 1.65, 1.48))
    const end = new T.Vector3(i * 0.62, 0.31, 0)
    laser.position.lerpVectors(src, end, 0.5)
    laser.scale.y = src.distanceTo(end)
    laser.quaternion.setFromUnitVectors(yAxis, src.sub(end).normalize())
    laser.material.opacity = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 4), 4)
    flash.position.copy(end)
    flash.scale.setScalar(0.11 + laser.material.opacity)
  }
  return { group, animate }
}
