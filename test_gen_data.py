#!/usr/bin/env python3
"""Tests for the parts of gen_data.py that silently corrupt data.

Run: python3 test_gen_data.py
No network is used - get() is replaced with a stub.
"""
import json
import os
import sys
import tempfile

import gen_data

FAILS = []
PASSES = 0


def check(name, cond, detail=""):
    global PASSES
    if cond:
        PASSES += 1
        print("  ok   " + name)
    else:
        FAILS.append(name)
        print("  FAIL " + name + (" -- " + str(detail) if detail else ""))


def temp_cache():
    return tempfile.mkdtemp(prefix="infobox-test-")


STUB = json.dumps({"parse": {"wikitext": "#REDIRECT [[Caesium]]"}})
REAL = json.dumps({"parse": {"wikitext": "{{infobox element\n|name=caesium\n"
                                "|boiling point K = 944\n|melting point K = 303\n}}"}})


def test_stub_is_refetched():
    cache = temp_cache()
    gen_data.CACHE = cache
    path = os.path.join(cache, "infobox_55.json")
    open(path, "w").write(STUB)
    calls = []

    def fake_get(url):
        calls.append(url)
        return REAL

    original, gen_data.get = gen_data.get, fake_get
    try:
        box = gen_data.load_infoboxes({55: "caesium"})
    finally:
        gen_data.get = original
    check("a cached redirect stub triggers a refetch", len(calls) == 1, calls)
    check("the refetch url follows redirects", "redirects=1" in (calls[0] if calls else ""), calls)
    check("the stub file is overwritten with the real infobox",
          json.loads(open(path).read())["parse"]["wikitext"].startswith("{{infobox"))
    check("the refetched boiling point reaches the parse step",
          gen_data.fields(box[55]).get("boiling point k") == "944", box[55])


def test_failed_fetch_keeps_the_cache():
    cache = temp_cache()
    gen_data.CACHE = cache
    path = os.path.join(cache, "infobox_33.json")
    open(path, "w").write(STUB)
    original, gen_data.get = gen_data.get, lambda url: ""
    try:
        box = gen_data.load_infoboxes({33: "arsenic"})
    finally:
        gen_data.get = original
    check("a failed refetch does not wipe the cached entry",
          box[33] == json.loads(STUB)["parse"]["wikitext"], box[33])
    check("a failed refetch leaves the cache file intact", open(path).read() == STUB)


def test_thermal_rules():
    rec = {}
    # Arsenic: the infobox gives no melting or boiling point at 1 atm, only a
    # sublimation temperature; the seed table's 817/887 pair is the misfiled one.
    seed = {"s": "As", "mp": 817, "bp": 887}
    warn = gen_data.apply_thermal(rec, {"sublimation point k": "887",
                                        "triple point k": "1090",
                                        "triple point kpa": "3628"}, seed, 33)
    check("arsenic melting point cleared", rec["mp"] is None, rec["mp"])
    check("arsenic boiling point cleared", rec["bp"] is None, rec["bp"])
    check("arsenic sublimation kept", rec["sub"] == 887.0, rec["sub"])
    check("arsenic triple point kept", rec["triple_k"] == 1090.0 and rec["triple_p"] == 3628.0, rec)
    check("nothing unverified is reported for arsenic", not warn, warn)

    # Phosphorus: an infobox boiling point wins, and the higher sublimation line
    # (another allotrope or pressure) is dropped rather than shown beside it.
    rec = {}
    gen_data.apply_thermal(rec, {"melting point k": "317.3", "boiling point k": "553.7",
                                 "sublimation point k": "689.2"}, {"s": "P", "mp": 317, "bp": 553}, 14)
    check("phosphorus keeps its boiling point", rec["bp"] == 553.7, rec["bp"])
    check("the conflicting sublimation line is dropped", rec["sub"] is None, rec["sub"])

    # Caesium: no live infobox, so the pinned correction beats the seed value.
    rec = {}
    warn = gen_data.apply_thermal(rec, {}, {"s": "Cs", "mp": 303, "bp": 1643}, 55)
    check("caesium boiling point comes from the correction, not the seed", rec["bp"] == 944, rec["bp"])
    check("a pinned boiling-point correction is not flagged as unverified",
          not any(w.endswith("bp 944") for w in warn), warn)
    check("the unpinned seed melting point is still flagged", "Cs mp 303" in warn, warn)

    # Carbon: the infobox has no melting or boiling point at all, only a sublimation
    # point. The seed table's 3823/4098 K describe a melt under pressure, so they must
    # not sit next to "sublimes at 3915 K" in a table that claims to be at 1 atm.
    rec = {}
    warn = gen_data.apply_thermal(rec, {"sublimation point k": "3915", "triple point k": "4600",
                                        "triple point kpa": "10,800"},
                                  {"s": "C", "mp": 3823, "bp": 4098}, 6)
    check("carbon keeps its sublimation point", rec["sub"] == 3915.0, rec["sub"])
    check("carbon has no 1-atm boiling point", rec["bp"] is None, rec["bp"])
    check("the seed melting point contradicts sublimation and is dropped", rec["mp"] is None, rec["mp"])
    check("both drops are reported in the build log", len(warn) == 2, warn)
    check("carbon triple point survives", (rec["triple_k"], rec["triple_p"]) == (4600.0, 10800.0), rec)

    # A normal element keeps whatever the infobox says.
    rec = {}
    gen_data.apply_thermal(rec, {"melting point k": "1811", "boiling point k": "3134"},
                          {"s": "Fe", "mp": 1811, "bp": 3134}, 26)
    check("iron is untouched", (rec["mp"], rec["bp"], rec["sub"]) == (1811.0, 3134.0, None), rec)

    # Seed-only values are still reported, so the provenance warning stays honest.
    rec = {}
    warn = gen_data.apply_thermal(rec, {}, {"s": "Li", "mp": 454, "bp": 1615}, 3)
    check("seed-only thermal values are warned about", warn == ["Li mp 454", "Li bp 1615"], warn)
    check("seed-only values carry an estimate flag for the UI", rec.get("est") == ["mp", "bp"], rec)

    # Astatine and francium have no melting or boiling line in their infoboxes at all.
    # The seed numbers stay (better an estimate than a blank), but they must be flagged
    # so the UI can say "estimate" rather than print them like measured data.
    rec = {}
    gen_data.apply_thermal(rec, {}, {"s": "At", "mp": 577, "bp": 610}, 85)
    check("astatine keeps its estimated melting and boiling points",
          (rec["mp"], rec["bp"]) == (577, 610) and rec.get("est") == ["mp", "bp"], rec)
    rec = {}
    gen_data.apply_thermal(rec, {}, {"s": "Cs", "mp": 303, "bp": 1643}, 55)
    check("a hand-pinned correction is not flagged as an estimate",
          rec.get("est") == ["mp"] and rec["bp"] == 944, rec)
    rec = {}
    gen_data.apply_thermal(rec, {"melting point k": "1811", "boiling point k": "3134"}, {"s": "Fe", "mp": 1811, "bp": 3134}, 26)
    check("an infobox-sourced value carries no estimate flag", "est" not in rec, rec)


def test_temperature_parsing():
    # Copernicium's infobox wraps the only melting-point number it has in {{nowrap}},
    # and the generic template strip used to delete the whole field with it.
    check("{{nowrap|283 ± 11}} parses to 283", gen_data.parse_temp("{{nowrap|283 ± 11}}") == 283.0,
          gen_data.parse_temp("{{nowrap|283 ± 11}}"))
    # Livermorium is extrapolated and written as a spread; the low edge is not the value.
    check("a spread gives its midpoint, not its low end",
          gen_data.parse_temp("637\u2013780") == 708.5, gen_data.parse_temp("637\u2013780"))
    check("an uncertainty keeps the central number", gen_data.parse_temp("912±3") == 912.0,
          gen_data.parse_temp("912±3"))
    # A dash inside a footnote is not a spread.
    check("numbers inside a reference are ignored",
          gen_data.parse_temp("1040<ref>see 500-900 K discussion</ref>") == 1040.0,
          gen_data.parse_temp("1040<ref>see 500-900 K discussion</ref>"))
    # Sulfur labels its standard phase: "alpha (α-S8): 388.36".
    check("an allotrope label does not swallow the number",
          gen_data.parse_temp("alpha (&alpha;-S<sub>8</sub>): 388.36") == 388.36,
          gen_data.parse_temp("alpha (&alpha;-S<sub>8</sub>): 388.36"))


def test_sanity_bounds():
    # The heat-of-vapourisation ceiling used to be 600 kJ/mol, which threw away the
    # refractory metals' infobox values (tungsten 774, tantalum 753, rhenium 704) and
    # left the heat calculator with no transition energy for them.
    rec = {"hv": 774.0}
    gen_data.sanity(rec)
    check("tungsten's 774 kJ/mol vapourisation enthalpy survives the sanity filter",
          rec["hv"] == 774.0, rec["hv"])
    rec = {"hv": 9000.0}
    gen_data.sanity(rec)
    check("an impossible vapourisation enthalpy is still dropped", rec["hv"] is None, rec["hv"])
    rec = {"young": 1200.0}
    gen_data.sanity(rec)
    check("diamond-level Young's modulus stays inside the range", rec["young"] == 1200.0, rec["young"])


if __name__ == "__main__":
    print("gen_data tests")
    test_stub_is_refetched()
    test_failed_fetch_keeps_the_cache()
    test_thermal_rules()
    test_temperature_parsing()
    test_sanity_bounds()
    print("-" * 60)
    print("%d passed, %d failed" % (PASSES, len(FAILS)))
    if FAILS:
        print("failures: " + ", ".join(FAILS))
        sys.exit(1)
    print("all green")
