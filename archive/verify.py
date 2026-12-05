import re
l = open('/Users/mymac/tt/periodic-table.html').read().splitlines()
style = l[6]  # L7 (0-indexed 6)
for m in re.finditer(r'\.cell\.block-([a-z]+)\{background:rgba\((\d+),(\d+),(\d+),([0-9.]+)\)', style):
    print('block-'+m.group(1), '->', m.group(2), m.group(3), m.group(4))
print('block-s occurrences:', style.count('block-s{background'))
print('block-p occurrences:', style.count('block-p{background'))
print('block-d occurrences:', style.count('block-d{background'))
print('block-f occurrences:', style.count('block-f{background'))
print('block-main occurrences:', style.count('block-main{background'))
print()
print('block-d background value:', re.search(r'block-d\{background:[^;]+;', style).group(0))
print('block-f background value:', re.search(r'block-f\{background:[^;]+;', style).group(0))
print('block-main background value:', re.search(r'block-main\{background:[^;]+;', style).group(0))
print()
legend = l[12]  # L13
for m in re.finditer(r'style="background:([^"]+)"', legend):
    print('legend chip:', m.group(1))
for m in re.finditer(r'class="block-legend__label">([^<]+)<', legend):
    print('legend label:', m.group(1))
content = open('/Users/mymac/tt/periodic-table.html').read()
for old in ['110,210,130','255,130,90','100,170,255','250,200,110','210,130,80']:
    print('old', repr(old), ':', content.count(old))
