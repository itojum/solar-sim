import * as T from 'three'
import type { CloseState } from '../close'

export function prosperity(r: CloseState['regions'][number]) {
  return (
    Math.min(1, Math.sqrt(r.population / 1e9) * (0.56 + r.level * 0.12)) *
    (1 - r.damage)
  )
}

// One equirectangular lookup per fragment, independent of region count.
// The packed map stores cloud amount, remaining illumination and damage.
export function forecastMap(earth: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const c = canvas.getContext('2d', { alpha: false })!
  const texture = new T.CanvasTexture(canvas)
  texture.wrapS = T.RepeatWrapping
  texture.generateMipmaps = false
  texture.minFilter = T.LinearFilter
  let previous: CloseState['regions'] | undefined
  function update(regions: CloseState['regions']) {
    if (previous === regions) return
    previous = regions
    c.fillStyle = earth ? '#808000' : '#800000'
    c.fillRect(0, 0, 512, 256)
    for (const r of regions) {
      const { lat, lon, cloud, precipitation } = r.weather
      const x = ((lon + 180) * 512) / 360,
        y = ((90 - lat) * 256) / 180
      const color =
        'rgb(' +
        [
          Math.min(255, Math.round((cloud + 0.13 * precipitation) * 255)),
          earth ? Math.round(255 * prosperity(r)) : 0,
          Math.round(255 * r.damage),
        ].join(',') +
        ')'
      for (const xx of [x - 512, x, x + 512]) {
        if (xx < -100 || xx > 612) continue
        c.save()
        c.translate(xx, y)
        c.scale(1 / Math.max(0.45, Math.cos((lat * Math.PI) / 180)), 1)
        const patch = c.createRadialGradient(0, 0, 3, 0, 0, 41)
        patch.addColorStop(0, color)
        patch.addColorStop(0.39, color)
        patch.addColorStop(1, 'transparent')
        c.fillStyle = patch
        c.fillRect(-41, -41, 82, 82)
        c.restore()
      }
    }
    if (!earth) {
      c.globalCompositeOperation = 'lighter'
      for (const {
        weather: { lat, lon },
        population,
        damage,
        level,
      } of regions) {
        const power =
          Math.min(1, Math.log10(population + 1) * (0.095 + 0.02 * level)) *
          (1 - damage)
        c.fillStyle = 'rgb(0,' + Math.round(power * 255) + ',0)'
        for (let i = 0; i < 1 + level * power; i++) {
          const x = (((lon + 180) * 512) / 360 + 3 * Math.sin(8 * i)) % 512
          const y = ((90 - lat) * 256) / 180 + 2 * Math.sin(5 * i)
          c.fillRect(x, y, 1.2, 1.2)
        }
      }
      c.globalCompositeOperation = 'source-over'
    }
    texture.needsUpdate = true
  }
  update([])
  return { texture, update }
}

export function conditions(s: CloseState) {
  const w = s.weather
  const plume = /噴泉|間欠泉|火山噴煙|溶岩流/.test(w.name)
  const snow = w.name.includes('雪') || plume,
    dust = /砂|強風/.test(w.name),
    storm = /嵐|吹雪|暴風|強風/.test(w.name)
  const rain = w.name.includes('雨')
  const density = dust
    ? storm
      ? 0.95
      : 0.45
    : snow || rain || storm
      ? Math.max(0.2, w.precipitation)
      : 0
  const tint =
    s.body === 'io'
      ? 0xff8428
      : w.name.includes('メタン')
        ? 0xffda98
        : w.name.includes('放射線')
          ? 0xda9bff
          : dust
            ? 0xf3ab6a
            : snow
              ? 0xffffff
              : w.name.includes('酸')
                ? 0xd6eb81
                : 0x95cfff
  return { snow, dust, storm, rain, density, tint, plume }
}

// Animated weather and damage are updated in-place without rebuilding the base.
export function atmosphere(key: T.DirectionalLight, scene: T.Scene) {
  const drops = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    640,
  )
  drops.frustumCulled = false
  drops.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const embers = new T.InstancedMesh(
    new T.IcosahedronGeometry(),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
    48,
  )
  embers.frustumCulled = false
  scene.add(drops, embers)
  const particle = new T.Object3D()
  function place(
    batch: T.InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
  ) {
    particle.position.set(x, y, z)
    particle.updateMatrix()
    batch.setMatrixAt(i, particle.matrix)
  }
  return (s: CloseState, t: number) => {
    const { snow, dust, storm, density, tint, plume } = conditions(s)
    const { cloud, temp, name } = s.weather
    key.intensity = name.includes('夜') ? 0.1 : 2.6 - cloud * 1.65
    key.color.setHex(
      dust ? 0xff9955 : temp < 0 ? 0xbadfff : temp > 34 ? 0xffcc92 : 0xfff2d5,
    )
    drops.count = Math.round(640 * density)
    drops.material.color.setHex(tint)
    drops.material.opacity = dust ? 0.53 : snow ? 0.88 : 0.66
    particle.scale.set(
      ...((snow
        ? [0.027, 0.027, 0.027]
        : dust
          ? [0.09, 0.019, 0.019]
          : [0.009, 0.136, 0.009]) as [number, number, number]),
    )
    particle.rotation.z = storm && !dust ? 0.57 : 0.19
    const wind = dust ? 4 : storm ? 2.5 : 0.37,
      fall = snow ? 0.68 : dust ? 0.24 : 4.8
    for (let i = 0; i < drops.count; i++) {
      const x = ((i * 1.673 + t * wind) % 5.4) - 2.7,
        z = ((i * 3.20297) % 5.4) - 2.7
      if (plume) {
        const p = (i * 0.328 + t * 0.67) % 1
        place(
          drops,
          i,
          1.64 + p * Math.cos(i),
          -0.34 + 7.8 * p * (1 - p),
          0.61 + p * Math.sin(i),
        )
      } else place(drops, i, x, 2.7 - ((i * 1.083 + t * fall) % 3.22), z)
    }
    drops.instanceMatrix.needsUpdate = true
    embers.count = Math.ceil(48 * s.damage)
    for (let i = 0; i < embers.count; i++) {
      const h = (i * 0.331 + t * 0.76) % 1
      particle.scale.setScalar(0.054 + h * 0.109)
      place(
        embers,
        i,
        (i % 2 ? 1 : -1.55) + h * 0.31,
        0.11 + h * 1.23,
        0.37 + 0.13 * Math.sin(i),
      )
      embers.setColorAt(
        i,
        new T.Color(h < 0.28 ? 0xff6316 : h < 0.56 ? 0x654139 : 0x414957),
      )
    }
    embers.instanceMatrix.needsUpdate = true
    if (embers.instanceColor) embers.instanceColor.needsUpdate = true
  }
}
