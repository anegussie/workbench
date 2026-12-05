import json

# Load element data produced by gen_full.py
with open('/Users/mymac/tt/elements.json') as f:
    data = json.load(f)
elems = data['elems']
pos = data['pos']


def js_num(v):
    return 'null' if v is None else str(v)


def elem_to_js(e):
    ov = e.get('ov', []) or []
    return (
        '{z:' + str(e['z']) + ',\n'
        's:"' + e['s'] + '",\n'
        'n:"' + e['n'] + '",\n'
        'm:' + str(e['m']) + ',\n'
        'cat:"' + e['cat'] + '",\n'
        'blk:"' + e['blk'] + '",\n'
        'en:' + js_num(e.get('en')) + ',\n'
        'rw:' + js_num(e.get('rw')) + ',\n'
        'ph:"' + e['ph'] + '",\n'
        'natural:' + ('true' if e.get('natural') else 'false') + ',\n'
        'stable:' + ('true' if e.get('stable') else 'false') + ',\n'
        'ion1:' + js_num(e.get('ion1')) + ',\n'
        'mp:' + js_num(e.get('mp')) + ',\n'
        'bp:' + js_num(e.get('bp')) + ',\n'
        'rho:' + js_num(e.get('rho')) + ',\n'
        'cov:' + js_num(e.get('cov')) + ',\n'
        'epot:' + js_num(e.get('epot')) + ',\n'
        'ar:' + js_num(e.get('ar')) + ',\n'
        'ov:[' + ', '.join(str(x) for x in ov) + '],\n'
        'ec:' + json.dumps(e.get('ec', '')) + ',\n'
        'uses:' + json.dumps(e.get('uses', '')) + '\n  }'
    )


lines = ['const ELEMENTS = [\n    ' + ',\n    '.join(elem_to_js(e) for e in elems) + '\n];']

pos_lines = []
for z in sorted(pos):
    r, c = pos[z]
    pos_lines.append('  ' + str(z) + ':[' + str(r) + ',' + str(c) + ']')
lines.append('const POS = {\n' + ',\n'.join(pos_lines) + '\n};')

with open('/Users/mymac/tt/elements.js', 'w') as f:
    f.write('\n'.join(lines) + '\n')

print('Wrote %d elements and %d positions to elements.js' % (len(elems), len(pos)))
