// Production React, mounted in a fresh renderer for each panel.
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Chronicle, CityHistory } from '../src/ui/Chronicle'
import { cityIndex } from '../src/worker/cityHistory'
import type { World } from '../src/sim/types'
import '../src/index.css'
import '../src/ui/analysis.css'

const w: World = JSON.parse(document.getElementById('world')!.textContent!)
const city = location.hash === '#city'
const host = document.getElementById('root')!
const root = createRoot(host)
const bases = Object.values(w.bases)
const first =
  bases.find((b) => b.name.includes('みらい') && b.bodyId === 'callisto') ??
  bases[0]
const second = bases.find((b) => b.name.includes('イパネマ')) ?? bases[1]
const noop = () => {}
const heap = () =>
  (performance as Performance & { memory: { usedJSHeapSize: number } }).memory
    .usedJSHeapSize
const initial = heap()
let peak = initial
function time(fn: () => void) {
  const t = performance.now()
  flushSync(fn)
  host.getBoundingClientRect()
  const elapsed = performance.now() - t
  peak = Math.max(peak, heap())
  return elapsed
}
const show = (id: string) =>
  time(() =>
    root.render(
      city ? (
        <CityHistory w={w} id={id} select={noop} jump={noop} />
      ) : (
        <Chronicle w={w} actor={id} jump={noop} />
      ),
    ),
  )
const load = show(first.id)
const switches = []
for (let i = 0; i < 5; i++) {
  switches.push(show(second.id), show(first.id))
}
const search = (value: string) =>
  time(() => {
    const input = host.querySelector('input[type=search]')!
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const queries = []
if (host.querySelector('input[type=search]')) {
  for (let i = 0; i < 5; i++) queries.push(search('再入植'), search('放棄'))
  search('')
}
const tasks = []
if (host.querySelector('input[type=search]')) {
  if (!city) tasks.push(search('を建設'), search('に再入植'))
  tasks.push(show(second.id))
  if (host.querySelector('input[type=search]'))
    tasks.push(search('を封鎖'), search('から独立'))
}
const median = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? null
const result = {
  city,
  entries: w.chronicle.length,
  load,
  switch: median(switches),
  search: median(queries),
  taskMs: tasks,
  initial,
  peak,
  names: [first.name, second.name],
}
const audit = cityIndex(w)
const examples = [first, second].map((b) => {
  const { periods, evacuated, openings } = audit(b.id)
  return {
    name: b.name,
    id: b.id,
    openings,
    evacuated,
    abandonment: periods.filter((p) => p.end != null).length,
    records: periods.flatMap((p) =>
      p.rows
        .filter((r) =>
          ['建設', '再入植', '封鎖', '占領', '独立'].includes(r.subject),
        )
        .map((r) => [r.subject, r.event.day]),
    ),
  }
})
document.body.replaceChildren(
  document.createTextNode('CITY215 ' + JSON.stringify({ ...result, examples })),
)
