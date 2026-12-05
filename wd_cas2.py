import json, urllib.request, urllib.parse, time

els = ["Hydrogen","Helium","Lithium","Beryllium","Boron","Carbon","Nitrogen","Oxygen","Fluorine","Neon",
"Sodium","Magnesium","Aluminium","Silicon","Phosphorus","Sulfur","Chlorine","Argon","Potassium","Calcium",
"Scandium","Titanium","Vanadium","Chromium","Manganese","Iron","Cobalt","Nickel","Copper","Zinc",
"Gallium","Germanium","Arsenic","Selenium","Bromine","Krypton","Rubidium","Strontium","Yttrium","Zirconium",
"Niobium","Molybdenum","Technetium","Ruthenium","Rhodium","Palladium","Silver","Cadmium","Indium","Tin",
"Antimony","Tellurium","Iodine","Xenon","Caesium","Barium","Lanthanum","Cerium","Praseodymium","Neodymium",
"Promethium","Samarium","Europium","Gadolinium","Terbium","Dysprosium","Holmium","Erbium","Thulium","Ytterbium",
"Lutetium","Hafnium","Tantalum","Tungsten","Rhenium","Osmium","Iridium","Platinum","Gold","Mercury",
"Thallium","Lead","Bismuth","Polonium","Astatine","Radon","Francium","Radium","Actinium","Thorium",
"Protactinium","Uranium","Neptunium","Plutonium","Americium","Curium","Berkelium","Californium","Einsteinium",
"Fermium","Mendelevium","Nobelium","Lawrencium","Rutherfordium","Dubnium","Seaborgium","Bohrium","Hassium",
"Meitnerium","Darmstadtium","Roentgenium","Copernicium","Nihonium","Flerovium","Moscovium","Livermorium",
"Tennessine","Oganesson"]

def api(params):
    url = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "data-audit/1.0"})
    return json.load(urllib.request.urlopen(req, timeout=40))

qids = {}
for i in range(0, len(els), 50):
    batch = els[i:i+50]
    d = api({"action":"query","prop":"pageprops","ppprop":"wikibaseqid","format":"json","titles":"|".join(batch)})
    for pg in d["query"]["pages"].values():
        qid = pg.get("pageprops", {}).get("wikibaseqid")
        if qid: qids[pg["title"]] = qid
    print("qids:", len(qids))
    time.sleep(1)

out = {}
qlist = list(qids.items())
for i in range(0, len(qlist), 50):
    batch = [q for _, q in qlist[i:i+50]]
    d = api({"action":"wbgetclaims","property":"P231","entity":"|".join(batch),"format":"json"})
    for qid, ent in d.get("entities", {}).items():
        claims = ent.get("claims", {}).get("P231", [])
        cas = claims[0]["mainsnak"]["datavalue"]["value"] if claims else None
        title = next((t for t, q in qlist if q == qid), qid)
        out[title] = cas
    print("cas rows:", len(out))
    time.sleep(1)

json.dump(out, open("wd_cas.json", "w"), indent=1)
print("\n--- comparison with elements.js ---")
src = open("elements.js").read()
import re
local = {}
for m in re.finditer(r'"s"\s*:\s*"([A-Za-z]+)"[^{}]*', src):
    pass
# simpler: evaluate the JS array in node instead
print("run node diff script for exact comparison")
missing = [t for t, c in out.items() if c is None]
print("elements with no CAS on Wikidata:", missing)
