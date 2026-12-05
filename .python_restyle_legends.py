import re

p = '/Users/mymac/tt/periodic-table.html'
with open(p, 'r') as f:
    lines = f.readlines()

assert len(lines) in (316, 317), f"unexpected line count: {len(lines)}"

# --- L8 ---
L8 = lines[7].rstrip('\n')

assert 'block-legend' not in L8

# Remove the stray double closing brace at the very end
if L8.endswith('}'):
    L8b = L8
else:
    raise SystemExit("L8 must end with }")
L8b = L8[:-1]  # strip one trailing } to remove the stray second brace

# Ensure .p-label rule: replace if found, else insert before final }
p_label_rule = '#period-legend .p-label{width:auto;min-width:14px;padding:1px 6px;font-size:8px}'
p_label_re = re.compile(r'#period-legend\s*\.p-label\s*\{[^}]*\}')
if p_label_re.search(L8b):
    L8b = p_label_re.sub(p_label_rule, L8b, count=1)
else:
    idx = L8b.rfind('}')
    L8b = L8b[:idx] + p_label_rule + L8b[idx:]

# Add block-legend CSS before the final }
idx = L8b.rfind('}')
css = (
    '.block-legend{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:6px 0 8px 0;'
    'padding:8px 12px;background:rgba(15,23,42,.55);border:1px solid #1e293b;'
    'border-radius:8px;max-width:1100px;margin-left:auto;margin-right:auto}'
    '.block-legend__item{display:inline-flex;align-items:center;gap:6px;font-size:11px;'
    'color:#cbd5e1;padding:2px 8px;background:rgba(114,129,152,.1);border-radius:16px}'
    '.block-legend__chip{width:12px;height:12px;border-radius:3px;'
    'border:1px solid #334155}'
    '.block-legend__label{font-weight:600}'
)
L8b = L8b[:idx] + css + L8b[idx + 1:]

# Verify the final L8 ends with single brace
assert L8b[-1] == '}'
assert L8b[-2] != '}'
lines[7] = L8b + '\n'

# --- L15 ---
L15 = (
    '<div class="block-legend">'
    '<div class="block-legend__item">'
    '<span class="block-legend__chip" style="background:rgba(255,112,115,.12)"></span>'
    '<span class="block-legend__label">s \u00b7 Alkali (H + alkali metals)</span>'
    '</div>'
    '<div class="block-legend__item">'
    '<span class="block-legend__chip" style="background:rgba(255,112,77,.12)"></span>'
    '<span class="block-legend__label">p \u00b7 Nonmetals (incl. metalloids, noble gases)</span>'
    '</div>'
    '<div class="block-legend__item">'
    '<span class="block-legend__chip" style="background:rgba(255,142,87,.12)"></span>'
    '<span class="block-legend__label">d \u00b7 Transition metals</span>'
    '</div>'
    '<div class="block-legend__item">'
    '<span class="block-legend__chip" style="background:rgba(255,212,88,.12)"></span>'
    '<span class="block-legend__label">f \u00b7 Lanthanides &amp; actinides</span>'
    '</div>'
    '<div class="block-legend__item">'
    '<span class="block-legend__chip" style="background:rgba(152,195,121,.12)"></span>'
    '<span class="block-legend__label">main \u00b7 Remaining metals</span>'
    '</div>'
    '</div>'
)
lines[14] = L15 + '\n'

# --- L18 ---
L18 = (
    '<p style="text-align:center;color:#8ba; font-size:10px; '
    'margin:2px 0 10px 0; font-family:inherit; letter-spacing:.3px;">'
    'Period 1\u20137: top to bottom \u2014 each row is one principal '
    'electron shell (n = 1 to 7).</p>'
)
lines[17] = L18 + '\n'

with open(p, 'w') as f:
    f.writelines(lines)

print("OK")
print("lines =", len(lines))
print("L8 tail200 =", lines[7].rstrip('\n')[-200:])
print("L15 =", lines[14].rstrip('\n'))
print("L18 =", lines[17].rstrip('\n'))
chip_total = lines[7].count('block-legend__chip') + lines[14].count('block-legend__chip')
print("block-legend__chip count ==", chip_total)
