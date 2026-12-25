"""Render v34 report after population-study.mjs. No external packages."""
import json,csv,sys
from pathlib import Path
out=Path('docs/reports')
version=int(sys.argv[1]) if len(sys.argv)>1 else 34
name='population' if version==34 else 'population35'
s=json.load(open('/tmp/population-study.json' if version==34 else '/tmp/new2026.json'))
def first(rows,metric):
 for i in range(1,len(rows)-4):
  if all(rows[j]['p'] and (rows[j]['birth']<rows[j]['death'] if metric=='natural' else rows[j]['p']<rows[j-1]['p']) for j in range(i,i+5)):
   return rows[i]['year']
for a in s.values():
 rows=a['rows']
 a['natural']=first(rows,'natural')
 a['decline']=first(rows,'total')
 a['peak']=max(rows,key=lambda r:r['p'])['year']
with (out/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,lineterminator='\n')
 w.writerow('国ID 国名 年初 人口 出生 死亡 うち封鎖 うち欠乏 全転入 全転出 観測人年 国際地上流入 国際地上流出 65歳以上比率 20〜39歳比率 出生低下係数 生活負担係数 粗出生率‰ 粗死亡率‰ 国際地上流入率‰ 国際地上流出率‰'.split())
 for key,c in s.items():
  for r in c['rows']:
   exp=r['exposure']
   rates=[round(1000*r[k]/exp,6) if exp else '' for k in ['birth','death','inbound','outbound']]
   w.writerow([key,c['name'],*[round(x,6) for x in r.values()],*rates])
   for k in tuple(r):
    r[k]=round(r[k],6 if k in ['elder','adult'] else 2)
   del r['stress'],r['transition'],r['short'],r['war']
   r['net']=r['inbound']-r['outbound']
   r['natural']=r['birth']-r['death']
html=Path('scripts/population-report.template.html').read_text()
tokens=json.loads(Path(f'scripts/population-{version}.json').read_text())
tokens.update(version=version,count=len(s),new=len(s)-6,file=name,other=69-version,link='population35' if version==34 else 'population')
for key,value in tokens.items():
 html=html.replace('{{'+key+'}}',str(value))
(out/(name+'.html')).write_text(html.replace('/*DATA*/',json.dumps(list(s.values()),ensure_ascii=False,separators=(',',':'))))
