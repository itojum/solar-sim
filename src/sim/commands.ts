import { orderWarship } from './standingFleet'
import { interventionCultures } from './cultureLedger'
import { overthrow } from './doctrine'
import { insight, nextNode } from './technology'
import { changeSovereignty } from './sovereignty'
import { usableCapacity } from './habitat'
import { revive } from './stability'
import type { World, Command } from './types'
import {
  addPerson,
  clamp,
  pick,
  record,
  relationKey,
  resources,
  resourceNames,
  retire,
  roles,
  techNames,
  techs,
  traits,
} from './core'
import { refresh } from './economy'

export function intervene(w: World, cmd: Command) {
  const { kind, target = '', other = '' } = cmd
  const b = w.bases[target],
    f = w.factions[target],
    p = w.people[target]
  function applied(text: string, actors: string[], body = 'earth') {
    w.commands.push({ ...cmd, day: w.day })
    record(w, 'intervention', text, actors, body, true)
  }
  if (kind === 'orderWarship') {
    if (!b || (other && b.ownerId !== other)) return '母港の所有国が変わりました'
    const owner = w.factions[b.ownerId]
    if (!owner?.budget) return '最初の国家決算後に発注できます'
    const result = orderWarship(w, b, 10)
    if (result !== '発注済み') return '常備艦の発注を延期しました（' + result + '）'
    applied(owner.name + 'が' + b.name + 'で常備艦1隻を発注', [b.ownerId, b.id], b.bodyId)
    return
  }
  if (b) {
    if (b.status === 'abandoned' && kind !== 'migration') return
    if (
      b.unmanned &&
      (kind === 'migration' ||
        kind === 'plague' ||
        (kind === 'discovery' && cmd.resource === 'food'))
    )
      return
    let result = ''
    switch (kind) {
      case 'discovery': {
        const r =
          cmd.resource ??
          pick(
            w,
            b.unmanned ? resources.filter((r) => r !== 'food') : resources,
          )
        const facility = b.facilities[resources.indexOf(r)]
        facility.level = facility.level + 1
        refresh(b, w.factions[b.ownerId])
        b.stock[r] = Math.max(b.stock[r], b.reserves[r])
        b.unrest = clamp(b.unrest - 12)
        result = resourceNames[r] + 'を発見、備蓄が満杯に'
        break
      }
      case 'accident': {
        const active = b.facilities.filter((site) => site.level > 0)
        if (!active.length) return
        const facility = pick(w, active)
        facility.level = Math.max(1, facility.level - 1)
        b.damage = clamp(b.damage + (b.institutions?.safety ? 0.28 : 0.39), 1)
        for (const r of resources) b.stock[r] *= 0.44
        if (!b.unmanned) b.unrest = clamp(b.unrest + 30)
        result = facility.type + 'で事故が発生、備蓄を喪失'
        break
      }
      case 'plague':
        b.population *= 0.82
        b.unrest = clamp(b.unrest + 22)
        result = '疫病が流行、人口が減少'
        break
      case 'migration':
        if (b.status === 'abandoned') {
          revive(w, b)
          b.population = Math.min(2000, Math.floor(b.capacity * 0.1))
          refresh(b, w.factions[b.ownerId])
          for (const r of resources) b.stock[r] = b.reserves[r] * 0.5
          result = '再入植と復旧が開始'
          break
        }
        {
          const n = Math.max(
            0,
            Math.floor(
              Math.min(
                b.population * 0.15,
                usableCapacity(b, w.factions[b.ownerId]) -
                  b.population -
                  (b.visitors ?? 0),
              ),
            ),
          )
          b.population += n
          result = n
            ? n.toLocaleString('ja-JP') + '人が流入'
            : '受け入れ可能な空き住居が不足'
        }
        break
      default:
        return
    }
    interventionCultures(w, b)
    refresh(b, w.factions[b.ownerId])
    applied(b.name + 'で' + result, [b.ownerId, b.id], b.bodyId)
  } else if (f) {
    if (f.mergedInto) return
    if (
      kind === 'startCommonEducation' ||
      kind === 'stopCommonEducation' ||
      kind === 'allowCommonEducation'
    ) {
      if (w.scenario !== 'countries') return
      const start = kind === 'startCommonEducation'
      let result: string
      if (start) {
        if (w.commonEducation?.[f.id]) return
        if (w.educationOptOut) delete w.educationOptOut[f.id]
        ;(w.commonEducation ??= {})[f.id] = { started: w.day }
        result = 'が共通教育を開始'
      } else if (kind === 'allowCommonEducation') {
        if (!w.educationOptOut?.[f.id]) return
        delete w.educationOptOut[f.id]
        result = 'が共通教育の自律導入を再開'
      } else {
        if (w.educationOptOut?.[f.id]) return
        if (w.commonEducation) delete w.commonEducation[f.id]
        ;(w.educationOptOut ??= {})[f.id] = true
        result = 'が共通教育の導入を停止'
      }
      applied(f.name + result, [f.id], w.bases[f.capitalId].bodyId)
      return
    }
    if (kind === 'vassalize' || kind === 'liberate' || kind === 'merge') {
      changeSovereignty(w, kind, target, other || f.overlordId || '', 'player')
      return
    }
    const actors = [f.id]
    let result = ''
    switch (kind) {
      case 'insight': {
        const t =
          cmd.tech ??
          pick(
            w,
            techs.filter((t) => nextNode(f, t)),
          ) ??
          'propulsion'
        if (insight(w, f, t)) {
          result = techNames[t] + 'の新技術を発見。設備は各拠点で順次更新'
        } else {
          f.research += 0.5
          result = techNames[t] + 'の知見を他分野の研究に活用'
        }
        break
      }
      case 'suspendResearch':
        f.researchFreezeUntil = w.day + 7305
        if (f.budget) f.budget.researchLimit = 0
        result = '研究予算を20年間停止'
        break
      case 'restoreResearch':
        f.researchFreezeUntil = undefined
        result = '研究予算の停止を解除。次回決算から再配分'
        break
      case 'coup':
        f.values = traits(w)
        overthrow(w, f)
        for (const x of Object.values(w.bases))
          if (x.ownerId === f.id && !x.unmanned) x.unrest = clamp(x.unrest + 20)
        result = '政変、統治方針が一変'
        break
      case 'birth': {
        const person = addPerson(
          w,
          f,
          cmd.role && roles.includes(cmd.role) ? cmd.role : pick(w, roles),
        )
        result = person.role + 'の' + person.name + 'が登場'
        actors.push(person.id)
        break
      }
      case 'friendship':
      case 'hostility':
        if (
          !w.factions[other] ||
          w.factions[other].mergedInto ||
          f.id === other
        )
          return
        actors.push(other)
        w.relations[relationKey(f.id, other)] =
          kind === 'friendship' ? 95 : -100
        result =
          w.factions[other].name +
          'との' +
          (kind === 'friendship' ? '友好関係が成立' : '敵対関係が鮮明に')
        break
      default:
        return
    }
    for (const x of Object.values(w.bases))
      if (x.ownerId === f.id) refresh(x, f)
    applied(f.name + 'で' + result, actors, w.bases[f.capitalId].bodyId)
  } else if (kind === 'death' && p && p.died === undefined) {
    retire(w, target)
    const owner = w.factions[p.factionId]
    applied(
      owner.name + 'の' + p.role + '、' + p.name + 'が引退',
      [owner.id, p.id],
      w.bases[owner.capitalId].bodyId,
    )
  } else if (kind === 'flare' || kind === 'asteroid') {
    for (const base of Object.values(w.bases)) {
      if (kind === 'flare') {
        base.stock.energy *= 0.13
        base.damage = clamp(base.damage + 0.12, 1)
      } else base.stock.fuel *= 0.5
      if (!base.unmanned)
        base.unrest = clamp(base.unrest + (kind === 'flare' ? 8 : 12))
    }
    applied(
      kind === 'flare'
        ? '太陽フレアで各地の蓄電設備が損傷'
        : '小惑星が接近、軌道変更作戦で大量の燃料を消費',
      [],
      kind === 'flare' ? 'sun' : 'earth',
    )
  }
}
