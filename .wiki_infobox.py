import urllib.request, re, json, sys
def get(title):
    url='https://en.wikipedia.org/w/api.php?action=parse&page=%s&prop=wikitext&format=json'%title
    req=urllib.request.Request(url, headers={'User-Agent':'Mozilla/5.0 (compatible; research/1.0)'})
    d=json.load(urllib.request.urlopen(req, timeout=20))
    return d['parse']['wikitext']['*']
keys=sys.argv[1:]
titles=['Sodium','Chromium','Carbon','Tantalum','Polonium','Radon','Radium','Copernicium','Krypton','Iron','Copper','Cerium','Arsenic']
for t in titles:
    txt=get(t)
    m=re.search(r'\{\{Infobox element(.{0,6000}?)\}\}', txt, re.S)
    if not m: print(t, 'no infobox'); continue
    blk=m.group(1)
    for k in keys:
        mm=re.findall(r'\|\s*%s\s*=\s*([^\n|}]{0,120})'%k, blk, re.I)
        if mm: print(t, '|', k, '=', ' ; '.join(x.strip() for x in mm[:3]))
    print('---')
