"""Aggregate annual census exports for the paired mortality study."""
import csv,json
from pathlib import Path
folder=Path('docs/reports')
for_csv=[]
data={}
for seed in (2026,77):
    data[seed]={}
    for version in (35,36):
        groups=json.loads(Path(f'/tmp/new{seed}.json' if version==35 else f'/tmp/final36-{seed}.json').read_text())
        annual=[[] for i in range(201)]
        result={'世界全体':[]}
        def summary(rows):
            def total(key):return sum(r.get(key,0) for r in rows)
            p=total('p')
            exposure=total('exposure')
            def rate(key):return round(total(key)*1000/exposure,3) if exposure else None
            def mean(key,scale=1):
                if p and key in rows[0]:return round(sum(r[key]*r['p'] for r in rows)*scale/p,3)
            return [round(p),rate('birth'),rate('death'),mean('standard'),mean('life'),mean('healthy'),mean('elder',100),round(total('space')) if version==36 else None]
        for country in groups.values():
            values=[None]*201
            for r in country['rows']:
                idx=r['year']-2026
                annual[idx].append(r)
                if r['p']:values[idx]=summary([r])
            result[country['name']]=values
        for i,rows in enumerate(annual):
            assert rows and abs(sum(r['inbound']-r['outbound'] for r in rows))<0.01
            result['世界全体'].append(summary(rows))
        for key,series in result.items():
            for i,row in enumerate(series):
                if row:for_csv.append([seed,version,key,2026+i,*row])
        print(seed,version,max((r[0],i+2026) for i,r in enumerate(result['世界全体'])),result['世界全体'][-1])
        data[seed][version]=result
with (folder/'population36.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f,lineterminator='\n')
    w.writerow('シード 版 集計対象 年初 人口 出生率‰ 死亡率‰ 年齢調整死亡率‰ 平均寿命 健康寿命 65歳以上% 都市圏外人口'.split())
    w.writerows(for_csv)
js=json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<','\\u003c')
(folder/'population36.html').write_text(Path('scripts/health-report.html').read_text().replace('/*DATA*/',js))
