import json, os, re

E = json.load(open('elements.js'))
FIELDS = {}
for z in range(1, 119):
    p = 'data/infobox_%d.json' % z
    if os.path.exists(p):
        try:
            FIELDS[z] = json.load(open(p))
        except Exception:
            pass

def gv(f, key):
    for k, v in f.items():
        if k.lower() == key:
            return v
    return None

def first_num(s):
    m = re.search(r'(\d+(?:\.\d+)?)', str(s))
    return float(m.group(1)) if m else None

print("=== vdw: stored vs Wikipedia infobox ===")
bad = []
for e in E:
    f = FIELDS.get(e['z'], {})
    raw = gv(f, 'Van der Waals radius')
    box = first_num(raw) if raw else None
    if box is not None and e.get('vdw') is not None and abs(box - e['vdw']) > 1:
        bad.append((e['s'], e['vdw'], box))
print(bad)

print("\n=== sound: stored vs infobox raw ===")
for e in E:
    f = FIELDS.get(e['z'], {})
    raw = gv(f, 'speed of sound rod at r.t.') or gv(f, 'speed of sound rod at 20') or gv(f, 'speed of sound')
    if raw is None:
        continue
    nums = [float(x) for x in re.findall(r'(\d+(?:\.\d+)?)', str(raw)) if float(x) >= 50]
    if nums and e.get('sound') and abs(nums[0] - e['sound']) > 1:
        print('  ', e['s'], 'stored', e['sound'], 'raw', nums, str(raw)[:60])

print("\n=== density vs infobox ===")
for e in E:
    f = FIELDS.get(e['z'], {})
    raw = gv(f, 'density')
    if raw is None:
        continue
    v = first_num(raw)
    u = str(raw).lower()
    if 'g/l' in u:
        v = v / 1000
    elif 'kg/m' in u:
        v = v / 1000
    if e.get('rho') is not None and abs(v - e['rho']) > max(0.01, abs(v) * 0.02):
        print('  ', e['s'], 'stored', e['rho'], 'infobox', v, str(raw)[:50])

print("\n=== mp/bp/sub vs infobox ===")
for e in E:
    f = FIELDS.get(e['z'], {})
    for key, store in (('melting point', 'mp'), ('boiling point', 'bp'), ('sublimation', 'sub')):
        raw = gv(f, key)
        if raw is None:
            continue
        v = first_num(raw)
        if v is None:
            continue
        if e.get(store) is not None and abs(v - e[store]) > 1:
            print('  ', e['s'], key, 'stored', e[store], 'infobox', v, str(raw)[:50])

print("\n=== empty keys ===")
keys = set()
for e in E:
    keys.update(e.keys())
for k in sorted(keys):
    n = sum(1 for e in E if e.get(k) is not None)
    if n == 0:
        print('  empty:', k)
