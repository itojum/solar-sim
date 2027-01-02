import { useMemo, useState } from 'react'
import type { World } from '../sim/types'
import { Combo } from './Combo'

export function useCountryComparison(world: World, main?: string) {
  const all = useMemo(() => Object.values(world.factions), [world.factions])
  const [picked, set] = useState<string[]>(() =>
    main
      ? [main]
      : all
          .filter((f) => !f.mergedInto && !f.extinct)
          .slice(0, 1)
          .map((f) => f.id),
  )
  const countries = useMemo(
    () => picked.map((id) => world.factions[id]).filter(Boolean),
    [picked, world.factions],
  )
  const ids = countries.map((f) => f.id)
  const full = ids.length === all.length
  const picker = (
    <label>
      比較する国（{ids.length}か国）
      <Combo
        value=""
        closedLabel={full ? 'すべて選択済み' : '国名で検索'}
        aria-label="比較する国を追加"
        disabled={full}
        onChange={(e) => {
          const id = e.target.value
          if (world.factions[id] && !ids.includes(id) && !full)
            set([...ids, id])
        }}
      >
        {all
          .filter((f) => !ids.includes(f.id))
          .map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
      </Combo>
    </label>
  )
  return {
    countries,
    picker,
    remove: (id: string) => {
      if (id !== main) set(ids.filter((x) => x !== id))
    },
  }
}
