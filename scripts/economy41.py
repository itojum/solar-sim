"""Generate the self-contained report from two complete headless runs."""
import csv, json, sys, pathlib, math
from pathlib import Path
root=Path(sys.argv[1])
out=Path("docs/reports/economy41")
names=['農業・食料','採鉱','水道・電力','製造','建設・住宅','商業・生活支援','情報通信','医療・介護・保育','教育・研究','金融・保険','旅客・観光','公共・その他']
data=[]
with out.with_suffix('.csv').open('w', encoding='utf-8-sig', newline='') as f:
 writer=csv.writer(f,lineterminator='\n')
 writer.writerow(['seed','year','population','realGDP','perCapita','unemploymentPct','wage30days','realWage30days']+[s+' (%)' for s in names])
 for seed in [2026,77]:
  with (root/f'new{seed}.csv').open() as src:
   rows=list(csv.reader(src))[1:]
  assert len(rows)==201
  a=[]
  for j,r in enumerate(rows):
   assert int(r[0])==2026+j
   v=r[1:7]+r[-12:]
   writer.writerow([seed,r[0]]+v)
   if not j:continue
   vals=list(map(float,v))
   assert all(math.isfinite(x) for x in vals) and abs(sum(vals[6:])-100)<0.001
   a.append(vals)
  data.append(a)
out.with_suffix('.html').write_text(Path('scripts/economy41.html').read_text().replace('/*DATA*/',json.dumps(data,separators=(',',':'))).replace('/*NAMES*/',json.dumps(names,ensure_ascii=False)))
