"""統計データを src/area.json にまとめる: python3 -I scripts/area.py <データの置き場>
元データ（e-Stat 統計地理情報システム、500mメッシュ、第1次メッシュごとの zip）
  T001141 令和2年国勢調査 人口及び世帯 / T001108 同 就業状態等及び従業地・通学地 / T001162 令和3年経済センサス 産業別従業者数
国土数値情報 駅別乗降客数 S12-25（UTF-8 の geojson を s12.geojson として置く）CC BY 4.0
"""
import base64, collections, csv, glob, io, json, math, os, re, sys, unicodedata, zipfile
D, HERE = sys.argv[1], os.path.dirname(os.path.abspath(__file__))
def table(s, cols):
    out = {}
    for f in glob.glob(f'{D}/{s}-*.zip'):
        z = zipfile.ZipFile(f); r = csv.reader(io.StringIO(z.read(z.namelist()[0]).decode('cp932', 'replace'))); h = next(r); next(r); ix = [h.index(s + c) for c in cols]
        for row in r: out[row[0]] = [int(row[i]) if row[i].isdigit() else 0 for i in ix]
    return out
pop, com, emp = table('T001141', ['001']), table('T001108', ['090']), table('T001162', ['022', '038', '036', '037'])  # 全産業, 教育, 宿泊・飲食, 生活関連・娯楽
def xy(k):  # 南西端を1/2メッシュ単位の整数で
    la, lo = int(k[:2]) * 80 + int(k[4]) * 10 + int(k[6]) , int(k[2:4]) * 80 + int(k[5]) * 10 + int(k[7]); q = int(k[8]) - 1
    return la * 2 + q // 2, lo * 2 + q % 2
rows = []
for k in set(pop) | set(emp):
    e, u, m, n = emp.get(k, [0] * 4); v = [*pop.get(k, [0]), *com.get(k, [0]), e, u, m + n]; y, x = xy(k); lng, lat = 100 + (x + .5) / 160, (y + .5) / 240
    if v[0] + v[2] >= 10 and 138.2 <= lng <= 141.2 and 34.6 <= lat <= 37.3: rows.append((y, x, *v))
rows.sort(); buf = bytearray()
def put(n):
    while n > 127: buf.append(n & 127 | 128); n >>= 7
    buf.append(n)
py = px = 0
for y, x, *v in rows:
    put(y - py); put(x if y != py else x - px); py, px = y, x
    for n in v: put(n)
norm = lambda s: re.sub(r'ヶ', 'ケ', re.sub(r'[〈（(].*$', '', unicodedata.normalize('NFKC', s).replace('(', '（'))).strip()
real = json.load(open(f'{HERE}/../src/stations.json', encoding='utf8'))['stations']; byname = collections.defaultdict(list)
for s in real: byname[norm(s[1])].append(s)
dist = lambda a, b, c, d: math.hypot((a - c) * 91000, (b - d) * 111000)
riders, odd, lost, ops = collections.Counter(), [], 0, collections.defaultdict(dict)
for f in json.load(open(f'{D}/s12.geojson', encoding='utf8'))['features']:
    p, g = f['properties'], f['geometry']['coordinates']; lng, lat = g[len(g) // 2][:2]
    if not (138.2 <= lng <= 141.2 and 34.6 <= lat <= 37.3): continue
    a, b = (p['S12_061'] or 0) if p['S12_059'] == 1 else 0, (p['S12_057'] or 0) if p['S12_055'] == 1 else 0
    if not a and not b: continue
    n = a or b
    if a and b and not .7 < a / b < 1.4: odd.append((p['S12_001'], p['S12_002'], p['S12_003'], b, a)); n = min(a, b) if a > b else b
    c = [s for s in byname[norm(p['S12_001'])] if dist(lng, lat, s[2], s[3]) < 900]
    if not c: lost += 1; continue
    s = min(c, key=lambda s: dist(lng, lat, s[2], s[3])); riders[s[0]] += n; ops[p['S12_002'] + '|' + p['S12_003']][s[0]] = n
json.dump({'cells': base64.b64encode(bytes(buf)).decode(), 'riders': [riders.get(s[0], 0) for s in real]}, open(sys.argv[2] if len(sys.argv) > 2 else f'{HERE}/../src/area.json', 'w'), separators=(',', ':'))
json.dump(ops, open(f'{D}/ops.json', 'w'), ensure_ascii=False)
print(len(rows), 'メッシュ', [sum(r[i] for r in rows) for i in range(2, 7)], '駅', len(real), '乗降客数あり', sum(1 for s in real if riders.get(s[0])), '照合できず', lost, '前年と大きく違う', len(odd)); print(odd[:14])
