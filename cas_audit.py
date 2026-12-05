#!/usr/bin/env python3
"""Audit the CAS registry numbers in elements.js against Wikipedia element infoboxes."""
import json, re, time, urllib.request, sys

els = open('elements.js').read()
data = json.loads(re.sub(r'^//.*\n', '', els).replace('const ELEMENTS = ', '').rstrip().rstrip(';'))

TITLES = {
    'Al': 'Aluminium', 'Cs': 'Caesium',
}
def title(e):
    return TITLES.get(e['s'], e['n'])

out = {}
for i, e in enumerate(data):
    t = title(e)
    url = 'https://en.wikipedia.org/api/rest_v1/page/html/' + urllib.request.quote(t)
    try:
        h = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'data-audit/1.0'}), timeout=15).read().decode()
        idx = h.find('CAS_Registry_Number')
        seg = re.sub(r'<[^>]+>', ' ', h[idx:idx + 900]) if idx >= 0 else ''
        seg = ' '.join(seg.split())
        nums = re.findall(r'\d{2,5}-\d{2}-\d{2}', seg)
        out[e['s']] = {'page': t, 'wiki': nums}
    except Exception as ex:
        out[e['s']] = {'page': t, 'error': str(ex)}
    if i % 20 == 0:
        print('%d/%d' % (i + 1, len(data)), flush=True)
    time.sleep(0.15)

print('\n--- differences vs app data ---')
diff = []
for e in data:
    cur = e.get('cas') or ''
    wiki = out[e['s']].get('wiki', [])
    if not wiki:
        diff.append((e['s'], cur, 'no CAS on page'))
        continue
    if cur not in wiki:
        diff.append((e['s'], cur or '(empty)', ' | '.join(wiki)))
print(len(diff), 'elements differ')
for d in diff:
    print('  %-3s app=%-16s wikipedia=%s' % d)
json.dump(out, open('cas_audit_wikipedia.json', 'w'), indent=1)
