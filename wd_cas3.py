import json, urllib.request, urllib.parse

q = "SELECT ?el ?elLabel ?cas WHERE { ?el wdt:P31 wd:Q11344 . OPTIONAL { ?el wdt:P231 ?cas } } ORDER BY ?el LIMIT 400"
url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)
req = urllib.request.Request(url, headers={"User-Agent": "periodic-table-audit/1.0 (local data check)"})
data = json.load(urllib.request.urlopen(req, timeout=60))
rows = data["results"]["bindings"]
out = {}
for r in rows:
    lbl = r["elLabel"]["value"].lower()
    cas = r.get("cas", {}).get("value")
    if cas: out[lbl] = cas
print("rows:", len(rows), "with CAS:", len(out))
json.dump(out, open("wd_cas.json", "w"), indent=1)
for k in ["hydrogen", "nitrogen", "chlorine", "carbon", "caesium", "tellurium", "radon", "gold", "iron"]:
    print(k, "->", out.get(k))
