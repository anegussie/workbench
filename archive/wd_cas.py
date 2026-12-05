import json, urllib.request, urllib.parse

q = """SELECT ?el ?elLabel ?cas WHERE { ?el wdt:P31 wd:Q134434 . OPTIONAL { ?el wdt:P231 ?cas } } ORDER BY ?el LIMIT 300"""
url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)
req = urllib.request.Request(url, headers={"User-Agent": "periodic-table-data-audit/1.0"})
try:
    data = json.load(urllib.request.urlopen(req, timeout=40))
    rows = data["results"]["bindings"]
    out = {}
    for r in rows:
        label = r["elLabel"]["value"]
        cas = r.get("cas", {}).get("value")
        if cas:
            out[label.lower()] = cas
    print(f"fetched {len(rows)} element rows, {len(out)} with CAS")
    json.dump(out, open("wd_cas.json", "w"), indent=1)
    for k in ["hydrogen", "nitrogen", "chlorine", "carbon", "caesium", "cesium", "tellurium", "radon"]:
        print(k, "->", out.get(k))
except Exception as e:
    print("failed:", e)
