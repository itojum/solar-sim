// One observation per closing, outside the timed interval. A facility
// stopping is distinct from one operator exiting or a settlement being lost.
export function industryStats() {
  const history = new WeakMap()
  let events = 0, recovered = 0, scarce = 0, exposure = 0, idle = 0
  let facilities = 0, multiple = 0, mixed = 0
  return {
    observe(w) {
      facilities = multiple = mixed = 0
      for (const id in w.bases) {
        const b = w.bases[id]
        if (b.status === 'abandoned' || !b.plant) {
          history.delete(b)
          continue
        }
        let rows = history.get(b)
        if (!rows) history.set(b, (rows = Object.create(null)))
        for (const name in b.plots) {
          const p = b.plots[name]
          if (p.item < 0) continue
          facilities++
          let firms = 0
          for (const lot of p.lots) if (lot.owner) firms++
          if (firms > 1) multiple++
          if (p.lots.some(l => l.method !== undefined && !l.stopped) &&
              new Set(p.lots.filter(l => !l.stopped).map(l => l.method)).size > 1)
            mixed++
          const r = rows[name] ??= { last: 0, up: 0, down: 0, active: false, lost: false }
          if (r.last !== w.day - 30) {
            r.up = r.down = 0
            r.active = r.lost = false
          }
          r.last = w.day
          if (r.active) exposure++
          if (p.last === w.day && b.plant.made[p.item] > 0) {
            r.down = 0
            if (++r.up === 3) {
              if (r.lost) recovered++
              r.lost = false
              r.active = true
            }
          } else {
            r.up = 0
            if (r.active && ++r.down === 6) {
              events++
              if (b.plant.stock[p.item] < b.plant.target[p.item]) scarce++
              r.active = false
              r.lost = true
            }
            if (r.lost) idle++
          }
        }
      }
    },
    snapshot: () => ({ events, recovered, scarce, exposure, idle, facilities, multiple, mixed }),
  }
}
