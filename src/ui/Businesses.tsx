import { CompanyPanel } from './CompanyPanel'
import { turnoverLimit } from '../sim/credit'
import { automationRate } from '../sim/automation'
import { plantLines } from '../sim/pitLines'
import { dockHeld, dockTarget } from '../sim/dockParts'
import { employmentProtected, specialistShare } from '../sim/employment'
import { Term } from './Research'
import { ProductionMethod } from './ProductionMethod'
import { useMemo, useState, useRef, useLayoutEffect } from 'react'
import {
  Factory,
  Ship,
  Warehouse,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ChevronLeft,
  ArrowDownUp,
} from 'lucide-react'
import type { Base, Business, World } from '../sim/types'
import { academic } from '../sim/labs'
import { isService, serviceWork } from '../sim/services'
import { factoryItems } from '../sim/factories'
import { resources } from '../sim/core'
import { corporateRate } from '../sim/tax'
import { shipParts, industrySummary } from '../sim/industry'
import { processRecipe, products, productionRestriction } from '../sim/products'
import { date, names, amount } from './common'
import { headcount, percentPoints, creditAmount, fineAmount } from './credits'
import { Combo } from './Combo'
import { BuildingPlans, FactoryProfile, RegionalFacilities } from './Factories'
import { Part } from './Part'
import { Note } from './Note'
import { usePages } from './Pages'
import {
  enterpriseLedger,
  laborType,
  levelText,
  laborTypes,
  covered,
  retained,
  performanceTotals,
  sortedOffices,
  pay,
  staffing,
  type SortKey,
  type Office,
} from './businessData'
import './businesses.css'

const priceLabel =
  (rate: number) =>
  (value?: number, signed = false) => {
    const n = value == null ? undefined : value * rate
    if (n == null) return '―'
    const sign = signed && n > 0 ? '+' : ''
    return sign + creditAmount(n) + ' Cr'
  }
const percent = (rate?: number) =>
  percentPoints(rate == null ? undefined : rate * 100)
const fullStaffing = (e?: Business) =>
  percent(e?.jobs && e.workers != null ? e.workers / e.jobs : undefined)
const tone = (v?: number) =>
  v == null || v === 0 ? undefined : v > 0 ? 'green' : 'red'
const headers = {
  revenue: '月間売上高',
  profit: '月間営業損益',
  level: 'Lv.',
  workers: '雇用 / 定員',
  rate: '稼働率',
  reserves: '内部留保',
}
const states = ['すべて', '稼働', '減産', '休止', '閉鎖', '未集計'] as const
export function BusinessState({ entry }: { entry?: Business }) {
  return (
    <span
      className="bizBadge"
      data-status={entry?.state}
      title={entry?.reason || undefined}
    >
      {entry?.state ?? '未集計'}
    </span>
  )
}

function ReserveBar({ entry, rate }: { entry?: Business; rate: number }) {
  const money = priceLabel(rate)
  if (!entry?.capacity) return null
  const ratio = Math.min(1, Math.max(0, entry.reserves / entry.capacity))
  return (
    <div
      className="bizMeter"
      title={'留保上限 ' + money(entry.capacity) + ' ・ ' + percent(ratio)}
      role="meter"
      aria-label="内部留保の充足率"
      aria-valuenow={Number((100 * ratio).toFixed(1))}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        style={{
          width: ratio * 100 + '%',
          backgroundColor: ratio < 0.2 ? '#ff946e' : '#ebc26e',
        }}
      />
    </div>
  )
}
function Staff({ entry }: { entry?: Business }) {
  if (entry?.workers == null || entry.jobs == null) return '―'
  return (
    <>
      {amount(Math.round(entry.workers))} / {headcount(entry.jobs)}
    </>
  )
}
const quantity = creditAmount
const persons = (n?: number) => (n == null ? '―' : headcount(n))
function LaborBadge({ base, name }: { base: Base; name: string }) {
  const category = laborType(base, name)
  const specialist = category === '高度人材が必要'
  return (
    <span
      className="bizTalent"
      data-specialist={specialist}
      title={
        specialist
          ? '必要人員の' +
            percent(specialistShare(name, base)) +
            'を高度人材で確保します。'
          : category
      }
    >
      {specialist
        ? '高度人材 ' + percent(specialistShare(name, base))
        : category}
    </span>
  )
}
function Hiring({ row }: { row: Office }) {
  const { name, entry: e, base: b, state } = row
  if (b.unmanned) return null
  const share = specialistShare(name, b)
  const closed = state === '閉鎖'
  const protectedJobs = !closed && employmentProtected(b)
  const target = e?.openings == null ? undefined : Math.ceil(e.openings * share)
  const extra = retained(e)
  return (
    <section className="bizHiring" aria-label="人材と雇用調整">
      <div className="bizStaff">
        <LaborBadge base={b} name={name} />
        {share > 0 && (
          <span>
            <Term
              name="高度人材の雇用 / 必要数"
              tip="雇用人数のうち高度人材の人数と、操業に必要な人員に高度人材の必要割合を掛けて切り上げた人数です。"
            />{' '}
            <b>
              {persons(e?.specialists)} / {persons(target)}
            </b>
          </span>
        )}
        {protectedJobs && (
          <span className="bizProtected">
            <Term
              name="雇用保護"
              tip="地球の都市圏と、人口10万人・教育水準60%以上の安定した植民地が対象です。短期の減産では雇用を維持します。赤字または給与未払いが3期続くと毎月の決算で余剰人員の4分の1を解雇します。倒産時は全員が職を失います。"
            />
          </span>
        )}
        {!closed && e && factoryItems(name)[0] >= 5 && (
          <span>
            <Term
              name="設備量"
              tip="元の設備を1とし、通常増設・更新による純増・輸出鉱区を合わせた規模です。増設後の生産能力は設備量に比例し、必要人員は設備量の平方根に比例します。"
            />{' '}
            <b>{plantLines(b, e).toFixed(2)}倍</b>
            {' ・ '}
            <Term
              name="自動化率"
              tip="導入済みの方式と作業ロボットが肩代わりする標準作業時間の割合です。欠員時は訓練済みの従業員1人につき空席1人分まで、この割合で作業を補います。"
            />{' '}
            <b>
              {percent(
                automationRate(
                  name,
                  b.equipment?.[name]?.levels.automation ?? 1,
                  e.robots?.share,
                ),
              )}
            </b>
          </span>
        )}
        {!closed && e?.robots && (
          <span>
            <Term
              name="作業ロボット"
              tip="埋まらない求人の仕事を任せるために、施設が内部留保と融資で買った設備です。人数は、肩代わりしている人員の数です。摩耗で毎期1%ほど減ります。"
            />{' '}
            <b>
              {amount(Math.round(e.robots.units))}基（
              {persons(Math.round(covered(e)))}分）
            </b>
          </span>
        )}
        {extra > 0 && (
          <span>
            <Term
              name="必要人員を超える雇用"
              tip="操業に必要な人数を上回って在籍している人です。休止中も在籍者の給与費がかかります。"
            />{' '}
            <b>{persons(extra)}</b>
          </span>
        )}
      </div>
      {e &&
        (e.hired != null || e.departures != null || e.dismissed != null) && (
          <div className="bizStaff">
            <span>{closed ? '閉鎖時' : '最新決算（30日）'}</span>
            <span>
              <Term
                name="新規採用"
                tip="転職による受け入れを含みます。採用枠は90日ごとに更新し、残りの枠内で毎月採用します。封鎖や設備損傷などの緊急事由が新たに発生すると臨時に見直します。"
              />{' '}
              <b>{persons(e.hired)}</b>
            </span>
            <span>
              離職（自然退職・転職など） <b>{persons(e.departures)}</b>
            </span>
            <span>
              解雇{' '}
              <b data-tone={e.dismissed ? 'red' : undefined}>
                {persons(e.dismissed)}
              </b>
            </span>
            {!!e.quits && (
              <span>
                未払いによる自主退職 <b>{persons(e.quits)}</b>
              </span>
            )}
            {!closed && !!e.strike && (
              <span>
                <Term
                  name="ストライキ"
                  tip="給与未払いによって停止した作業の割合です。在籍と契約給与は維持します。"
                />{' '}
                <b>{percent(e.strike)}</b>
              </span>
            )}
            {!closed && b.labor?.searching != null && (
              <span>
                <Term
                  name="拠点の再就職待ち"
                  tip="失業者のうち、離職直後で次の募集を待っている人数です。在職中の転職は含みません。"
                />{' '}
                <b>{persons(b.labor.searching)}</b>
              </span>
            )}
            {!closed && b.labor?.switches != null && (
              <span>
                <Term
                  name="拠点全体の転職"
                  tip="この拠点で在職中に、月給が8%を超えて上がる求人へ移った人数です。転職先の新規採用と転職元の離職にそれぞれ含まれます。"
                />{' '}
                <b>{persons(b.labor.switches)}</b>
              </span>
            )}
          </div>
        )}
    </section>
  )
}

export function BusinessDetail({
  world,
  row,
  back,
}: {
  world: World
  row: Office
  back: () => void
}) {
  const rate = world.usdPerCr ?? 1
  const money = priceLabel(rate)
  const { name, entry: e, base: b, state } = row
  if (name === '住宅' && b.housing) {
    const h = b.housing
    return (
      <section className="bizBoard bizDetail" aria-label="住宅の詳細">
        <div className="bizHeading">
          <button className="an-action" onClick={back}>
            <ChevronLeft size={16} />
            施設一覧に戻る
          </button>
          <strong>住宅</strong>
          <span>{b.name}</span>
        </div>
        <div className="bizTotals">
          <div>
            定員<b>{b.capacity.toLocaleString('ja-JP')}人</b>
          </div>
          <div>
            空室率<b>{percent(h.vacant)}</b>
          </div>
          <div>
            家賃（1人・30日）<b>{money(h.rent)}</b>
          </div>
          <div>
            住宅価格（1人分）<b>{money(h.price)}</b>
          </div>
          <div>
            受取家賃（30日）<b>{money(h.cash)}</b>
          </div>
          <div>
            帰属家賃（30日）<b>{money(h.imputed)}</b>
          </div>
          <div>
            民間建設中<b>{h.pending.toLocaleString('ja-JP')}人分</b>
          </div>
        </div>
        <p className="an-note">
          居住サービスは家賃と持ち家の帰属家賃を合計します。帰属家賃と住宅の値上がりは現金収入に含めません。
        </p>
      </section>
    )
  }
  const p = b.plant
  const yard = name === '造船所'
  const inputs = new Set<number>()
  const outputs = factoryItems(name)
  const supply = b.mineAgreements?.[outputs[0]]
  const stored = b.oreLots?.[outputs[0]]
  const contracts = name === 'オフィス' ? b.businessOffice : undefined
  const office = name === '商社' ? b.office?.last : undefined
  const loan =
    office &&
    world.factions[b.ownerId].bank?.book.find(
      (l) => l.base === b.id && l.merchant !== undefined,
    )
  const credit = e && outputs.length ? turnoverLimit(e) : 0
  const summary = industrySummary(b, world.factions[b.ownerId])
  const wage = e?.jobs === 0 ? undefined : e?.wage
  const afterTax = e?.tax != null ? e.profit - e.tax : undefined
  const localService = isService(name)
  const school = academic(name)
  if (school) {
    inputs.add(2)
    inputs.add(24)
  }
  const orders = localService
    ? serviceWork(b, name, b.labor?.reference ?? 0, e?.hours ?? 40).demand
    : 0
  const expenses = (e?.cost ?? 0) + (e?.stockChange ?? 0)
  const service = '保管・整備'
  for (const i of outputs) for (const [j] of processRecipe(b, i)) inputs.add(j)
  if (b.cycles) {
    if (name === b.facilities[3]?.type && !b.unmanned) {
      inputs.add(20)
      inputs.add(2)
      inputs.add(0)
    }
    if (name === b.facilities[4]?.type) {
      inputs.add(2)
      if (b.cycles.electrolysis) inputs.add(0)
    }
  }
  if (yard) for (const j of [1, 2, 0, ...shipParts]) inputs.add(j)
  const stock = (i: number) =>
    i < resources.length ? b.stock[resources[i]] : p?.stock[i]
  return (
    <section className="bizBoard bizDetail" aria-label="施設の詳細">
      <div className="bizHeading">
        <button className="an-action" onClick={back}>
          <ChevronLeft size={16} />
          施設一覧に戻る
        </button>
        <strong>
          {name === 'オフィス' ? 'バックオフィス' : name}
          {row.level != null && ' ' + levelText(row.level)}
        </strong>
        <span>
          {b.name} ・ {names[b.bodyId]} ・ {world.factions[b.ownerId]?.name}
        </span>
        <BusinessState entry={e} />
        {e?.closedDay != null && <span>閉鎖日 {date(e.closedDay)}</span>}
      </div>
      <div className="bizTotals">
        <div>
          生産方式<b>{e?.method ?? '―'}</b>
        </div>
        <div>
          雇用 / 定員
          <b>
            <Staff entry={e} />
          </b>
        </div>
        <div>
          稼働率<b>{percent(e?.rate)}</b>
          {e && (
            <div className="bizMeter" data-status={state}>
              <div style={{ width: e.rate * 100 + '%' }} />
            </div>
          )}
        </div>
        {school && b.academy ? (
          <div>
            <Term
              name="教育水準"
              tip="拠点の労働人口に対し、熟練工・技術者・研究資格者の人数を資格別に重み付けして計算します。国家の研究力上限に影響します。"
            />
            <b>{percent(b.academy.education)}</b>
          </div>
        ) : (
          <div>
            内部留保 / 上限
            <b>
              {money(e?.reserves)} / {money(e?.capacity)}
            </b>
            <ReserveBar rate={rate} entry={e} />
          </div>
        )}
      </div>
      <Hiring row={row} />
      <CompanyPanel world={world} b={b} name={name} />
      {!school && (
        <ProductionMethod
          b={b}
          f={world.factions[b.ownerId]}
          name={name}
          rate={rate}
        />
      )}
      <div className="bizStaff">
        {e?.hours ? (
          <span>
            週の労働時間 <b>{quantity(e.hours)} 時間</b>
          </span>
        ) : null}
        <span>
          定員充足率 <b>{fullStaffing(e)}</b>
        </span>
        <span>
          必要人員 <b>{e?.openings == null ? '―' : headcount(e.openings)}</b>
        </span>
        <span>
          必要人員充足率 <b>{percent(staffing(e))}</b>
        </span>
        <span>
          募集月給 <b>{wage == null ? '―' : pay(wage * rate) + ' Cr'}</b>
        </span>
        <span>
          給与費（30日） <b>{money(e?.payroll)}</b>
        </span>
        <span>
          実支給額（30日） <b>{money(e?.disbursed ?? e?.payroll)}</b>
        </span>
        <span>
          未払給与残高 <b>{money(e?.arrears ?? 0)}</b>
        </span>
        <span>
          当月の支出に占める給与費{' '}
          <b>
            {percent(
              expenses > 0 && e?.payroll != null
                ? e.payroll / expenses
                : undefined,
            )}
          </b>
        </span>
      </div>
      <p className="an-note">
        {b.unmanned ? (
          '無人施設に有人の定員はありません。'
        ) : (
          <>
            定員は全稼働時の雇用枠です。
            {school
              ? '公的研究費、設備枠、現地の研究資格者数が大学と研究所の定員を制約します。'
              : localService || contracts
                ? '受注見込みと週の労働時間から定員を決めます。'
                : yard
                  ? '造船所は基本2人に受注残1件ごとに8人、直近の売上または再開見積もりがあればさらに8人を加え、施設レベルと効率レベルに応じた人員比率を掛けます。'
                  : b.factories?.includes(name)
                    ? '工場と鉱山は工業力と品目の標準生産額から算出し、効率レベルが上がるほど少なくなります。'
                    : '基礎施設は工業力、業種別の標準人員、施設レベルで決まり、効率レベルが上がるほど少なくなります。'}
            人手不足なら労働時間を延ばし、失業が増えたときは短縮します。週32〜44時間が目安で、労働安全制度のある拠点では上限が42時間です。短いシフトでは同じ仕事をより多くの人で分担し、月給は労働時間に応じて変わります。
          </>
        )}
      </p>
      {school && b.academy && (
        <div className="bizStaff">
          <span>
            拠点の研究予算（30日）{' '}
            <b>
              {b.academy.active ? money(b.academy.allowance) : '初回配分待ち'}
            </b>
          </span>
          <span>
            執行額（大学・研究所計）{' '}
            <b>{b.academy.active ? money(b.academy.spent) : '初回決算待ち'}</b>
          </span>
          <span>
            <Term
              name="研究資格者"
              tip="大学教員または研究所の研究者として採用できる人数です。他職種で就業している人や求職中の人も含みます。"
            />{' '}
            <b>{headcount(b.academy.scientists)}</b>
          </span>
          <span>
            技術者資格 <b>{headcount(b.academy.engineers)}</b>
          </span>
          <span>
            熟練工資格 <b>{headcount(b.academy.skilled)}</b>
          </span>
          <span>
            <Term
              name="実効研究者"
              tip="研究者数に労働時間と電力・資材・設備の稼働状況を反映した、週40時間勤務相当の人数です。"
            />{' '}
            <b>{headcount(Math.floor(b.academy.power))}</b>
          </span>
        </div>
      )}
      <div className="bizIncome">
        <div>
          {school ? '公費受取（30日）' : '月間売上'}
          <b>{money(e?.revenue)}</b>
        </div>
        <span>−</span>
        <div>
          月間費用<b>{money(e?.cost)}</b>
        </div>
        <span>＝</span>
        <div>
          月間営業損益
          <b data-tone={tone(e?.profit)}>{money(e?.profit, true)}</b>
        </div>
        <div>
          法人税<b>{money(e?.tax)}</b>
        </div>
        <div>
          税引後損益<b data-tone={tone(afterTax)}>{money(afterTax, true)}</b>
        </div>
        <div>
          連続不採算<b>{e ? e.losses + ' か月' : '―'}</b>
        </div>
      </div>
      <div className="bizStaff">
        {credit > 0 && (
          <span>
            <Term
              name="輸出向け信用枠の上限"
              tip="月間売上の移動平均と採算・滞納状況から算出する無担保分の上限です。出荷待ちの自社在庫や輸送中の積荷などがあるときに使えます。実際の追加借入額は、既存の借入残高や銀行の貸出余力にも左右されます。"
            />{' '}
            <b>{money(credit)}</b>
          </span>
        )}
        {!!e?.clientCost && (
          <div>
            企業向けサービス購入（直近30日） <b>{money(e.clientCost)}</b>
          </div>
        )}
        {(name === '情報通信' ||
          name === '金融・保険' ||
          name === '教育・職業訓練') && (
          <>
            <span>
              {name === '教育・職業訓練'
                ? '研究成果の利用料収入'
                : '企業向け売上'}
              （直近30日）{' '}
              <b>{money(b.serviceMarket?.[name]?.clients?.sales ?? 0)}</b>
            </span>
            <span>
              うち海外売上（直近30日）{' '}
              <b>
                {money(b.serviceMarket?.[name]?.clients?.foreignSales ?? 0)}
              </b>
            </span>
            <span>
              <Term
                name="海外の引き合い"
                tip="海外企業の未充足の発注予算のうち、この施設が品質当たりの価格で最有力だった分です。次の採用と増設の参考に使います。売上には含みません。"
              />
              （直近30日）{' '}
              <b>{money(b.serviceMarket?.[name]?.clients?.inquiries ?? 0)}</b>
            </span>
          </>
        )}
        {contracts && (
          <>
            <span>
              業務受託能力（直近30日） <b>{money(contracts.capacity)}</b>
            </span>
            <span>
              域内受託額（直近30日）{' '}
              <b>{money(contracts.sales - contracts.remoteSales)}</b>
            </span>
            <span>
              遠隔受託額（直近30日） <b>{money(contracts.remoteSales)}</b>
            </span>
            <span>
              うち海外売上（直近30日） <b>{money(contracts.exports)}</b>
            </span>
            <span>
              拠点の企業の発注額（直近30日） <b>{money(contracts.demand)}</b>
            </span>
            <span>
              他拠点への外注額（直近30日）{' '}
              <b>{money(contracts.remotePurchases)}</b>
            </span>
          </>
        )}
        {office && (
          <>
            <span>
              鉱山仕入れ（月） <b>{money(office.purchases)}</b>
            </span>
            <span>
              入荷原価・関税（月） <b>{money(office.imports)}</b>
            </span>
            <span>
              輸出取扱額（月） <b>{money(office.exports)}</b>
            </span>
            <span>
              売上（月） <b>{money(office.sales)}</b>
            </span>
            <span>
              前受金純増減（月） <b>{money(office.advances)}</b>
            </span>
            <span>
              事務所賃料（月） <b>{money(office.rent)}</b>
            </span>
            <span>
              出荷待ち在庫{' '}
              <b>
                {money(
                  Object.values(b.oreLots ?? {}).reduce(
                    (n, l) => n + l.value,
                    0,
                  ),
                )}
              </b>
            </span>
            <span>
              仕入れ借入残高 <b>{money(loan?.balance ?? 0)}</b>
            </span>
            <span>
              商社口座 <b>{money(b.merchants ?? 0)}</b>
            </span>
          </>
        )}
        {name === '商社' && !!b.merchantRefundLoss && (
          <span>
            <Term
              name="立替金の貸倒損失（累計）"
              tip="この拠点の商社が前払金の返金を立て替え、施設の撤去までに回収できなかった額です。記録開始からの累計で、銀行の貸倒れや月間営業損益には含みません。"
            />{' '}
            <b>{money(b.merchantRefundLoss)}</b>
          </span>
        )}
        {supply && (
          <span>
            <Term
              name="商社への継続納品"
              tip="月間の契約数量と単価、更新日です。出荷待ちや輸送中も納品できます。需要、在庫、資金の状況で実際の納品量は減ることがあります。"
            />{' '}
            <b>
              {fineAmount(supply.monthly)} / 月 × {money(supply.price)}
            </b>
            （{date(supply.expires)}更新）
          </span>
        )}
        {stored && (
          <span>
            <Term
              name="商社の出荷待ち在庫"
              tip="商社がこの鉱山から買い取り、港で船積みを待っている分の仕入れ額です。鉱山には支払い済みです。"
            />{' '}
            <b>{money(stored.value)}</b>
          </span>
        )}
        {!!e?.customerFunds && (
          <span>
            <Term
              name="輸出の前受金"
              tip="契約と出荷の時点で買い手から受け取った未精算の代金です。鉱山は商社への引き渡し時、その他の直送品は検収時に精算します。"
            />{' '}
            <b>{money(e.customerFunds)}</b>
          </span>
        )}
        {!!e?.merchantDue && (
          <span>
            <Term
              name="商社への未返済額"
              tip="買い手への精算時に出荷港の商社が立て替えた金額です。賃金支払い後に返済します。"
            />{' '}
            <b>{money(e.merchantDue)}</b>
          </span>
        )}
        {!!e?.advanced && (
          <span>
            <Term
              name="輸出向け運転資金の借入残高"
              tip="次の入金までの給与・原料費などに充てる銀行借入です。積荷の代金を受け取ると、給与支払い後の残金から返済します。借入と元本返済は営業損益に含みません。"
            />{' '}
            <b>{money(e.advanced)}</b>
          </span>
        )}
        {b.businesses?.[name]?.valueAdded != null && (
          <span
            title="直近の生産額から中間投入額を控除。売れ残りも当期の生産に含みます。"
            tabIndex={0}
          >
            名目付加価値（直近30日）{' '}
            <b>{money(b.businesses[name].valueAdded, true)}</b>
          </span>
        )}
        {localService && (
          <>
            <span>
              家計からの受注 <b>{money(orders)}</b>
            </span>
            <span>
              受注の充足率{' '}
              <b>
                {percent(orders > 0 ? (e?.revenue ?? 0) / orders : undefined)}
              </b>
            </span>
          </>
        )}
        {e?.soldCost != null && (
          <span>
            売上原価 <b>{money(e.soldCost)}</b>
          </span>
        )}
        {e?.inventory != null && (
          <span>
            自社在庫の原価 <b>{money(e.inventory)}</b>
          </span>
        )}
        {e?.stockChange != null && (
          <span>
            在庫原価の増減 <b>{money(e.stockChange, true)}</b>
          </span>
        )}
        {e?.subsidy != null && (
          <span>
            企業補助金（30日） <b>{money(e.subsidy)}</b>
          </span>
        )}
        <span>
          再投資・出資 <b>{money(e?.reinvested)}</b>
        </span>
        {e?.turnaround && (
          <span>
            {date(e.turnaround.day)} {e.turnaround.kind}
            {e.turnaround.amount > 0 && <b> {money(e.turnaround.amount)}</b>}
            {e.turnaround.funding && (
              <>
                （国内企業・家計 {money(e.turnaround.funding.privateCapital)}
                、再生融資 {money(e.turnaround.funding.loan)}、国内基金{' '}
                {money(e.turnaround.funding.domestic)}、海外基金{' '}
                {money(e.turnaround.funding.foreign)}）
              </>
            )}
            {e.turnaround.expected != null && (
              <> （審査時の月間見込利益 {money(e.turnaround.expected)}）</>
            )}
          </span>
        )}
        {e?.investor && (
          <span>
            出資元 <b>{e.investor}</b>
          </span>
        )}
      </div>
      <p className="bizCause">
        {e?.reason || '初回集計待ち'}　
        {state === '閉鎖' ? (
          (e?.losses &&
          e.losses >= 24 &&
          !e.reserves &&
          !e.reason.includes('業種転換')
            ? '長期の赤字で運転資金が尽き、倒産しました。'
            : '') +
          '損益は閉鎖時の記録です。以下の在庫と単価は現在の拠点の値です。'
        ) : (
          <>
            {yard &&
              '造船所の売上相当額から建造・整備費と設備の固定費を差し引きます。'}
            {localService &&
              '家計から受けた注文のうち、人員と労働時間で提供できた分だけが売上になります。提供できなかったサービスは翌月に繰り越しません。'}
            {school &&
              '運営に必要な給与と電力・電子部品の費用を政府から受け取ります。大学の教育で一般労働者から熟練工、技術者、研究者へ資格を取得できます。'}
            {name === 'オフィス' &&
              '企業から経理・人事・総務・法務・経営管理などの業務を受託します。地元の注文に対応した後、通信環境と往復の通信時間に応じて他拠点の業務も引き受けます。'}
            {!school &&
              !yard &&
              !localService &&
              name !== 'オフィス' &&
              name !== '商社' &&
              !outputs.length && (
                <>
                  物資を保管する施設です。
                  共用施設は売上を計上せず、設備費は維持費のみです。
                </>
              )}
            {!!outputs.length &&
              '自家消費分を含む引き渡し済みの販売分だけを計上します。未販売分は製造原価で保有し、販売時に平均原価で費用化します。廃棄・滅失は売上を生まず、費用になります。'}
          </>
        )}
      </p>
      {state !== '閉鎖' && row.site && (
        <div className="factoryCapacity">
          <span>
            用途{' '}
            <b>
              {yard
                ? '艦船の建造'
                : outputs.length
                  ? outputs.map((i) => products[i].name).join('・')
                  : service}
            </b>
          </span>
          {yard && (
            <span>
              船台の作業効率 <b>{summary.shipyards.toFixed(2)}</b>
            </span>
          )}
          {outputs
            .filter((i) => i < resources.length)
            .map((i) => (
              <span key={i}>
                {products[i].name}の生産 / 日{' '}
                <b>{quantity(summary.output[resources[i]])}</b>
              </span>
            ))}
          <span>
            拠点の損傷率 <b>{percent(b.damage)}</b>
          </span>
          <span>
            維持費の充足率 <b>{percent(b.maintenancePaid)}</b>
          </span>
          {b.construction &&
            b.facilities[b.construction.target]?.type === name && (
              <span>
                建設中{' '}
                <b>
                  {b.construction.name} ・{' '}
                  {quantity(b.construction.spentMonths)} /{' '}
                  {b.construction.months} 期
                </b>
              </span>
            )}
        </div>
      )}
      {!yard && outputs.length > 0 && (
        <>
          <strong>生産品と採算</strong>
          <div className="an-scroll">
            <table aria-label="生産品と採算">
              <thead>
                <tr>
                  {[
                    '品目',
                    '直近の生産量',
                    '現地単価',
                    '製造原価',
                    '単位利益',
                    '在庫 / 目標',
                    '1単位当たりの投入材',
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {outputs.map((i) => {
                  const cost = p?.productionCost?.[i]
                  const margin =
                    cost == null || !p ? undefined : p.price[i] - cost
                  const reason = productionRestriction(
                    b,
                    world.factions[b.ownerId],
                    i,
                  )
                  return (
                    <tr key={i}>
                      <td>
                        {products[i].name}
                        {reason && <small>{reason}</small>}
                      </td>
                      <td>{quantity(p?.made[i])}</td>
                      <td>{money(p?.price[i])}</td>
                      <td>{money(cost)}</td>
                      <td data-tone={tone(margin)}>{money(margin, true)}</td>
                      <td>
                        {quantity(stock(i))} / {quantity(p?.target[i])}
                      </td>
                      <td className="bizMaterials">
                        {processRecipe(b, i)
                          .map(
                            ([j, n]) => products[j].name + ' ' + fineAmount(n),
                          )
                          .join('、') || '―'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {yard && (
        <p className="an-note">
          生産品　貨物船・旅客船・移民船・軍艦　／　この拠点の貨物船建造案件{' '}
          {b.shipOrders?.length ?? 0} 隻　／　専用船の建造{' '}
          {b.buildUntil != null && b.buildUntil > world.day ? '進行中' : 'なし'}
        </p>
      )}
      {!!inputs.size && (
        <>
          <strong>主要投入材と拠点の備蓄</strong>
          <div className="bizInputs">
            {[...inputs].map((i) => (
              <div key={i}>
                <b>{products[i].name}</b>
                <span>
                  在庫{' '}
                  <b data-tone={stock(i) === 0 ? 'red' : undefined}>
                    {quantity(stock(i))}
                  </b>
                </span>
                <span>
                  在庫原価{' '}
                  <b>{(stock(i) ?? 0) > 0 ? money(p?.unitCost?.[i]) : '―'}</b>
                </span>
                {yard && dockTarget(b, i) > 0 && (
                  <span>
                    <Term
                      name="造船所の在庫"
                      tip="造船所が市場から買い、自社の倉庫に置いている部品です。ほかの施設は使えません。右は、造船能力に合わせて確保したい量です。"
                    />{' '}
                    <b>
                      {quantity(dockHeld(b, i))} / {quantity(dockTarget(b, i))}
                    </b>
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <p className="an-note">
        売上・費用・税額は30日分です。各施設の黒字に
        {percent(corporateRate)}
        の法人税がかかります。在庫の増加は手元資金を減らします。内部留保は賃金や設備の増設、買収、新規参入に充てられます。余剰資金は家計への配当に回ります。所得税は実際に支給した額にかかります。
      </p>
    </section>
  )
}

export function Businesses({
  world,
  bases,
  openBase,
}: {
  world: World
  bases: Base[]
  openBase?: (id: string) => void
}) {
  const rate = world.usdPerCr ?? 1
  const money = priceLabel(rate)
  const [kind, select] = useState('')
  const [labor, setLabor] = useState<(typeof laborTypes)[number]>('全区分')
  const [state, choose] = useState<string>('すべて')
  const [order, sort] = useState<{ key: SortKey; asc: boolean }>({
    key: 'profit',
    asc: false,
  })
  const ledger = useMemo(() => enterpriseLedger(world, bases), [world, bases])
  const types = [...new Set(ledger.rows.map((row) => row.name))]
  const matching = kind
    ? ledger.rows.filter((row) => row.name === kind)
    : ledger.rows
  const ofType =
    labor === '全区分'
      ? matching
      : matching.filter((row) => laborType(row.base, row.name) === labor)
  const totals = performanceTotals(ofType)
  const rows = sortedOffices(
    state === 'すべて' ? ofType : ofType.filter((row) => row.state === state),
    order.key,
    order.asc,
  )
  const {
    rows: visible,
    page,
    pager,
  } = usePages(
    rows,
    '施設',
    [order.key, order.asc, state, kind, labor].join('/'),
  )
  const multiple = bases.length > 1 || !!openBase
  const [focus, setFocus] = useState<{ id: string; name: string }>()
  const current =
    focus &&
    ledger.rows.find(
      (row) => row.base.id === focus.id && row.name === focus.name,
    )
  const panel = useRef<HTMLDivElement>(null)
  const scroll = useRef({ x: 0, y: 0, row: -1 })
  const changed = useRef(false)
  function show(next?: typeof focus) {
    const table = panel.current?.querySelector('.an-scroll')
    if (table && next)
      scroll.current = {
        x: table.scrollLeft,
        y: table.scrollTop,
        row: [...table.querySelectorAll('.bizName')].indexOf(
          document.activeElement!,
        ),
      }
    changed.current = true
    setFocus(next)
  }
  useLayoutEffect(() => {
    if (!changed.current) return
    changed.current = false
    const el = panel.current
    if (!el) return
    const table = el.querySelector('.an-scroll')
    if (table && !focus) {
      table.scrollTop = scroll.current.y
      table.scrollLeft = scroll.current.x
    }
    el.scrollIntoView?.({ block: 'start' })
    const previous = !focus
      ? table?.querySelectorAll<HTMLButtonElement>('.bizName')[
          scroll.current.row
        ]
      : undefined
    ;(previous ?? el.querySelector('button'))?.focus({ preventScroll: true })
  }, [focus])
  if (current)
    return (
      <div ref={panel}>
        <BusinessDetail world={world} row={current} back={() => show()} />
      </div>
    )
  return (
    <div ref={panel}>
      <Part name="施設一覧">
        <section className="bizBoard" aria-label="施設の経営状況">
          <div className="bizHeading">
            <strong>
              <Factory size={18} />
              施設一覧
            </strong>
            <span>
              <span data-term="工場の敷地" tabIndex={0}>
                工場の敷地
              </span>
              　
              <b>
                {ledger.land.toFixed(1)} / {ledger.slots}
              </b>
            </span>
            <span>
              専用ドック　
              <b>
                {ledger.yards} / {ledger.docks} 枠
              </b>
            </span>
          </div>
          {!ledger.rows.length ? (
            <p className="an-note">設置済みの施設や閉鎖記録はありません。</p>
          ) : (
            <>
              <div className="bizTotals">
                <div>
                  現存施設（閉鎖を除く）
                  <b>{ofType.length - totals.closed} 件</b>
                </div>
                <div>
                  平均稼働率<b>{percent(totals.rate)}</b>
                </div>
                <div>
                  月間営業損益
                  <b data-tone={tone(totals.profit)}>
                    {money(totals.profit, true)}
                  </b>
                </div>
                <div>
                  法人税（30日）<b>{money(totals.tax)}</b>
                </div>
                <div>
                  内部留保<b>{money(totals.reserves)}</b>
                </div>
              </div>
              <div className="bizBar">
                <label>
                  <span>施設</span>
                  <Combo
                    value={kind}
                    aria-label="施設の種類"
                    onChange={(e) => {
                      select(e.target.value)
                      setLabor('全区分')
                      choose('すべて')
                    }}
                  >
                    <option value="">すべての施設</option>
                    {types.map((name) => (
                      <option key={name} value={name}>
                        {name === 'オフィス' ? 'バックオフィス' : name}
                      </option>
                    ))}
                  </Combo>
                </label>
                <label className="bizLaborFilter">
                  <span>人材区分</span>
                  <Combo
                    value={labor}
                    aria-label="人材区分"
                    onChange={(e) => {
                      setLabor(e.target.value as typeof labor)
                      choose('すべて')
                    }}
                  >
                    {laborTypes.map((label) => (
                      <option key={label} value={label}>
                        {label}（
                        {label === '全区分'
                          ? matching.length
                          : matching.filter(
                              (row) => laborType(row.base, row.name) === label,
                            ).length}
                        件）
                      </option>
                    ))}
                  </Combo>
                </label>
                <label>
                  <span>状態</span>
                  <Combo
                    value={state}
                    aria-label="施設の状態"
                    onChange={(e) => {
                      choose(e.target.value)
                    }}
                  >
                    {states.map((s) => (
                      <option key={s} value={s}>
                        {s}（
                        {s === 'すべて'
                          ? ofType.length
                          : ofType.filter((row) => row.state === s).length}
                        件）
                      </option>
                    ))}
                  </Combo>
                </label>
                <span className="bizCount">
                  <b>{rows.length}件</b>を表示
                  {state === 'すべて' && totals.closed > 0 && (
                    <>（閉鎖{totals.closed}件を含む）</>
                  )}
                </span>
                {(kind || labor !== '全区分' || state !== 'すべて') && (
                  <button
                    className="an-action"
                    onClick={() => {
                      select('')
                      setLabor('全区分')
                      choose('すべて')
                    }}
                  >
                    絞り込みを解除
                  </button>
                )}
                {pager}
              </div>
              <div
                className="an-scroll"
                key={[order.key, order.asc, state, page, kind, labor].join('/')}
              >
                <table aria-label="施設の採算と稼働">
                  <thead>
                    <tr>
                      <th>施設・生産品</th>
                      {multiple && <th>拠点</th>}
                      <th>状態</th>
                      {(Object.keys(headers) as SortKey[]).map((k) => {
                        const Icon =
                          order.key !== k
                            ? ArrowDownUp
                            : order.asc
                              ? ChevronUp
                              : ChevronDown
                        return (
                          <th
                            key={k}
                            data-default-column={
                              k === 'revenue' || k === 'profit' || undefined
                            }
                            aria-sort={
                              order.key !== k
                                ? 'none'
                                : order.asc
                                  ? 'ascending'
                                  : 'descending'
                            }
                          >
                            <button
                              onClick={() => {
                                sort({
                                  key: k,
                                  asc: order.key === k && !order.asc,
                                })
                              }}
                            >
                              {k === 'level' ? (
                                <span data-term="施設のLv.">{headers[k]}</span>
                              ) : (
                                headers[k]
                              )}
                              <Icon size={13} />
                            </button>
                          </th>
                        )
                      })}
                      <th>状態・閉鎖の理由</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(
                      ({ base: b, name, entry, state, level, site }) => {
                        const dock = name === '造船所'
                        const Icon = dock ? Ship : site ? Warehouse : Factory
                        return (
                          <tr key={b.id + '|' + name}>
                            <td>
                              <button
                                className="bizName"
                                onClick={() => show({ id: b.id, name })}
                              >
                                <Icon size={16} />
                                {name === 'オフィス' ? 'バックオフィス' : name}
                                <ChevronRight size={14} />
                              </button>
                              <small>
                                {dock
                                  ? b.unmanned
                                    ? '自動造船所'
                                    : '艦船の建造'
                                  : name === '住宅'
                                    ? '居住サービス'
                                    : academic(name)
                                      ? '研究・高等教育'
                                      : name === 'オフィス'
                                        ? '企業向けサービス'
                                        : name === '商社'
                                          ? '貿易事務'
                                          : isService(name)
                                            ? '地域サービス'
                                            : factoryItems(name)
                                                .map((i) => products[i].name)
                                                .join('・') || '保管・整備'}
                              </small>
                            </td>
                            {multiple && (
                              <td>
                                {openBase ? (
                                  <button onClick={() => openBase(b.id)}>
                                    {b.name}
                                    <ChevronRight size={13} />
                                  </button>
                                ) : (
                                  b.name
                                )}
                                <small>
                                  {names[b.bodyId]} ・{' '}
                                  {world.factions[b.ownerId]?.name}
                                </small>
                              </td>
                            )}
                            <td>
                              {name === '住宅' ? (
                                '入居率 ' +
                                percent(1 - (b.housing?.vacant ?? 0))
                              ) : (
                                <BusinessState entry={entry} />
                              )}
                              <small>
                                <LaborBadge base={b} name={name} />
                              </small>
                              {state === '閉鎖' && entry?.closedDay != null && (
                                <small>{date(entry.closedDay)}</small>
                              )}
                            </td>
                            <td>{money(entry?.revenue)}</td>
                            <td
                              data-tone={tone(entry?.profit)}
                              title={
                                entry
                                  ? (entry.profit * rate).toLocaleString(
                                      'ja-JP',
                                    )
                                  : undefined
                              }
                            >
                              {money(entry?.profit, true)}
                            </td>
                            <td>{level != null ? levelText(level) : '―'}</td>
                            <td>
                              <Staff entry={entry} />
                            </td>
                            <td>
                              {percent(entry?.rate)}
                              {entry && (
                                <div className="bizMeter" data-status={state}>
                                  <div
                                    style={{ width: 100 * entry.rate + '%' }}
                                  />
                                </div>
                              )}
                            </td>
                            <td
                              title={
                                entry
                                  ? (entry.reserves * rate).toLocaleString(
                                      'ja-JP',
                                    )
                                  : undefined
                              }
                            >
                              {money(entry?.reserves)}
                              <ReserveBar rate={rate} entry={entry} />
                            </td>
                            <td className="bizReason">
                              {name === '住宅'
                                ? '家計保有'
                                : entry?.reason ||
                                  (entry ? '―' : '初回集計待ち')}
                              {!!entry?.reinvested && (
                                <small>再投資 {money(entry.reinvested)}</small>
                              )}
                            </td>
                          </tr>
                        )
                      },
                    )}
                  </tbody>
                </table>
                {!rows.length && (
                  <p className="an-note">この状態の施設はありません。</p>
                )}
              </div>
              <Note>
                雇用人数と全稼働時の定員は最新値です。施設名を選ぶと、売上・費用、給与、法人税、主要投入材を確認できます。営業損益は決算期間の30日分です。上の合計と平均は選択した施設の種類と人材区分に該当する現存施設のみを対象とし、未集計の値を除きます。閉鎖した施設は敷地を使いません。
              </Note>
            </>
          )}
        </section>
      </Part>
      <Part name="設備">
        {bases.length === 1 && bases[0].status !== 'abandoned' ? (
          <FactoryProfile b={bases[0]} f={world.factions[bases[0].ownerId]} />
        ) : (
          <RegionalFacilities w={world} bases={bases} openBase={openBase} />
        )}
      </Part>
      <Part name="建設計画">
        <BuildingPlans w={world} bases={bases} openBase={openBase} />
      </Part>
    </div>
  )
}
