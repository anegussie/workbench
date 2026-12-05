import json, time, os, urllib.request, urllib.parse
els = json.load(open('data/elements_full.json'))
out = {}
for e in els:
    z = e['z']
    path = 'data/lead_%d.json' % z
    if os.path.exists(path):
        out[z] = json.load(open(path))
        continue
    url = ("https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext"
           "&exsectionformat=plain&format=json&formatversion=2&titles=" + urllib.parse.quote(e['n']))
    txt = ''
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (periodic-table-reference/1.0)'})
            d = json.load(urllib.request.urlopen(req, timeout=20))
            txt = d['query']['pages'][0].get('extract', '')
            break
        except Exception as ex:
            print('retry', z, ex)
            time.sleep(5)
    json.dump(txt, open(path, 'w'))
    out[z] = txt
    print(z, len(txt))
    time.sleep(0.8)
merged = {}
for z in range(1, 119):
    merged[z] = json.load(open('data/lead_%d.json' % z))
json.dump(merged, open('data/leads.json', 'w'))
print('total', sum(1 for v in merged.values() if v))
