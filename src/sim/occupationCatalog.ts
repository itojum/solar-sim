export const occupations = [
  '自給農民',
  '農林水産従事者',
  '一般作業員',
  'サービス従事者',
  '技能労働者',
  '事務職員',
  '技術者',
  '専門職',
  '研究者',
  '管理職',
  '公務員',
  '軍人',
] as const
export const schooling = [
  '基礎教育未修了',
  '初等教育',
  '中等教育',
  '職業教育',
  '高等教育',
  '大学院教育',
] as const
export const [
  self,
  farm,
  manual,
  service,
  skilled,
  clerk,
  engineer,
  professional,
  scientist,
  manager,
  civil,
  forces,
] = occupations.map((_, i) => i)
export const desk = new Set(['商社', 'オフィス', '情報通信', '金融・保険'])
// A shop has the same post categories in hiring, vacancies and the
// occupation ledger. Equipment levels and counts remain live.
export type Roles = { primary: number; specialist: number; crew: number }
const production: Roles = { primary: manual, specialist: engineer, crew: 0.07 }
const jobs = new Map<string, Roles>()
function register(
  name: string,
  primary: number,
  specialist = engineer,
  crew = 0,
) {
  jobs.set(name, { primary, specialist, crew })
}
register('農場', farm, engineer, 0.02)
register('造船所', manual, engineer, 0.18)
register('研究所', scientist)
register('大学', professional)
for (const name of desk)
  register(
    name,
    clerk,
    name === '金融・保険' || name === 'オフィス' ? professional : engineer,
  )
for (const name of ['医療', '教育・職業訓練'])
  register(name, service, professional)
for (const name of ['介護', '保育', '商業・生活支援', '旅客・観光'])
  register(name, service)
export function rolesFor(name: string) {
  return jobs.get(name) ?? production
}
