"""Publish paired annual world series from the labour study."""
import csv
import io
import json
import math
import sys
from pathlib import Path

source = Path(sys.argv[1])
out = Path("docs/reports")
columns = ["year", "population", "realGDP", "perCapita", "unemployment",
           "wage", "realWage", "access", "hours", "switches"]
table = io.StringIO()
writer = csv.writer(table, lineterminator="\n")
writer.writerow(["シード", "版", "年初", "居住人口", "実質GDP（Cr）",
                 "1人当たり実質GDP（Cr）", "失業率（%）", "平均月給（Cr）",
                 "実質平均月給（Cr）", "医療普及率（%）", "週労働時間",
                 "30日当たりの転職者数"])
data = {}
for seed in (2026, 77):
    data[seed] = []
    for version in (38, 37):
        file = source / f"v{version}-{seed}.csv"
        series = []
        with file.open(encoding="utf-8-sig", newline="") as src:
            rows = csv.DictReader(src)
            if not set(columns).issubset(rows.fieldnames or []):
                raise ValueError(f"Unexpected header in {file}: {rows.fieldnames}")
            for i, row in enumerate(rows):
                year = int(row["year"])
                values = [float(row[key]) if row[key] else None for key in columns[1:]]
                if year != 2026+i or any(v is not None and not math.isfinite(v) for v in values):
                    raise ValueError(f"Invalid year or value for {year} in {file}")
                if not values[0] or (i and any(v is None for v in values[:7])):
                    raise ValueError(f"Missing observation for {year} in {file}")
                if i and any(not 0 <= values[k] <= 100.00001 for k in (3, 6)):
                    raise ValueError(f"Invalid percentage for {year} in {file}")
                if version == 37:
                    values[8] = None  # The old version did not record job switches.
                values[0] = round(values[0])
                writer.writerow([seed, version, year, *values])
                series.append(values)
        if len(series) != 201:
            raise ValueError(f"Incomplete time series in {file}")
        data[seed].append(series)

template = Path("scripts/labor38.html").read_text()
html = template.replace("/*DATA*/", json.dumps(data, allow_nan=False, separators=(",", ":")))
(out / "labor38.csv").write_text(table.getvalue(), encoding="utf-8-sig")
(out / "labor38.html").write_text(html, encoding="utf-8")
