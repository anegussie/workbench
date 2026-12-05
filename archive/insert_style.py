src = open('/Users/mymac/tt/periodic-table.html').read()
lines = src.split('\n')
script_end = -1
for i, l in enumerate(lines):
    if l.strip() == '</script>':
        script_end = i
render = "\n<style>\nbody { font-family: Arial, sans-serif; background: #1a1a2e; color: #fff; padding: 20px; }\n#pt { position: relative; margin: 20px auto; }\n.cell { width: 52px; height: 52px; border: 1px solid #444; border-radius: 4px; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 11px; margin: 1px; background: #16213e; position: relative; transition: all .15s; }\n.cell:hover { background: #0f3460; transform: scale(1.08); z-index: 10; }\n.cell .num { font-size: 8px; color: #888; position: absolute; top: 2px; left: 3px; }\n.cell .sym { font-size: 16px; font-weight: bold; }\n.cell .name { font-size: 6px; color: #aaa; }\n.tooltip { position: absolute; background: #111; border: 1px solid #555; padding: 8px 12px; border-radius: 4px; pointer-events: none; white-space: nowrap; z-index: 200; font-size: 12px; display: none; }\n</style>\n"
if script_end >= 0:
    lines.insert(script_end + 1, render)
result = '\n'.join(lines)
open('/Users/mymac/tt/periodic-table.html','w').write(result)
print("style inserted")
