"""Build the inter-seed growth study using the existing chart renderer."""
import csv,json,math,sys
from pathlib import Path
src=Path(sys.argv[1])
out=Path('docs/reports')
latest=int(sys.argv[2]) if len(sys.argv)>2 else 39
previous=latest-1
data={}
if latest==40:
    with (out/'growth39.csv').open(encoding='utf-8-sig') as inp:
        header,*history=csv.reader(inp)
    for seed in (2026,77):
        with (src/f'base{seed}.csv').open('w') as f:
            writer=csv.writer(f)
            writer.writerow(header[2:])
            writer.writerows(row[2:] for row in history if row[:2]==['39',str(seed)])
with (out/f'growth{latest}.csv').open('w',encoding='utf-8-sig') as f:
    writer=csv.writer(f,lineterminator='\n')
    for key,version in [('base',previous),('new',latest)]:
        data[version]=[]
        for seed in [2026,77]:
            with (src/f'{key}{seed}.csv').open() as file:
                h,*rows=csv.reader(file)
            if key=='base' and seed==2026:
                writer.writerow(['version','seed',*h])
            assert len(rows)==201
            series=[]
            for i,r in enumerate(rows):
                assert int(r[0])==2026+i and len(r)==len(h)
                vals=[float(x) if x else None for x in r[1:]]
                if i:
                    assert all(map(math.isfinite,vals))
                    assert abs(vals[2]-vals[11]-vals[12])<0.001
                    assert abs(vals[2]-vals[9]/100*(1-vals[3]/100)*vals[7]*365.2425/7*vals[10])<0.1
                writer.writerow([version,seed,*r])
                series.append(vals)
            data[version].append(series)
html=Path('scripts/labor38.html').read_text().replace('労働市場と経済成長の200年','1人当たり実質GDPを分解する').replace('同じシードで介入せずに進めた2つの世界。','同じ版の2つのシードを比較。').replace('シード 2026</button>','第38版</button>').replace('シード 77</button>','第39版</button>').replace('第38版</span>','シード2026</span>').replace('第37版</span>','シード77</span>').replace('title="第38版"','title="シード2026"').replace('title="第37版"','title="シード77"').replace('旧版比','77比').replace('labor38.csv','growth39.csv').replace('let seed=2026','let seed=38').replace('seed=k?77:2026','seed=k?39:38')
html=html[:html.index('<p>第37版')] + '''<p>転職者数は延べ人数です。シード2026と77は別々の架空史です。</p>
</aside></main>
<footer><h2>指標の読み方</h2>
<p>1人当たり実質GDPは、総人口に対する労働力人口の比率、労働力人口のうち就業した割合、年間労働時間、時間当たり実質GDPの積です。時間当たりの値は週の勤務時間を年換算した推計です。財は中間投入を控除、サービス等には研究・大学支出を含みます。</p>
<p>人口は年初、その他は前年中に締まった30日決算を集計。地上の国際移民は同じ天体で国境を越えた延べ人数。禁輸率は居住者のいる国の全組み合わせに対する全面禁輸の割合です。輸出は名目年換算。各国の分裂や戦争によっても指標は変わります。</p>
</footer>
''' + html[html.index('<script>'):]
html=html[:html.index('const metrics=')]+'''const metrics=[
 ['1人当たり実質GDP',2,1,'Cr'],
 ['時間当たり実質GDP',10,1,'Cr'],
 ['労働力人口の総人口比',9,1,'%'],
 ['失業率',3,1,'%'],
 ['平均週労働時間',7,1,'時間'],
 ['実質平均月給',5,1,'Cr'],
 ['財の実質付加価値／人',11,1,'Cr'],
 ['サービス等の実質付加価値／人',12,1,'Cr'],
 ['全面禁輸率',14,1,'%'],
 ['国際輸出額',13,1e12,'兆Cr'],
 ['地上の国際移民',15,1e4,'万人'],
 ['居住人口',0,1e8,'億人'],
 ['実質GDP',1,1e12,'兆Cr'],
 ['医療普及率',6,1,'%'],
 ['平均月給',4,1,'Cr']
]
''' +html[html.index('const print='):]
if latest==40:
    html=html.replace("第38版</button>", "第40版</button>").replace("let seed=38","let seed=40").replace("seed=k?39:38","seed=k?39:40").replace("growth39.csv","growth40.csv")
    html=html.replace("1人当たり実質GDPを分解する","経済成長と暮らしの200年").replace("人口は年初","第40版では加工品と中間投入の品質を実質GDPに、在庫品質を実質賃金の物価調整に反映しています。版の違いには評価方法の変更と歴史の分岐も含まれます。平均月給は税引き前の30日分です。人口は年初")
    start=html.index("const metrics=[")
    end=html.index("const print=")
    items=html[start:end].splitlines()[1:-1]
    order=[12,0,3,11,14,5,1,4,2,6,7,8,9,10,13]
    html=html[:start]+"const metrics=[\n"+",\n".join(items[i].rstrip(",") for i in order)+"\n]\n"+html[end:]
(out/f'growth{latest}.html').write_text(html.replace('/*DATA*/',json.dumps(data,separators=(',',':'))))
