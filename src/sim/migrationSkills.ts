import * as jobFields from './workplaceColumns'
import { academyFields } from './shapes'
import { initKnowledge } from './technology'
import { workplaces } from './workplaces'
import type { Base, Business, World } from './types'

export function appendSpecialists(shops: Business[], b: Base) {
  for (const { name, shop } of workplaces(b.businesses))
    if (name !== '大学' && name !== '研究所' && jobFields.specialists(shop))
      shops.push(shop)
}

// Site in migrationSkills.zig. Specialists are listed in workplace order,
// excluding the separate pool of researchers and university teachers.
const width = 31
export function skillRoster(group: Base[], day?: number) {
  const owners = new Map<string, number>()
  const shops: Business[] = []
  const offsets: number[] = []
  for (const b of group) {
    if (!owners.has(b.ownerId)) owners.set(b.ownerId, owners.size)
    offsets.push(shops.length)
    appendSpecialists(shops, b)
  }
  offsets.push(shops.length)
  const jobs = 4 + width * group.length
  const entries = jobs + shops.length
  return {
    words: entries,
    owners,
    write(row: Float64Array, offset: number) {
      row.set([owners.size, shops.length, 0, day ?? 0], offset)
      for (const [i, b] of group.entries()) {
        const a = b.academy,
          d = b.demography,
          children = b.serviceMarket?.保育,
          nursing = b.serviceMarket?.介護
        row.set(
          [
            b.population,
            owners.get(b.ownerId)!,
            +(b.kind === 'city'),
            +!!(b.unmanned || b.status === 'abandoned'),
            +!!d,
            d?.trend.length ?? 0,
            d?.young ?? 0,
            d?.adult ?? 0,
            d?.mature ?? 0,
            d?.elder ?? 0,
            d?.seniorParticipation ?? 0,
            children?.need ?? 0,
            children?.served ?? 0,
            nursing?.need ?? 0,
            nursing?.served ?? 0,
            b.stock.energy,
            +!!a,
            a?.force ?? 0,
            a?.skilled ?? 0,
            a?.engineers ?? 0,
            a?.scientists ?? 0,
            a?.researchers ?? 0,
            a?.faculty ?? 0,
            a?.seats ?? 0,
            a?.power ?? 0,
            a?.education ?? 0,
            a?.uptime ?? 0,
            offsets[i],
            offsets[i + 1] - offsets[i],
            0,
            0,
          ],
          offset + 4 + width * i,
        )
      }
      for (const [i, x] of shops.entries())
        row[offset + jobs + i] = jobFields.specialists(x)!
    },
    read(row: Float64Array, offset: number) {
      for (const [i, b] of group.entries()) {
        const j = offset + 4 + width * i
        if (!row[j + 29]) continue
        if (!row[j + 16]) {
          b.academy = undefined
          continue
        }
        if (!b.academy) {
          b.academy = {
            force: row[j + 17],
            skilled: row[j + 18],
            engineers: row[j + 19],
            scientists: row[j + 20],
            seats: row[j + 23],
            faculty: row[j + 22],
            researchers: row[j + 21],
            power: row[j + 24],
            education: row[j + 25],
            allowance: 0,
            spent: 0,
            uptime: row[j + 26],
            training: 0,
            ...academyFields,
          }
        } else {
          const a = b.academy
          a.force = row[j + 17]
          a.skilled = row[j + 18]
          a.engineers = row[j + 19]
          a.scientists = row[j + 20]
          a.researchers = row[j + 21]
          a.faculty = row[j + 22]
          a.seats = row[j + 23]
          a.power = row[j + 24]
          a.education = row[j + 25]
        }
      }
      for (const [i, x] of shops.entries())
        jobFields.setPay(x, 'specialists', row[offset + jobs + i])
    },
  }
}

// Only migration needs the country-pair matrix of technology transfers.
export function skills(group: Base[], day?: number) {
  const roster = skillRoster(group, day)
  const { owners, words: entries } = roster
  return {
    words: entries + owners.size * owners.size,
    write: roster.write,
    read(row: Float64Array, offset: number, w: World) {
      roster.read(row, offset)
      const count = row[offset + 2]
      if (!count) return
      const keys = [...owners.keys()]
      const events = new Array<number>(count)
      for (let i = 0; i < owners.size * owners.size; i++) {
        const order = row[offset + entries + i]
        if (order) events[order - 1] = i
      }
      const expiry =
        day === undefined ? w.day + row[offset + 3] : row[offset + 3]
      for (const entry of events) {
        const host = keys[Math.floor(entry / keys.length)],
          source = keys[entry % keys.length]
        const knowledge = initKnowledge(w.factions[host])
        ;(knowledge.immigrants ??= {})[source] = expiry
      }
    },
  }
}
