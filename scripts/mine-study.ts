import type { Base, World, Business } from '../src/sim/types'
import { entryYield, sustainedSales } from '../src/sim/entry'
import { investable } from '../src/sim/investmentCash'
import { shareOf } from '../src/sim/plots'
import { basicRate } from '../src/sim/basicCatalog'

export function mines(w: World, country: string) {
  const totals: Record<string, Record<string, number>> = {}
  const periods: Record<string, unknown>[] = []
  const region = (b: Base) =>
    b.ownerId === country && b.bodyId === 'earth' ? 'india' : b.bodyId
  function add(b: Base, k: string, n = 1) {
    const row = (totals[region(b)] ??= {})
    row[k] = (row[k] ?? 0) + n
  }
  Object.assign(globalThis, {
    investment: (b: Base, x: Business, n: number) => {
      if (x === b.businesses?.採掘場) add(b, 'equipment', n)
    },
    worn: (b: Base, key: string, n: number) => {
      if (key === '採掘場') add(b, 'depreciation', n)
    },
    entry: (b: Base, min: number, winner: string) => {
      const p = b.plots?.採掘場,
        x = b.businesses?.採掘場
      const reason =
        !p || !x
          ? 'missing'
          : p.last !== w.day
            ? 'stale'
            : p.streak < 36
              ? 'streak'
              : !p.track || p.track.years.length < 3
                ? 'history'
                : !sustainedSales(p, min)
                  ? 'sales'
                  : investable(x) < p.book * 0.4
                    ? 'cash'
                    : x.reserves < p.book * 0.4 + 6 * (x.payroll ?? 0)
                      ? 'payroll'
                      : entryYield(b, '採掘場', w.day) <= 1 / 60
                        ? 'return'
                        : winner === '採掘場'
                          ? 'won'
                          : 'outbid'
      add(b, 'entry.' + reason)
    },
    branchBuild: (b: Base, name: string, n: number) => {
      if (name === '採掘場') add(b, 'companyEquipment', n)
    },
    wish: (
      b: Base,
      to: Base,
      wishing: number,
      intake: number,
      free: number,
      seats: number,
    ) => {
      if (b.bodyId !== 'earth' || !['moon', 'mars'].includes(to.bodyId)) return
      let n = Math.max(0, wishing)
      add(to, 'wishes', n)
      add(to, 'intakeLimit', (n = Math.min(n, Math.max(0, intake))))
      add(to, 'bedLimit', (n = Math.min(n, Math.max(0, free))))
      add(to, 'seatLimit', Math.min(n, seats))
    },
    land: (
      mode: string,
      result: string,
      b: Base | undefined,
      n: number,
      from: string,
    ) => {
      if (
        b &&
        mode === '移住船' &&
        result === '到着' &&
        w.bases[from]?.bodyId === 'earth'
      )
        add(b, 'arrived', n)
    },
  })
  function capture() {
    for (const b of Object.values(w.bases)) {
      const x = b.businesses?.採掘場,
        p = b.plant,
        lots = b.plots?.採掘場
      if (
        !x ||
        !p ||
        b.status === 'abandoned' ||
        b.unmanned ||
        !['india', 'moon', 'mars'].includes(region(b))
      )
        continue
      const owners = new Set(
        Object.values(w.companies ?? {})
          .filter(
            (c) =>
              !c.closed &&
              c.branches.some((r) => r.base === b.id && r.name === '採掘場'),
          )
          .map((c) => c.id),
      )
      const active =
        lots && x.state !== '閉鎖' && x.state !== '休止'
          ? lots.lots.filter((l) => owners.has(l.owner) && !l.stopped)
          : []
      const workers = x.workers ?? 0
      const ratio = lots ? active.reduce((n, l) => n + shareOf(lots, l), 0) : 0
      const staffed = workers >= 0.8 * (x.openings ?? 0)
      const sales = p.forecast?.[1] ?? 0
      const replenishment = Math.max(0, b.reserves.metal - b.stock.metal) / 2
      const capacity = p.available?.[1] ?? 0
      const margin =
        p.price[1] - (p.freight?.[1] ?? 0) - (p.productionCost?.[1] ?? 0)
      const hires = Object.fromEntries(
        Object.entries(b.businesses!)
          .filter(([, x]) => x.hired)
          .map(([name, x]) => [name, x.hired]),
      )
      periods.push({
        day: w.day,
        id: b.id,
        region: region(b),
        workers,
        hires,
        graduates: b.occupations?.graduates,
        outgoing: b.demography?.recent.at(-1)?.[5],
        tools: x.expansion ?? 0,
        rate: basicRate(b, 1),
        plots: lots?.lots.length ?? 0,
        branches: owners.size,
        operating: active.length,
        attributed: workers * ratio,
        staffed,
        sales,
        replenishment,
        capacity,
        margin,
        digging: p.digging?.[1],
        material: p.stock[33],
        workInProgress: b.construction?.target === 1,
        held: b.capital?.pending,
      })
      add(b, 'months')
      if (!staffed) add(b, 'shortCrew')
      if (margin > 0 && sales > capacity) add(b, 'ordersOver')
      if (margin > 0 && sales <= capacity && sales + replenishment > capacity)
        add(b, 'storeOver')
      if (!p.stock[33]) add(b, 'emptyMaterial')
      if (b.construction?.target === 1) add(b, 'building')
      add(b, 'hired', x.hired ?? 0)
      add(b, 'graduates', b.occupations?.graduates ?? 0)
      add(b, 'branches', owners.size)
      add(b, 'operating', active.length)
      add(b, 'outgoing', b.demography?.recent.at(-1)?.[5] ?? 0)
    }
  }
  return { totals, periods, capture }
}
