import { asteroids } from '../data/asteroids'
import { percentPoints } from './credits'
import { Combo } from './Combo'
import { useState } from 'react'
import { Gauge, Pickaxe } from 'lucide-react'
import { environments } from '../data/environments'
import { conditions, settlement } from '../sim/environment'
import { techNames, levelMark } from '../sim/core'
import { digWork, mined } from '../sim/ore'
import { products } from '../sim/products'
import { Term } from './Research'
import type { World } from '../sim/types'

// Work per unit mined on this body, against the Earth of 2026.
function Digging({ w, body }: { w: World; body: string }) {
  const taken = w.extraction?.[body]
  const rows = mined.filter((i) => taken?.[i])
  if (!taken || !rows.length) return null
  return (
    <>
      <h3>
        <Pickaxe />
        採掘の手間
        <Term
          name="2026年の地球 = 1"
          tip="同じ量を採るのに要る人手、設備、電力です。この天体でこれまでに掘った量が陸地の面積に対して多いほど、鉱石の質が下がって増えます。どの天体も同じ式です。"
        />
      </h3>
      {rows.map((i) => (
        <div className="pair" key={i}>
          {products[i].name}
          <b>× {digWork(body, i, taken[i]).toFixed(2)}</b>
        </div>
      ))}
    </>
  )
}

export function Environment({ w, body }: { w: World; body: string }) {
  const [country, setCountry] = useState('')
  const f = w.factions[country] ?? Object.values(w.factions)[0]
  const e = environments[body],
    req = conditions[body]
  if (!e) return null
  const mode = settlement(body, f)
  const asteroid = asteroids[body]
  const progress = f.prospects?.[body] ?? 0
  const requirements = asteroid
    ? ({ mining: 3, energy: 2, automation: 2 } as const)
    : req
  const branches = asteroid
    ? (['mining', 'energy', 'automation'] as const)
    : (['life', 'terraform', 'mining'] as const)
  return (
    <>
      <h3>
        <Gauge />
        環境と技術
        <span>
          {
            {
              rock: '岩石',
              ice: '氷と岩石',
              gas: '固体表面なし',
              plasma: 'プラズマ',
            }[e.medium]
          }
        </span>
      </h3>
      <div className="pair">
        {req.ground ? '表面' : '基準面'}重力<b>{e.gravity} m/s²</b>
      </div>
      <div className="pair">
        温度の目安<b>{e.temp} °C</b>
      </div>
      {req.ground && (
        <div className="pair">
          気圧<b>{e.pressure ? e.pressure + ' bar' : 'ほぼ真空'}</b>
        </div>
      )}
      <div className="pair" title="ゲーム内の相対指標">
        放射線リスク<b>{e.radiation} / 5</b>
      </div>
      {e.medium === 'gas' && (
        <p>
          地表には入植できません。周辺の衛星に造船所が発達すると、軌道上に回転居住区を建設できます。
        </p>
      )}
      {req.ground && (
        <>
          <div className="pair" title="ゲーム内の相対指標">
            地質活動<b>{e.activity} / 5</b>
          </div>
          <div
            className="pair"
            title="低重力環境での新規居住区の規模を示すゲーム内の目安です"
          >
            重力による収容力の目安<b>{(req.capacityRatio * 100).toFixed(1)}%</b>
          </div>
          <Combo
            aria-label="技術を比較する国"
            style={{ width: '100%', marginTop: 10, color: f.color }}
            value={f.id}
            onChange={(e) => setCountry(e.target.value)}
          >
            {Object.values(w.factions).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Combo>
          <h3>
            {
              {
                colony: '有人居住に対応',
                mine: '無人採掘に対応',
                blocked: '技術不足',
              }[mode]
            }
            <span>現在 / {asteroid ? '無人採掘' : '有人居住'}に必要</span>
          </h3>
          {branches.map((t) => (
            <div className="pair" key={t}>
              {techNames[t]}
              <b
                style={{
                  color:
                    f.tech[t] >= (requirements as Record<string, number>)[t]
                      ? '#78e2cb'
                      : '#ffb275',
                }}
              >
                {levelMark(t, f.tech[t])} /{' '}
                {levelMark(t, (requirements as Record<string, number>)[t])}
              </b>
            </div>
          ))}
          {asteroid ? (
            <>
              <div className="pair">
                探査進捗<b>{percentPoints(progress * 100)}</b>
              </div>
              <p>
                無人鉱区の候補地です。探査が40%に達した国は、鉱石の品位と推定輸送費から進出を判断します。採掘可能な金属には限りがあります。
              </p>
            </>
          ) : (
            <p>
              派遣には空き枠、資材、航路に必要な推進力も必要です。
              {mode !== 'colony'
                ? '採掘技術がLv.4以上で環境制御が十分なら無人開発も可能です。'
                : ''}
            </p>
          )}
        </>
      )}
      <Digging w={w} body={body} />
    </>
  )
}
