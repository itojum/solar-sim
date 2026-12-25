// Game assumptions about local hazards. Event rates and power losses model
// engineering exposure on a particular site, not measured meteorological data.
function surface(
  risk: number,
  reason: string,
  disturbance?: [name: string, frequency: number, powerLoss: number],
) {
  return { risk, reason, disturbance }
}
export const satelliteHazards: Record<string, ReturnType<typeof surface>> = {
  phobos: surface(0.26, '低重力で固定アンカーが脱落', [
    '火星による日食',
    0.15,
    0.35,
  ]),
  deimos: surface(0.28, '微小重力下で着陸船が転覆', [
    '浮遊する砂塵',
    0.09,
    0.16,
  ]),
  amalthea: surface(0.49, '木星の強い放射線で電子機器が故障', [
    '磁気嵐',
    0.22,
    0.36,
  ]),
  himalia: surface(0.33, '岩盤が崩れて発電設備が破損', [
    '微小隕石の衝突',
    0.035,
    0.15,
  ]),
  mimas: surface(0.34, '急斜面で着陸装置が破損', ['環からの氷粒子', 0.1, 0.17]),
  tethys: surface(0.3, '氷床の亀裂で基地の基礎が崩落', [
    '氷粒子の飛来',
    0.12,
    0.13,
  ]),
  dione: surface(0.32, '断層の段差で輸送設備が損壊', [
    'プラズマ流',
    0.08,
    0.18,
  ]),
  rhea: surface(0.29, '低温の氷で掘削機が停止', ['極低温の夜', 0.1, 0.12]),
  hyperion: surface(0.43, '不規則な自転で誘導装置が誤作動', [
    '日照の急変',
    0.22,
    0.38,
  ]),
  iapetus: surface(0.35, '地表の温度差で外壁が破損', ['氷の昇華', 0.07, 0.12]),
  miranda: surface(0.41, '断崖の崩落で建設機械が損壊', [
    '地表の崩落',
    0.035,
    0.23,
  ]),
  ariel: surface(0.35, '氷の谷で建設船が遭難', ['氷原の亀裂', 0.06, 0.15]),
  umbriel: surface(0.38, '極寒で蓄電池が故障', ['長い極夜', 0.09, 0.24]),
  proteus: surface(0.41, '衝突盆地の斜面で建設船が横転', [
    '海王星による日食',
    0.095,
    0.25,
  ]),
  charon: surface(0.4, '極低温で着陸船の制動装置が故障', [
    '極地の霜',
    0.13,
    0.17,
  ]),
  io: surface(0.51, '火山噴火で採掘装置が損壊'),
  ganymede: surface(0.26, '地割れで着陸設備が損壊'),
  europa: surface(0.42, '強い放射線で制御系が停止'),
  callisto: surface(0.24, '氷と岩が混じる地盤で基礎が崩落'),
  titan: surface(0.28, 'メタンの豪雨で建設設備が浸水'),
  enceladus: surface(0.35, '氷粒子の噴出で着陸船が損壊'),
  titania: surface(0.37, '極寒で発電設備が停止'),
  oberon: surface(0.39, '極低温で推進剤の供給機構が故障'),
  triton: surface(0.42, '窒素の噴出で着陸設備が損壊'),
}
