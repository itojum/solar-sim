"""Build the paired 200-year report. Usage: python3 scripts/economy42.py RUN_DIR [OUTPUT_DIR]"""
import csv
import json
import math
from pathlib import Path
import sys

root = Path(sys.argv[1])
out = Path(sys.argv[2] if len(sys.argv) > 2 else 'docs/reports')
out.mkdir(parents=True, exist_ok=True)
names = ['農業・食料','採鉱','水道・電力','製造','建設・住宅','商業・生活支援','情報通信','医療・介護・保育','教育・研究','金融・保険','旅客・観光','公共・その他']
columns = ['population','realGDP','perCapita','unemployment','wage','realWage']
columns += [f'sector{i}' for i in range(len(names))]
columns += ['market','income','expenditure','consumption','investment','government',
            'vacancies','hours','hourly','arrears','access','living','closures','bankCrises']
data, rows = [], []
for seed in (2026,77):
    with (root / f'new{seed}.csv').open() as src:
        reader = csv.DictReader(src)
        records = list(reader)
    if len(records) != 201:
        raise ValueError(f'Incomplete run for seed {seed}')
    if not data:
        keys = columns + [k for k in reader.fieldnames if k not in columns + ['year','memoryMB']]
        rows.append(['seed','year','population','realGDP','perCapita','unemploymentPct',
                     'wage30days','realWage30days'] + [s+' (%)' for s in names] + keys[18:])
    series = []
    for j,r in enumerate(records):
        if int(r['year']) != 2026+j:
            raise ValueError(f'Unexpected year for seed {seed}')
        rows.append([seed,r['year']] + [r[k] for k in keys])
        if j:
            v = [float(r[k]) for k in columns]
            if not all(map(math.isfinite,v)) or abs(sum(v[6:18])-100) >= .001 or not v[18]:
                raise ValueError(f'Invalid observation for seed {seed} in {2026+j}')
            series.append(v + [100*(v[i]-v[18])/v[18] for i in [19,20]])
    data.append(series)

with (out/'economy42.csv').open('w', encoding='utf-8-sig', newline='') as f:
    csv.writer(f,lineterminator='\n').writerows(rows)
old = {2026: [], 77: []}
with (Path(__file__).resolve().parents[1]/'docs/reports/economy41.csv').open(encoding='utf-8-sig') as f:
    for row in list(csv.reader(f))[1:]:
        if row[1]=='2026':
            continue
        values=old[int(row[0])]
        assert int(row[1]) == 2027+len(values)
        values.append(list(map(float, row[2:8])))
assert all(len(row)==200 for row in old.values())
html = Path(__file__).with_suffix('.html').read_text()
html = html.replace('/*OLD*/',json.dumps(list(old.values()),separators=(',',':')))
html = html.replace('/*DATA*/',json.dumps(data,separators=(',',':')))
(out/'economy42.html').write_text(html.replace('/*NAMES*/',json.dumps(names,ensure_ascii=False)))
