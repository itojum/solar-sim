"""Generate annual matched-run chart and source table from health-study.mjs."""
from pathlib import Path
import csv,json,sys
folder=Path(sys.argv[1])
out=Path('docs/reports')
data={}
with (out/'health37.csv').open('w',encoding='utf-8-sig') as f:
    writer=csv.writer(f,lineterminator='\n')
    writer.writerow(['シード','版','年初','居住人口','平均寿命','年間死亡率‰','医療普及率%','医療注文率%','65歳以上%'])
    for seed in (2026,77):
        data[seed]=[]
        for ver in (37,36):
            group=[]
            with (folder/f'v{ver}-{seed}.csv').open() as src:
                for i,row in enumerate(list(csv.reader(src))[1:]):
                    year,p,l,d,a,o,e=row
                    assert int(year)==2026+i and (not i or 0<=float(a)<=float(o)<=100)
                    writer.writerow([seed,ver,year,round(float(p)),l,d,a,o,e])
                    group.append([float(l),float(d) if d else None,float(a) if a else None,round(float(p)/1e8,5)])
            assert len(group)==201
            data[seed].append(group)
html=Path('scripts/health37.html').read_text().replace('/*DATA*/',json.dumps(data,separators=(',',':')))
(out/'health37.html').write_text(html)
