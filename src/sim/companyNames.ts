import {
  localBrands,
  regionBrands,
  cultureKeys,
  cityBrands,
  industries,
  hispanic,
  cityFounders,
} from '../data/companyNames'
import { regions, type RegionId } from '../data/regions'
import type { Company } from './companies'
import type { World } from './types'

export type Identity = {
  name: string
  reading: string
  founder: string
  city: string
  culture: RegionId
}
const regionByCity = new Map<string, RegionId>()
for (const key of Object.keys(regions) as RegionId[])
  for (const city of regions[key].cities) regionByCity.set(city.name, key)

export function registerIdentity(w: World, f: Company) {
  if (f.identity) return
  const b = w.bases[f.home],
    city = b?.name ?? f.home
  const culture =
    regionByCity.get(city) ?? w.factions[f.country]?.region ?? '北アメリカ'
  // Isolate the name stream from economic decisions and later rule changes.
  let value = w.seed >>> 0
  for (const c of [f.id, city, f.specialty].join('/'))
    value = Math.imul(value ^ c.charCodeAt(0), 16777619) >>> 0
  function pick<T>(a: readonly T[]) {
    value = (Math.imul(1664525, value) + 1013904223) >>> 0
    return a[Math.floor((value / 2 ** 32) * a.length)]
  }
  const options = regions[culture].people
  const [given, family] =
    cityFounders[city] ??
    (culture === 'ロシア' ? pick(options) : options[cultureKeys[city] ?? 0])
  const last = pick(family)
  const japanese = culture === '日本' && !cityFounders[city]
  const chinese = culture === '中国' || city === '台北'
  const asian = japanese || chinese
  const founder = asian
    ? last + pick(given)
    : city === 'ソウル'
      ? last + '・' + pick(given)
      : pick(given) + '・' + last
  const spanish =
    city === 'メキシコシティ' ||
    (culture === '南アメリカ' && city !== 'サンパウロ')
  const pool = [
    ...(cityBrands[city] ?? (spanish ? hispanic : regionBrands[culture])),
  ]
  if (localBrands[city]) pool.push(localBrands[city], localBrands[city])
  if (japanese) {
    const i = family.indexOf(last)
    pool.push([
      last,
      ['サトウ', 'タナカ', 'タカハシ', 'ヤマモト', 'スズキ', 'コバヤシ'][i] ??
        last,
    ])
  }
  const words =
    industries.find(([pattern]) => pattern.test(f.specialty)) ??
    industries[industries.length - 1]
  const [industry, reading] = words[japanese ? 1 : chinese ? 2 : 3]
  let [stem, kana] = pick(pool)
  if (b && (b.bodyId !== 'earth' || b.kind === 'station' || b.ring)) {
    const [local, sound] =
      b.bodyId === 'moon'
        ? ['静海', 'セイカイ']
        : b.bodyId === 'mars'
          ? ['赤嶺', 'アカミネ']
          : ['星環', 'セイカン']
    const [orbit, say] =
      b.bodyId === 'moon'
        ? ['Lunar', 'ルナ']
        : b.bodyId === 'mars'
          ? ['Mars', 'マーズ']
          : ['Orbital', 'オービタル']
    stem = asian ? local + stem : stem + ' ' + orbit
    kana = asian ? sound + kana : kana + '・' + say
  }
  const prefix =
    city === 'パリ' || city === 'キンシャサ'
      ? 'Groupe '
      : spanish || city === 'サンパウロ'
        ? 'Grupo '
        : city === 'ローマ'
          ? 'Gruppo '
          : ''
  const brand = prefix
    ? prefix + stem
    : culture === 'ロシア'
      ? 'Группа ' + stem
      : stem + (asian ? '' : ' ') + industry
  const sound = prefix
    ? (prefix === 'Groupe '
        ? 'グループ'
        : prefix === 'Gruppo '
          ? 'グルッポ'
          : 'グルポ') +
      '・' +
      kana
    : culture === 'ロシア'
      ? 'グルッパ・' + kana
      : kana + (asian ? '' : '・') + reading
  const reserved = new Set(
    Object.values(w.companies ?? {}).map((q) => q.identity?.name),
  )
  let suffix = ''
  for (let n = 2; reserved.has(brand + suffix); n++) suffix = ' ' + n
  f.identity = {
    name: brand + suffix,
    reading: sound + suffix,
    founder,
    city,
    culture,
  }
}
export function restoreIdentities(w: World) {
  for (const id in w.companies) registerIdentity(w, w.companies[id])
}
