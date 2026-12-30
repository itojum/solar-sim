import type { liveWorld } from '../wasm/live'
import { companyValues, valuesOf, type CompanyValues } from './companyValues'
import { firstFactory } from './factories'
import type { Workshop } from './plots'
import type { Base, World } from './types'

const methods = [undefined, '標準', '省電力'] as const
const header = 5
const stride = 8

// One review after all meters close. Only eligible operators initialize
// persistent company preferences, including those missing in older saves.
export function modeMonth(
  live: ReturnType<typeof liveWorld>,
  w: World,
  sites: Base[],
) {
  const workshops: Workshop[] = []
  const owners: Base[] = []
  let words = 0
  for (const b of sites) {
    for (const name of b.factories ?? []) {
      const shop = b.plots?.[name]
      if (
        !shop ||
        shop.item < firstFactory ||
        !(shop.lots.length > 1 || shop.lots[0]?.method)
      )
        continue
      workshops.push(shop)
      owners.push(b)
      words += header + stride * shop.lots.length
    }
  }
  if (!words) return
  const result = live.ledger(243, words, (d) => {
    let k = 0
    for (let j = 0; j < workshops.length; j++) {
      const { item, lots } = workshops[j]
      const b = owners[j]
      d[k++] = lots.length
      d[k++] = b.stock.energy
      d[k++] = b.reserves.energy
      d[k++] = b.plant!.stock[item]
      d[k++] = b.plant!.target[item]
      let fallback: CompanyValues | undefined
      for (const l of lots) {
        if (lots.length < 2 || l.stopped) {
          d[k] = 0
          k += stride
          continue
        }
        const f = w.companies?.[l.owner]
        const v = f
          ? valuesOf(w.seed, f)
          : (fallback ??= companyValues(w.seed, b.id + '/' + item))
        d[k++] = 1
        d[k++] = l.employer?.reserves ?? 0
        d[k++] = l.employer?.payroll ?? 0
        d[k++] = l.result
        d[k++] = l.sales
        d[k++] = v.caution
        d[k++] = v.horizon
        d[k++] = v.publicGood
      }
    }
  })
  let k = 0
  for (const shop of workshops) {
    k += header
    for (const l of shop.lots) {
      l.method = methods[result[k]]
      k += stride
    }
  }
}
