import urllib.request, re, json, sys

def wiki(title):
    url = 'https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&format=json&titles=%s&rvslots=main' % title
    with urllib.request.urlopen(url, timeout=15) as r:
        d = json.load(r)
    p = list(d['query']['pages'].values())[0]
    return p['revisions'][0]['slots']['main']['*']

tests = {
 'Sodium': ['Electronegativity'],
 'Chromium': ['Mohs hardness', 'Vickers hardness', 'Bulk modulus'],
 'Carbon': ['Mohs hardness', 'Melting point', 'Boiling point', 'Sublimation'],
 'Gallium': ['resistivity', 'Melting point'],
 'Krypton': ['speed of sound'],
 'Tantalum': ['electron configuration'],
 'Polonium': ['halflife', 'half-life'],
 'Radon': ['half-life'],
 'Radium': ['half-life'],
 'Copernicium': ['Melting point', 'Boiling point', 'phase'],
 'Iron': ['Melting point', 'Boiling point', 'resistivity', 'Curie'],
 'Copper': ['Thermal conductivity', 'resistivity'],
}
for title, keys in tests.items():
    txt = wiki(title)
    for k in keys:
        for m in re.finditer(r'[^\n]*%s[^\n]*' % k, txt, re.I):
            print(title, '|', m.group(0).strip()[:160])
    print('---')
