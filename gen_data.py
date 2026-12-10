#!/usr/bin/env python3
"""Build the element data layer for periodic-table.html.

Sources (fetched once, cached in ./data/):
  - Wikipedia element infoboxes (Template:Infobox <element>)  -> physical, thermal,
    mechanical, electronic and nuclear data
  - Bowserinator Periodic-Table-JSON                          -> ionisation ladder,
    electron affinity, shells, discovery, summary
  - Wikipedia "Abundance of elements in Earth's crust"        -> crust abundance + extraction
  - Wikipedia "Isotopes of X" lead                            -> longest-lived isotope data

Output: elements.js  (ELEMENTS, PROPS, POS) consumed by periodic-table.html
"""

import html
import json
import os
import re
import time
import urllib.request
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "data")
UA = "Mozilla/5.0 (periodic-table-reference/2.0; local reference builder)"


def get(url, fname=None):
    if fname and os.path.exists(fname):
        return open(fname).read()
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            body = urllib.request.urlopen(req, timeout=25).read().decode("utf-8")
            if fname:
                os.makedirs(CACHE, exist_ok=True)
                open(fname, "w").write(body)
            return body
        except Exception as exc:
            print("  fetch retry", url, exc)
            time.sleep(4)
    return ""


# ---------------------------------------------------------------- text helpers
UNIT_CONV = {
    ("dyne/cm2", "gpa"): 1e-10,      # 1 dyne/cm2 = 0.1 Pa = 1e-10 GPa
    ("da/nm3", "g/cm3"): 1.660539e-3,
    ("g/cm3", "g/l"): 1000.0,
    ("g/l", "g/cm3"): 0.001,
    ("pa", "gpa"): 1e-9,
    ("gpa", "pa"): 1e9,
    ("kj/mol", "j/mol"): 1000.0,
    ("j/mol", "kj/mol"): 0.001,
}


def parse_cvt(text):
    """Evaluate {{cvt|<expr>|<from unit>|<to unit>|disp=number}}.

    Neptunium's shear modulus is written as {{cvt|{{#expr:8.28*10^11}}|dyne/cm2|GPa}}.
    Stripping the template leaves "dyne/cm2|GPa", whose stray "2" used to be read as
    the value, so unit templates have to be evaluated rather than thrown away.
    """
    m = re.search(r"\{\{\s*cvt\s*\|([^|]*)\|([^|]*)\|([^|]*)", str(text), re.I)
    if not m:
        return None
    expr = re.sub(r"\{\{#expr:([^}]*)\}\}", r"\1", m.group(1)).strip().lower()
    expr = expr.replace("^", "**")
    if not re.fullmatch(r"[0-9.()+*/\- ]*", expr):
        return None
    try:
        val = eval(expr, {"__builtins__": {}})
    except Exception:
        return None
    factor = UNIT_CONV.get((m.group(2).strip().lower(), m.group(3).strip().lower()))
    return val * factor if factor is not None else None


def cas_number(text):
    """Pull the registry number out of an infobox value.

    Some sources write it as "Cl: 7782-50-5" or wrap it in a template, so only the
    d{2,7}-d{2}-d pattern is kept. The final digit is a checksum, which is verified
    below, so a garbled value never reaches the table silently.
    """
    m = re.search(r"\d{2,7}-\d{2}-\d", str(text or ""))
    return m.group(0) if m else ""


def cas_checksum_ok(cas):
    body = [int(d) for d in cas[:cas.rindex("-")].replace("-", "")]
    return sum((len(body) - i) * d for i, d in enumerate(body)) % 10 == int(cas.rsplit("-", 1)[1])


# Wikipedia leaves the CAS line out of a few element infoboxes; these are the
# registry numbers for the pure elements, taken from IUPAC/PubChem.
CAS_FIX = {6: "7440-44-0", 55: "7440-46-2"}


def clean(text):
    if text is None:
        return ""
    t = re.sub(r"<ref[^>]*>.*?</ref>", "", text, flags=re.S)
    t = re.sub(r"<ref[^/]*/>", "", t)
    t = re.sub(r"\{\{efn.*?\}\}", "", t, flags=re.S)
    # {{nowrap|283 ± 11}} is a formatting wrapper around a real number. The generic
    # template strip below deletes anything inside braces, so unwrapped first,
    # otherwise copernicium's melting point (the only one it has) disappears.
    t = re.sub(r"\{\{nowrap\|([^{}]*)\}\}", r"\1", t)
    t = re.sub(r"\{\{[^{}]*\}\}", "", t)                 # simple templates
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r"\[\[([^\]|]*)\|([^\]]*)\]\]", r"\2", t)   # [[link|text]] -> text
    t = re.sub(r"\[\[([^\]]*)\]\]", r"\1", t)              # [[link]] -> link
    t = t.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">")
    t = t.replace("''", "")                            # wiki italic markers
    # Chemical subscripts are labels, not numbers: "(N<sub>2</sub>) 0.72" must not
    # parse as 2, and "alpha (alpha-S<sub>8</sub>): 388.36" must not parse as 8.
    t = re.sub(r"<sub[^>]*>[^<]*</sub>", "", t)
    t = re.sub(r"<sup>3</sup>", "3", t)
    # Line breaks inside infobox values are separators, not nothing: stripping them
    # raw glues "Michael Sendivogius" to "Carl Wilhelm Scheele" and "colorless"
    # to "liquid".
    t = re.sub(r"<br\s*/?>", ", ", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = re.sub(r"\s*,\s*,\s*", ", ", t)   # collapse doubled separators
    return t.strip()


def nums(text):
    """Return list of floats found in a cleaned string."""
    text = clean(text)
    text = re.sub(r"\{\{val\|([0-9.]+)(\|[^\|}]*)?\}\}", r"\1", text)
    out = []
    for m in re.finditer(r"-?(?:\d+(?:\.\d+)?|\.\d+)", text.replace(",", "")):
        out.append(float(m.group(0)))
    return out


def first(text):
    vals = nums(text)
    return vals[0] if vals else None


# Infoboxes write resistivity either as "47.7" plus a unit prefix (n/µ/m), or with the
# exponent inline: "2.3{{e|3}}", "2&times;10<sup>15</sup>". clean() eats the templates and
# turns <sup> into bare digits, so exponents have to be read before that happens.
RES_EXP = [
    r"([0-9.]+)\s*\{\{e\|(-?\d+)\}",
    r"([0-9.]+)\s*(?:\\times|x|×|&times;)\s*10\s*(?:\^\s*(-?\d+)|<sup>\s*(-?\d+)\s*</sup>|e\s*(-?\d+))",
    r"([0-9.]+)\s*[eE]\s*(-?\d+)",
]


MAG_WORDS = (("antiferro", "antiferromagnetic"), ("ferro", "ferromagnetic"),
             ("para", "paramagnetic"), ("dia", "diamagnetic"),
             ("non-magnetic", "diamagnetic"), ("nonmagnetic", "diamagnetic"),
             ("non", "diamagnetic"))


# Infobox numbers are quoted in whatever unit the editor typed, and a few are simply
# wrong (Wikipedia lists lithium's Brinell hardness as 5 MPa). A value outside the range
# physically possible for any element is dropped instead of presented as a fact.
SANITY = {
    "mohs": (0.1, 10), "vickers": (10, 10000), "brinell": (10, 5000),
    "tensile": (1, 2000), "young": (1, 1200), "shear": (0.5, 500), "bulk": (1, 700),
    "poisson": (0.0, 0.6), "sound": (100, 20000), "lat": (100, 3000),
    "texp": (0.1, 120), "hc": (2, 200), "hf": (0.001, 200),
    # The old ceiling of 600 kJ/mol silently threw away the refractory metals: tungsten
    # 774, tantalum 753, rhenium 704, niobium 690. Those are enthalpies of atomisation at
    # 298 K quoted by the infoboxes, and no element vapourises with more than the
    # strongest of them, so 800 is a physical limit rather than a filter guess.
    "hv": (0.01, 800),
    "crit_k": (1, 10000), "crit_p": (0.01, 1000), "susceptibility": (-2e6, 2e6),
    "bandgap": (0.001, 12), "wf": (1, 8), "cov": (2, 300), "vdw": (70, 400),
    "ar": (20, 350), "i1": (2, 30), "i2": (5, 100), "i3": (10, 200),
    "i4": (20, 400), "ea": (-3, 5), "res": (1e-9, 1e18), "meltfrac": (0, 1),
}


# Curated corrections where the source data is missing or demonstrably wrong.
FIXED = {
    "Ar": {"ar": 71.0},   # infobox quoted helium's 31 pm; Ar's calculated radius is 71 pm
    "Ne": {"ar": 38.0}, "Kr": {"ar": 88.0}, "Xe": {"ar": 108.0}, "Rn": {"ar": 120.0},
    "Cs": {"cs": "body-centered cubic", "pearson": "cI2"},
    "He": {"pearson": "hP2"}, "B": {"pearson": "hR12"},
    "F": {"cs": "orthorhombic", "pearson": "oP8"}, "Po": {"pearson": "cP1"},
}


def sanity(rec):
    for key, (lo, hi) in SANITY.items():
        v = rec.get(key)
        if v is not None and not (lo <= v <= hi):
            rec[key] = None


def norm_mag(text):
    """Reduce an infobox magnetic-ordering string to one ordering word. Infoboxes write
    things like "ferromagnetic-paramagnetic transition at 293.4 K"; the ordering at
    ordinary temperature is what matters, and the raw wording is kept as mag_note."""
    if not text:
        return None
    t = text.lower()
    for needle, canonical in MAG_WORDS:
        if needle in t:
            return canonical
    return None


def parse_resistivity(gv):
    prefix = clean(gv("electrical resistivity unit prefix"))
    mult = {"n": 1e-9, "μ": 1e-6, "µ": 1e-6, "u": 1e-6, "m": 1e-3}.get(prefix, 1.0)
    raw = (gv("electrical resistivity at 20") or gv("electrical resistivity at 0")
           or gv("electrical resistivity"))
    if not raw:
        return None
    raw = re.sub(r"<ref[^>]*>.*?</ref>", "", raw, flags=re.S)
    for pat in RES_EXP:
        m = re.search(pat, raw)
        if m:
            val = float(m.group(1))
            exp = next((g for g in m.groups()[1:] if g), "0")
            return val * (10 ** int(exp)) * mult
    v = first(raw)
    return v * mult if v is not None else None


def parse_val(text):
    """Read a Wikipedia number, including the {{val|-3.98|e=-6}} template that infoboxes
    use for small quantities such as magnetic susceptibility or thermal expansion."""
    if re.search(r"\{\{\s*cvt", str(text), re.I):
        v = parse_cvt(text)
        if v is not None:
            return v
    t = html.unescape(str(text)).replace("\u2212", "-").replace("\u2013", "-")
    t = re.sub(r"<ref[^>]*>.*?</ref>", "", t, flags=re.S)
    m = re.search(r"\{\{val\|\s*([+-]?[0-9][0-9.,]*)(?:\s*\|\s*e=(-?\d+))?", t)
    if m:
        mant = float(m.group(1).replace(",", ""))
        return mant * 10 ** (int(m.group(2)) if m.group(2) else 0)
    # "5[[Gas constant|R]]/2 = 20.786" states the number twice; after a template has
    # failed, the value after the last " = " is the one meant.
    parts = re.split(r"\s=\s", t)
    if len(parts) > 1:
        t = parts[-1].strip() or t
    for pat in RES_EXP:
        m = re.search(pat, t)
        if m:
            exp = next((g for g in m.groups()[1:] if g), "0")
            return float(m.group(1)) * 10 ** int(exp)
    return first(t)


def parse_range(text):
    """Infoboxes tabulate elastic moduli as a spread ("110-128", "0.064-0.28").
    One representative number is wanted, so take the midpoint of the spread."""
    if text is None:
        return None
    t = clean(text)                                   # strips refs and templates
    t = html.unescape(t).replace("\u2013", "-").replace("\u2014", "-")
    m = re.search(r"(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)", t)
    if m:
        a, b = float(m.group(1)), float(m.group(2))
        if b >= a:
            return (a + b) / 2.0
    return parse_val(text)


def sound_speed(*raws):
    """Infoboxes write speed of sound as "(gas, 20 C) 221 m/s (liquid) 1120"; the
    qualifier temperature must not be read as the value itself."""
    for raw in raws:
        if not raw:
            continue
        t = html.unescape(str(raw)).replace("\u2212", "-")
        t = re.sub(r"<ref[^>]*>.*?</ref>", "", t, flags=re.S)
        t = re.sub(r"<sub[^>]*>[^<]*</sub>", "", t)
        t = re.sub(r"<[^>]+>", "", t)
        for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(?:m\s*(?:/\s*s|\u00b7s\u2071|s\u2071)|m/s)", t):
            v = float(m.group(1))
            if 50 <= v <= 25000:
                return v
        vals = [float(v) for v in re.findall(r"\d+(?:\.\d+)?", t.replace(",", ""))]
        vals = [v for v in vals if 50 <= v <= 25000]
        if vals:
            return vals[0]
    return None


def electron_count(config):
    """Count the electrons in a configuration such as [Xe] 4f14 5d3 6s2."""
    noble = {"He": 2, "Ne": 10, "Ar": 18, "Kr": 36, "Xe": 54, "Rn": 86, "Og": 118}
    m = re.search(r"\[([A-Za-z]+)\]", config or "")
    n = noble.get(m.group(1), 0) if m else 0
    for sub in re.findall(r"(\d)([spdf])(\d*)", config or ""):
        n += int(sub[2]) if sub[2] else 0
    return n


def to_shorthand(config):
    """Collapse a full configuration such as 1s2 2s2 2p6 3s2 3p6 4s2 3d6 to [Ar] 3d6 4s2."""
    noble = {2: "He", 10: "Ne", 18: "Ar", 36: "Kr", 54: "Xe", 86: "Rn", 118: "Og"}
    tokens = (config or "").split()
    total, cut = 0, None
    for i, tok in enumerate(tokens):
        m = re.match(r"\d[sdfp](\d+)", tok.replace("<sub>", "").replace("</sub>", ""))
        if not m:
            continue
        total += int(m.group(1))
        if total in noble and i < len(tokens) - 1:
            cut = (i, noble[total])
    if not cut:
        return config
    return "[%s] %s" % (cut[1], " ".join(tokens[cut[0] + 1:]))


def parse_temp(text):
    """A temperature out of an infobox field.

    Unmeasured elements are written as a spread (livermorium "637-780") rather than a
    single number. Taking the low end of a spread states one edge of an uncertainty as
    though it were the value, so the midpoint is used instead. Ranges inside a footnote
    are not a spread: refs are stripped before looking for a dash.
    """
    t = html.unescape(str(text or "")).replace("\u2013", "-").replace("\u2014", "-")
    t = re.sub(r"<ref[^>]*>.*?</ref>", "", t, flags=re.S)
    t = re.sub(r"<ref[^/]*/>", "", t)
    m = re.search(r"(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)", t)
    if m:
        a, b = float(m.group(1)), float(m.group(2))
        if b > a:
            return (a + b) / 2.0
    return parse_val(text)


def apply_thermal(rec, f, seed, z):
    """Melting, boiling and sublimation points for one element.

    Order of trust: the Wikipedia infobox, then SEED_CORRECTIONS, then the old seed
    table. Returns the values that ended up coming from the seed table with nothing
    behind them, plus any seed value that had to be thrown away, which main() prints
    as a provenance warning.
    """
    # field names come out of fields() already lowercased, hence the .lower()
    g = lambda k: f.get(k.lower(), "")
    mp_inf = parse_temp(g("melting point K"))
    bp_inf = parse_temp(g("boiling point K"))
    fix = SEED_CORRECTIONS.get(z, {})
    rec["mp"] = mp_inf if mp_inf is not None else fix.get("mp", seed.get("mp"))
    rec["bp"] = bp_inf if bp_inf is not None else fix.get("bp", seed.get("bp"))
    rec["sub"] = sub_inf = parse_temp(g("sublimation point K"))
    if rec["sub"] is not None and rec["bp"] is not None and rec["sub"] >= rec["bp"]:
        # Two sources describing the same transition. When the boiling point came from the
        # seed table and matches the infobox sublimation temperature, the seed row was the
        # misfiled one (arsenic's "bp" is its 1-atm sublimation point), so drop it rather
        # than print a boiling point that does not exist. Otherwise the sublimation line
        # refers to another allotrope or pressure and is unusable next to the bp.
        if rec["bp"] == seed.get("bp") and abs(rec["bp"] - rec["sub"]) <= 1:
            rec["bp"] = None
        else:
            rec["sub"] = None
    rec["triple_k"] = parse_temp(g("triple point K"))
    rec["triple_p"] = parse_temp(g("triple point kPa"))
    unsourced = []
    # An infobox that lists a sublimation point and no boiling point is saying the
    # element has no liquid phase at 1 atm. A seed-table mp/bp for such an element
    # describes a melt under pressure (carbon's 3823/4098 K) which contradicts the
    # sublimation line sitting next to it, so it is dropped rather than displayed.
    if bp_inf is None and sub_inf is not None:
        if rec["bp"] is not None:
            unsourced.append("%s seed bp %s dropped, infobox gives sublimation %s instead"
                            % (seed.get("s"), rec["bp"], sub_inf))
            rec["bp"] = None
        if mp_inf is None and rec["mp"] is not None:
            unsourced.append("%s seed mp %s dropped, nothing melts at 1 atm below its sublimation %s"
                            % (seed.get("s"), rec["mp"], sub_inf))
            rec["mp"] = None
    # A value pinned in SEED_CORRECTIONS was checked by hand against the infobox that
    # could not be fetched; only numbers inherited from the old seed table are unverified.
    # Those carry an `est` flag so the UI can say "estimate" instead of presenting them
    # as measured data (astatine and francium are the only ones left).
    est = []
    if mp_inf is None and "mp" not in fix and rec["mp"] is not None:
        unsourced.append("%s mp %s" % (seed.get("s"), rec["mp"]))
        est.append("mp")
    if bp_inf is None and "bp" not in fix and rec["bp"] is not None:
        unsourced.append("%s bp %s" % (seed.get("s"), rec["bp"]))
        est.append("bp")
    if est:
        rec["est"] = est
    return unsourced


def fields(wikitext):
    """Parse `|key=value` lines of an infobox into a dict (last value wins per key)."""
    f = {}
    for line in wikitext.split("\n"):
        line = line.strip()
        m = re.match(r"\|\s*([A-Za-z0-9' \-]+?)\s*=\s*(.*)$", line)
        if m:
            key = m.group(1).strip().lower()
            val = m.group(2).strip()
            if key and (key not in f or len(val) > len(f[key])):
                f[key] = val
    return f


# ---------------------------------------------------------------- sources
def load_base():
    # the base table lives in archive/; fall back there when it is not at the root
    path = os.path.join(HERE, "elements.json")
    if not os.path.exists(path):
        path = os.path.join(HERE, "archive", "elements.json")
    data = json.load(open(path))
    return {e["z"]: e for e in data["elems"]}


def load_bowser():
    body = get("https://raw.githubusercontent.com/Bowserinator/Periodic-Table-JSON/master/PeriodicTableJSON.json",
               os.path.join(CACHE, "bowser.json"))
    out = {}
    for e in json.loads(body)["elements"]:
        if e["number"] > 118:
            continue
        out[e["number"]] = e
    return out


def load_infoboxes(names):
    out = {}
    for z, name in names.items():
        path = os.path.join(CACHE, "infobox_%d.json" % z)
        url = ("https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json"
               + "&formatversion=2&redirects=1&page=Template:Infobox%20" + name.lower())
        body = open(path).read() if os.path.exists(path) else ""
        # A cached "#REDIRECT" stub carries no infobox fields at all: without redirects=1
        # the API returns the redirect line as the wikitext, so those elements silently
        # kept whatever the old seed table said (caesium's boiling point stayed 1643 K
        # instead of the infobox's 944 K). Refetch and overwrite the stub, but only when
        # the refetch actually returns content - a failed fetch must not throw away the
        # cache and leave the element with no source at all.
        if "#REDIRECT" in body[:200] or not body:
            fresh = get(url)
            if fresh and "#REDIRECT" not in fresh[:200]:
                open(path, "w").write(fresh)
                body = fresh
            time.sleep(0.35)
        try:
            out[z] = json.loads(body)["parse"]["wikitext"]
        except Exception:
            out[z] = ""
    return out


def parse_oxidation(html):
    """Pull the infobox 'Oxidation states' row: common states first, then rarer ones."""
    i = html.find("Oxidation states")
    if i < 0:
        return [], []
    j = html.find('<td class="infobox-data">', i)
    if j < 0:
        return [], []
    cell = html[j + len('<td class="infobox-data">'):html.find("</td>", j)]
    parts = cell.split("<br")

    def states(chunk):
        chunk = re.sub(r"<sup.*?</sup>", "", chunk, flags=re.S)
        chunk = re.sub(r"<[^>]+>", " ", chunk).replace("&#91;", " ").replace("&#93;", " ")
        out = []
        for m in re.finditer(r"[+\u2212-]?\d+", chunk):
            s = m.group(0).replace("\u2212", "-").replace("+", "")
            if s in ("", "-"):
                continue
            v = int(s)
            if v not in out:
                out.append(v)
        return out

    common = states(parts[0].replace("common:", "")) if parts else []
    rare = states(" ".join(parts[1:])) if len(parts) > 1 else []
    return common, rare


def load_oxidation(names):
    out = {}
    for z, name in names.items():
        path = os.path.join(CACHE, "ox_%d.json" % z)
        body = get("https://en.wikipedia.org/w/api.php?action=parse&prop=text&format=json&formatversion=2&page="
                   + name.replace(" ", "%20"), path)
        try:
            html = json.loads(body)["parse"]["text"]
        except Exception:
            html = ""
        out[z] = parse_oxidation(html)
        time.sleep(0.3)
    return out


SYMSET = set()


def plain(x):
    x = re.sub(r"<[^>]+>", "", x)
    x = html.unescape(x)
    x = x.replace("\u2212", "-").replace("\u2013", "-").replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", x).strip()


SUP = str.maketrans("0123456789+-\u2212", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻")
SUB = str.maketrans("0123456789", "₀₁₂₃₄₅₆₇₈₉")


def chem(x):
    """Like plain(), but keeps sub/superscripts as unicode so half-reactions read with
    real charges and stoichiometry: FeO4- + 8 H+ + 3 e- = Fe3+ + 4 H2O."""
    x = html.unescape(x)
    x = re.sub(r"<sup[^>]*>(.*?)</sup>", lambda m: m.group(1).translate(SUP) if re.fullmatch(r"[0-9+\u2212-]+", m.group(1).strip()) else m.group(1), x)
    x = re.sub(r"<sub[^>]*>(.*?)</sub>", lambda m: m.group(1).translate(SUB), x)
    x = re.sub(r"<sub[^>]*>(.*?)</sub>", lambda m: m.group(1).translate(SUB), x)
    x = plain(x)
    x = re.sub(r"(?<![A-Za-z0-9])e-", "e\u207b", x)          # the electron, always written e-
    return re.sub(r"([αβγδλ])⁻", r"\1-", x)               # wiki writes alpha-PbO2 as α⁻PbO2


def load_redox(symbols):
    """Standard reduction potentials (E vs SHE, aqueous, 25 C) from the Wikipedia data page.
    Returns {symbol: [(equation, E volts, electrons), ...]} sorted by E descending."""
    body = get("https://en.wikipedia.org/w/api.php?action=parse&page=Standard_electrode_potential_(data_page)&prop=text&format=json&formatversion=2",
               os.path.join(CACHE, "wiki_redox_html.json"))
    try:
        t = json.loads(body)["parse"]["text"]
    except Exception:
        return {}
    out = {}
    for row in re.findall(r"<tr>(.*?)</tr>", t, flags=re.S):
        raw = re.findall(r"<t[rd][^>]*>(.*?)</t[rd]>", row, flags=re.S)
        cells = [plain(c) for c in raw]
        if len(cells) < 6:
            continue
        sym = cells[0].strip()
        if sym not in symbols:
            continue
        left, right = chem(raw[1]), chem(raw[3])
        if not left or not right:
            continue                       # rows whose species are drawn as images
        eq = (left + " = " + right).replace(" = = ", " = ").strip()
        if not re.search(r"[A-Za-z]", eq.replace(sym, "")):
            continue                       # degenerate rows like "X + e- = X"
        try:
            e = float(cells[4].replace("+", "").strip())
        except ValueError:
            continue
        if not -4.5 <= e <= 3.5:
            continue
        try:
            n = int(cells[5])
        except ValueError:
            n = 1
        out.setdefault(sym, []).append((eq, e, n))
    for k in out:
        out[k] = sorted(out[k], key=lambda r: -r[1])
    return out


def load_neutron(symbols):
    """Thermal / fast neutron cross sections (barn) from the Wikipedia table.
    Returns {symbol: [isotope, thermal_scat, thermal_capture, thermal_fission,
                      fast_scat, fast_capture, fast_fission, role]}"""
    body = get("https://en.wikipedia.org/w/api.php?action=parse&page=Neutron_cross_section&prop=text&format=json&formatversion=2",
               os.path.join(CACHE, "wiki_neutron_html.json"))
    try:
        t = json.loads(body)["parse"]["text"]
    except Exception:
        return {}
    out = {}
    role = ""
    for row in re.findall(r"<tr>(.*?)</tr>", t, flags=re.S):
        cells = [plain(c) for c in re.findall(r"<t[rd][^>]*>(.*?)</t[rd]>", row, flags=re.S)]
        if len(cells) < 4:
            continue
        if cells[0] in ("Moderator", "Structural", "Absorber", "Fuel") or cells[0].startswith("Structural"):
            role = cells[0].split("<br>")[0].strip()
            cells = cells[1:]
        m = re.match(r"^(\d+)?\s*([A-Z][a-z]?)$", cells[0])
        if not m or m.group(2) not in symbols:
            continue
        nums = []
        for c in cells[1:7]:
            c = c.replace(",", "").strip()
            try:
                nums.append(float(c))
            except ValueError:
                nums.append(None)
        while len(nums) < 6:
            nums.append(None)
        out.setdefault(m.group(2), []).append([int(m.group(1) or 0)] + nums + [role])
    return out


def load_abundance():
    body = get("https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&page=Abundance%20of%20elements%20in%20Earth%27s%20crust",
               os.path.join(CACHE, "abundance.json"))
    try:
        t = json.loads(body)["parse"]["wikitext"]
    except Exception:
        return {}
    table = t[t.find("{| class=\"wikitable sortable"):]
    rows = {}
    for chunk in re.split(r"\n\|-", table):
        m = re.search(r"\n\|\s*(\d+)\.\s*\n\|\s*(\d+)\s*\n", chunk)
        if not m:
            continue
        z = int(m.group(2))
        if not 1 <= z <= 118:
            continue
        ppm = None
        prod = None
        cls = None
        m = re.search(r"data-sort-value=\s*([0-9.,]+)", chunk)
        if m:
            ppm = float(m.group(1).replace(",", ""))
        m = re.search(r"\|\s*([0-9][0-9,.]*)\s*\|\|", chunk)
        if m:
            prod = float(m.group(1).replace(",", ""))
        m = re.search(r"\|\s*(Lithophile|Siderophile|Atmophile|Chalcophile|Organophile|Trace)\s*(?:\n|$)", chunk)
        if m:
            cls = m.group(1)
        rows[z] = {"ppm": ppm, "prod": prod, "gold": cls}
    return rows


import math

HALFLIFE = {
    # z: (isotope, half-life in seconds) - fallback when the isotope article lead
    # does not state it. Values are the longest-lived isotope of the element.
    43: (98, 4.2e6 * 3.156e7),
    61: (145, 17.7 * 3.156e7),
    84: (209, 102 * 3.156e7),
    85: (210, 8.1 * 3600),
    86: (222, 3.823 * 86400),
    87: (223, 22.0 * 60),
    88: (226, 1600 * 3.156e7),
    89: (227, 24.1 * 3.156e7),
    90: (232, 1.405e10 * 3.156e7),
    91: (231, 3.431e4 * 3.156e7),
    92: (238, 4.468e9 * 3.156e7),
    93: (237, 2.15e6 * 3.156e7),
    94: (244, 80.8e6 * 3.156e7),
    95: (243, 7370 * 3.156e7),
    96: (247, 1.56e7 * 3.156e7),
    97: (247, 1380 * 3.156e7),
    98: (251, 898 * 3.156e7),
    99: (252, 1.45 * 3.156e7),
    100: (257, 100.5 * 86400),
    101: (258, 51.5 * 86400),
    102: (259, 58 * 60),
    103: (266, 11 * 3600),
    104: (267, 48 * 60),
    105: (268, 16 * 3600),
    106: (267, 9.8 * 60),
    107: (270, 2.4 * 60),
    108: (269, 13),
    109: (278, 4.5),
    110: (281, 14),
    111: (282, 130),
    112: (285, 30),
    113: (286, 10),
    114: (289, 1),
    115: (288, 0.3),
    116: (293, 0.6),
    117: (294, 40e-3),
    118: (294, 0.7e-3),
}

UNIT_S = {"nanosecond": 1e-9, "microsecond": 1e-6, "millisecond": 1e-3, "second": 1.0,
          "minute": 60.0, "hour": 3600.0, "day": 86400.0, "year": 3.156e7}

# elements whose standard state is a diatomic molecule
DIATOMIC = {"H", "N", "O", "F", "Cl", "Br", "I"}

# Seed-table (archive/elements.json) thermal values that are wrong, with the reason.
# They apply only when the Wikipedia infobox is silent, so a fetched value always wins.
SEED_CORRECTIONS = {
    # Arsenic sublimes at 887 K at 1 atm and has no melting point at ordinary pressure.
    # CRC gives 817 C, which the seed table stored as 817 K - an eight-unit-off kelvin
    # typo that showed up in every As screen. The only melting point arsenic has is at
    # the triple point, 1090 K at 3628 kPa (Gokcen, Bull. Alloy Phase Diagrams 10, 1989),
    # which the infobox supplies directly and the dossier reports separately.
    33: {"mp": None},
    # Caesium: the infobox says 944 K; the seed table's 1643 K is unsupported and 700 K
    # too high. Pinned here so the number is right even when the infobox cache still
    # holds the redirect stub (see load_infoboxes).
    55: {"bp": 944},
}


def load_half_lives(names, symbols):
    """Parse "the most stable known isotope, X-N, has a half-life of ..." out of the
    cached element lead sections. Overrides the curated table above. The span must name
    the element itself, otherwise a mention of a daughter isotope can be misread."""
    out = {}
    for z in range(1, 119):
        fname = os.path.join(CACHE, "lead_%d.json" % z)
        if not os.path.exists(fname):
            continue
        try:
            text = json.loads(open(fname).read())
        except Exception:
            continue
        if isinstance(text, dict):
            text = " ".join(text.get("parse", {}).get("leads", []))
        m = re.search(
            r"(?:most stable|longest-lived)(?: known)? isotope[^.]{0,140}?half-?life of "
            r"(?:about |approximately |roughly |around )?([0-9.]+)\s*"
            r"(thousand|million|billion)?\s*"
            r"(nanosecond|microsecond|millisecond|second|minute|hour|day|year)",
            text, re.I)
        if not m:
            continue
        span = m.group(0)
        sym = symbols.get(z, "")
        if names.get(z, "").lower() not in span.lower() and sym not in span:
            continue
        iso = re.search(r"(\d{2,3})", span)
        mult = {"thousand": 1e3, "million": 1e6, "billion": 1e9}.get((m.group(2) or "").lower(), 1)
        out[z] = (int(iso.group(1)) if iso else z,
                  float(m.group(1)) * mult * UNIT_S[m.group(3).lower()])
    # the lead can mention a shorter-lived isotope; the curated table is the
    # longest-lived one, so never let the parse go below it
    for z, cur in HALFLIFE.items():
        if z in out and out[z][1] < cur[1]:
            out[z] = cur
    return out


def hl_text(z, hl):
    if not hl:
        return None
    iso, secs = hl
    yr = secs / 3.156e7
    if yr >= 1e9:
        txt = "%.3g Gyr" % (yr / 1e9)
    elif yr >= 1e6:
        txt = "%.3g Myr" % (yr / 1e6)
    elif yr >= 1e3:
        txt = "%.3g kyr" % (yr / 1e3)
    elif yr >= 1:
        txt = "%.3g yr" % yr
    elif secs >= 86400:
        txt = "%.3g d" % (secs / 86400)
    elif secs >= 3600:
        txt = "%.3g h" % (secs / 3600)
    elif secs >= 60:
        txt = "%.3g min" % (secs / 60)
    else:
        txt = "%.3g s" % secs
    return "%s: %s" % (iso, txt)


# NMR-active nuclei (spin, natural abundance %) for the elements chemists actually use.
NMR = {
    1: (0.5, 99.98), 2: None, 3: (1.5, 100), 7: (1, 99.63), 9: (0.5, 100),
    11: (3, 100), 13: (3, 100), 14: (0, 99.98), 15: (0.5, 100), 17: (0.5, 99.98),
    19: (3, 93.26), 23: (3.5, 100), 25: (3/2, 100), 27: (3/2, 100), 29: (3/2, 69.15),
    31: (3/2, 100), 33: (3/2, 100), 35: (3/2, 57.3), 37: (3/2, 82.1), 39: (3/2, 100),
    41: (3/2, 100), 45: (3/2, 100), 47: (1/2, 51.8), 51: (5/2, 65.8), 53: (5/2, 100),
    55: (3/2, 100), 57: (1/2, 100), 59: (7/2, 100), 61: (5/2, None), 71: (1/2, 100),
    75: (3/2, None), 79: (3/2, 50.7), 83: (9/2, 100), 89: (3/2, 100), 93: (5/2, None),
}


def load_work_functions():
    """CRC Handbook range table from the Wikipedia 'Work function' article.
    Returns {symbol: (low, high)} in eV; a single value collapses to (v, v)."""
    body = get("https://en.wikipedia.org/w/api.php?action=parse&page=Work_function&prop=wikitext&format=json&formatversion=2",
               os.path.join(CACHE, "wiki_work_function.json"))
    try:
        t = json.loads(body)["parse"]["wikitext"]
    except Exception:
        return {}
    if isinstance(t, dict):
        t = t.get("*", "")
    i = t.find("Work function of elements")
    if i < 0:
        return {}
    table = t[i:i + 8000]
    out = {}
    for m in re.finditer(r"\[\[([^\]\|]+)\|([A-Za-z]+)\]\]\s*\n\|\s*([~0-9.]+)(?:\s*[\u2013-]\s*([0-9.]+))?", table):
        sym = m.group(2)
        if not re.fullmatch(r"[A-Z][a-z]?", sym):
            continue
        lo = float(m.group(3).replace("~", ""))
        hi = float(m.group(4)) if m.group(4) else lo
        if 0.5 <= lo <= 12 and lo <= hi <= 12:
            out[sym] = (lo, hi)
    return out


CURATED = {
    # safety / handling notes for elements that matter in a lab or plant
    "safety": {
        3: "Reacts violently with water; store under oil or argon.",
        4: "Beryllium dust is carcinogenic; berylliosis risk. Avoid inhalation.",
        5: "Boron compounds: moderate toxicity, handle borates with care.",
        6: "Carbon dust (graphite/coal) is a respirable hazard.",
        7: "N2 is asphyxiant; ammonia and NOx are toxic.",
        8: "O2/enriched air: fire hazard with organics.",
        9: "F2 and HF: extremely corrosive; HF causes deep burns, needs calcium gluconate.",
        11: "Alkali metal; violent reaction with water, H2 evolution.",
        12: "Mg powder/turnings are flammable; burns cannot be quenched with water.",
        13: "Aluminium dust explosive; fine powders are pyrophoric.",
        14: "Silicon dust causes silicosis; SiH4 is pyrophoric.",
        15: "White phosphorus is pyrophoric and highly toxic.",
        16: "SO2 and H2S are toxic; sulfur dust is combustible.",
        17: "Cl2 is a toxic, corrosive gas; severe respiratory irritant.",
        19: "Potassium reacts explosively with water; KOH is caustic.",
        20: "Ca metal reacts with water; CaO is caustic.",
        22: "Ti dust is flammable; metal is biocompatible in bulk.",
        24: "Cr(VI) compounds are carcinogenic and oxidising.",
        25: "Mn dust is neurotoxic; permanganate is a strong oxidiser.",
        26: "Iron(III) chloride is corrosive; fine iron dust is flammable.",
        27: "Cobalt dust is toxic; Co-60 is a gamma source.",
        28: "Nickel compounds sensitise skin; dust is carcinogenic.",
        29: "Cu salts toxic to aquatic life; Cu fumes cause metal fume fever.",
        30: "Zn fumes cause metal fume fever.",
        31: "Ga low toxicity; GaAs is hazardous (arsenide).",
        33: "As highly toxic and carcinogenic.",
        34: "Se toxic in excess; selenides hazardous.",
        35: "Br2 corrosive, volatile, severe burns.",
        37: "Rb reacts explosively with water; hyperoxide forms in air.",
        38: "Sr compounds toxic; radioisotope Sr-90 hazardous.",
        43: "Tc-99 is radioactive (beta, 2.1e5 yr); handle as radioactive material.",
        47: "Ag nitrate corrosive; Ag compounds toxic to aquatic life.",
        48: "Cd carcinogenic, bioaccumulative, renal toxin.",
        50: "Sn(IV) low toxicity; organotin compounds highly toxic.",
        51: "Sb toxic; antimony compounds carcinogenic.",
        52: "Te compounds toxic; garlic-like odour.",
        54: "Xe is an asphyxiant and anaesthetic.",
        55: "Cs reacts explosively with water; Cs-137 is a major fission product.",
        56: "Ba compounds toxic; Ba-140 radioactive.",
        60: "Nd low toxicity; dust is a respiratory irritant.", 61: "Pm radioactive; handle as low-level beta source.",
        77: "Ir chemically inert; dust is a respiratory irritant.",
        80: "Hg neurotoxic; vapour hazard, amalgams with other metals.",
        81: "Tl highly toxic (historical poison).",
        82: "Pb neurotoxic, bioaccumulative.",
        83: "Bi comparatively benign; Bi-209 is very weakly radioactive.",
        84: "Po intense alpha emitter; extreme radiotoxicity.",
        85: "At no practical bulk chemistry; radiotoxic.",
        86: "Rn radioactive noble gas, lung cancer risk (indoor accumulation).",
        87: "Fr no practical bulk chemistry; all isotopes radioactive.",
        88: "Ra highly radioactive (Ra-226 alpha/gamma); formerly in luminous paints.",
        89: "Ac radioactive; handle as an alpha source.",
        90: "Th low radiotoxicity when ingested; dust is a hazard.",
        91: "Pa radioactive; alpha emitter.",
        92: "U: chemical toxicity (kidney) plus radiotoxicity; depleted U is a heavy metal.",
        93: "Np radioactive; handled in glove boxes.",
        94: "Pu: highly radiotoxic, fissile; criticality and alpha hazard.",
        95: "Am alpha emitter (smoke detectors, sealed sources).",
        96: "Cm strong alpha source, self-heating.",
        97: "Bk radioactive; special handling.",
        98: "Cf strong neutron source; severe radiation hazard.",
        118: "No bulk samples exist; research only.",
    },
    # industrial process context for engineers
    "processes": {
        1: "Steam methane reforming, chlor-alkali, water electrolysis",
        2: "Cryogenic air/NG separation (He recovered from natural gas)",
        3: "Brine evaporation, electrolysis of LiCl; carbonate process",
        6: "Petroleum refining, gasification, charcoal/SiO2 carbothermic",
        7: "Haber-Bosch NH3 from N2 + H2 (Fe catalyst, 400-500 C, 150-250 bar)",
        8: "Air separation (cryogenic distillation), PSA",
        9: "Fluorine by electrolysis of HF/KHF (Moissan process)",
        10: "Fractional distillation of liquid air",
        11: "Dow process, chlor-alkali, carbonate (Solvay)",
        12: "Pidgeon (silicon reduction of MgO), electrolysis of MgCl2",
        13: "Bayer (Al2O3) then Hall-Heroult electrolysis",
        14: "Carbothermic reduction of SiO2 in arc furnace; Siemens process for high purity",
        15: "Thermal (electric furnace) P4 from phosphate rock; wet-process H3PO4",
        16: "Frasch process, Claus from H2S, Contact process SO2->SO3",
        17: "Chlor-alkali electrolysis, Deacon process",
        18: "Air separation",
        19: "Electrolysis of molten KOH, Davy process",
        20: "Lime kiln (CaCO3 -> CaO), electrolysis of CaCl2",
        22: "Kroll process (Mg reduction of TiCl4), chloride route from ilmenite",
        23: "V2O5 from vanadium titanate magnetite; aluminothermic reduction",
        24: "Chromite ore -> chromic acid -> aluminothermic/electrolytic Cr",
        25: "Sulfide roasting, electrowinning",
        26: "Blast furnace + basic oxygen; direct reduction (H2/CO)",
        27: "Laterite sulfide leaching, electrowinning",
        28: "Matte smelting, Leblang/matte refining",
        29: "Pyrometallurgical smelting, electrowinning (EW)",
        30: "Roast-leach-electrowin, distillation",
        31: "By-product of alumina refining (Gallium in Bayer liquor)",
        32: "Zone refining, reduction of GeO2",
        40: "Kroll process; ZrCl4 from zircon sand",
        41: "Nb2O5 reduction with Fe; ferroniobium from columbite",
        42: "Molybdenite roasting -> MoO3 -> reduction with Zn/Fe",
        44: "By-product of nickel/copper refining",
        46: "By-product of nickel refining; ammoniacal precipitation",
        47: "Cyanide/thiosulfate leaching, precipitation",
        50: "SnO2 reduction; by-product of copper refining",
        52: "By-product of copper refining (anode slimes)",
        37: "By-product of lithium and potassium production",
        55: "Pollucite ore (CsAlSi2O6) digestion; by-product of Li processing",
        57: "By-product of monazite processing",
        64: "Reduction of anhydrous GdCl3 with calcium; monazite by-product",
        72: "Kroll process from ZrCl4; Hf separated by fractional distillation",
        74: "Wolframite/scheelite -> WO3, reduced with H2 or Al",
        78: "By-product of nickel/copper refining",
        79: "Cyanide leaching, Miller process",
        92: "Acid leach of uranium ore -> yellowcake (U3O8) -> UF6",
        94: "Reprocessing of spent fuel; Pu-238 from Am/Np irradiation",
    },
    # superconducting transition temperature of the element itself (K)
    "tc_super": {
        3: 0.0004, 4: 0.0116, 7: 0.0005, 11: 0.0002, 13: 1.18, 20: 0.0001,
        24: 0.0004, 25: 0.011, 26: 0.0011, 27: 0.0036, 28: 0.0002,
        29: 0.0002, 30: 0.018, 31: 0.0093, 36: 0.0011, 39: 0.61, 40: 0.60,
        41: 9.25, 42: 2.25, 44: 0.59, 45: 1.01, 46: 3.23, 47: 0.012,
        48: 0.097, 49: 0.052, 50: 3.75, 57: 1.35, 58: 1.50, 59: 1.62,
        60: 1.20, 61: 1.38, 62: 1.81, 63: 2.39, 64: 0.87, 65: 0.40,
        66: 0.13, 71: 4.15, 72: 0.038, 73: 0.16, 74: 0.02, 75: 1.61,
        76: 0.011, 77: 0.14, 78: 0.0002, 79: 0.13, 80: 4.15, 81: 3.66,
        82: 7.22, 83: 1.44, 84: 3.53, 85: None, 86: None, 87: 0.000023,
        88: 0.00013, 89: 1.09, 90: 1.34, 91: 1.56, 92: 0.92, 93: None,
        94: None, 95: None, 96: None, 98: 4.40, 114: None,
    },
    # oxidation states missing from the base dataset
    "oxidation": {
        1: [1, -1], 2: [0], 5: [3], 6: [4, 2, -4], 7: [5, 4, 3, 2, -3], 8: [-2, -1],
        9: [-1], 10: [0], 14: [4, -4], 15: [5, 3, -3], 18: [0], 36: [2], 54: [2, 4, 6, 8],
        86: [2, 4, 6], 104: [4], 105: [5], 106: [6], 107: [7], 108: [8],
        109: [3, 4], 110: [4, 6], 111: [1, 3], 112: [2], 113: [1, 3], 114: [2, 4],
        115: [1, 3], 116: [2, 4], 117: [-1, 1, 3, 5, 7], 118: [2, 4, 6],
    },
    # Curie / Neel temperatures of the elements themselves (K). Only the
    # well established room-pressure ferromagnets are listed.
    "curie": {26: 1043, 27: 1388, 28: 627, 64: 292},
    "neel": {25: 301, 24: 307},
    # recyclability class (qualitative, for the sustainability column)
    "recycle": {
        6: "n/a", 13: "high", 22: "medium", 23: "medium", 24: "high", 25: "medium",
        26: "high", 27: "medium", 28: "high", 29: "high", 30: "high", 31: "low",
        32: "low", 40: "medium", 41: "medium", 42: "medium", 44: "low", 45: "low",
        46: "medium", 47: "high", 48: "medium", 49: "low", 50: "high", 51: "low",
        53: "medium", 55: "low", 56: "low", 72: "low", 73: "medium", 74: "high",
        75: "medium", 76: "low", 77: "low", 78: "high", 79: "high", 80: "medium",
        81: "low", 82: "high", 83: "low", 92: "low", 94: "low",
    },
    # band gap of the element (eV); 0 = metal
    "bandgap": {
        6: 5.5, 14: 1.12, 32: 0.66, 50: 1.11, 51: 0.83, 52: 0.29, 82: 0.73,
        85: 1.10, 84: 0.94, 33: None, 34: 1.23, 35: None, 53: 1.35,
    },
    # alloy / material families engineers care about
    "material": {
        6: "structural carbon", 13: "light metal", 14: "semiconductor", 22: "refractory, high specific strength",
        23: "high-strength steel additive", 24: "corrosion resistance", 25: "deoxidiser", 26: "structural metal",
        27: "superalloys, magnets", 28: "nickel superalloys", 29: "electrical conductor", 30: "corrosion protection",
        31: "compound semiconductor", 32: "semiconductor", 34: "photoconductor", 40: "corrosion, nuclear",
        41: "high-T superconductivity", 42: "refractory", 44: "hardening", 45: "catalyst", 46: "catalyst, H2 storage",
        47: "electrical conductor", 48: "Ni-Cd batteries", 49: "ITO transparent conductors", 50: "solder",
        53: "halide reagent", 54: "lighting", 56: "glass/ceramics", 57: "NiMH battery alloys, light-alloy additive", 58: "phosphors",
        59: "Nd-Fe-B magnets (Pr improves coercivity)", 62: "SmCo high-temperature permanent magnets", 64: "high-T magnets", 65: "green phosphor",
        66: "magnets", 68: "Er lasers", 72: "semiconductor", 73: "superalloy", 74: "refractory",
        75: "catalyst", 76: "catalyst", 77: "thermocouples, crucibles", 78: "catalyst", 79: "contact, corrosion",
        80: "mercury lamps", 81: "low-melting alloys", 82: "lead-acid, shielding", 84: "alpha sources",
        86: "radiochemistry", 88: "radioisotopes", 92: "nuclear fuel", 94: "nuclear fuel/weapons",
    },
    # common compounds (from the current reference data)
    "compounds": {
        1: "H2O, NH3, CH4, HCl, H2SO4", 2: "-", 3: "LiCoO2, Li2O, LiCl", 4: "BeO, BeF2",
        5: "B2O3, B(OH)3, BF3", 6: "CO2, CO, CH4, CaCO3, graphite, diamond",
        7: "NH3, NO, NO2, N2O, HNO3, NaNO3", 8: "H2O, SiO2, Fe2O3, Al2O3, CO2, SO2",
        9: "HF, CaF2, AlF3", 11: "NaCl, NaOH, Na2CO3, NaHCO3, Na2SO4",
        12: "MgO, MgCl2, MgSO4, Mg(OH)2", 13: "Al2O3, AlCl3, Al(OH)3, cryolite",
        14: "SiO2, SiC, SiCl4, SiH4", 15: "P4O10, PCl3, PCl5, H3PO4, Ca3(PO4)2",
        16: "SO2, SO3, H2SO4, H2S, FeS2, ZnS", 17: "HCl, NaCl, Cl2O7, HClO4, KClO3",
        19: "KCl, KOH, KNO3", 20: "CaCO3, CaO, Ca(OH)2, CaCl2",
        22: "TiO2, TiCl4", 23: "V2O5, VOCl3", 24: "Cr2O3, Na2CrO4, K2Cr2O7",
        25: "MnO2, KMnO4", 26: "Fe2O3, Fe3O4, FeCl2, FeCl3, FeSO4, Fe(CO)5",
        27: "CoO, CoCl2, [Co(NH3)6]3+", 28: "NiO, NiCl2, NiSO4, [Ni(CN)4]2-",
        29: "CuO, Cu2O, CuSO4, CuCl2, CuFeS2", 30: "ZnO, ZnCl2, ZnSO4, ZnS",
        31: "GaAs, GaN, GaCl3", 32: "GeO2, GeCl4", 33: "As2O3, AsCl3, GaAs",
        34: "SeO2, SeCl4", 35: "HBr, NaBr, Br2", 37: "RbCl, RbOH",
        38: "SrCO3, Sr(OH)2, SrTiO3", 39: "Y2O3, YBa2CuO4", 40: "ZrO2, ZrCl4",
        41: "Nb2O5, NbCl5", 42: "MoO3, MoS2", 44: "RuO2, RuCl3", 45: "RhCl3",
        46: "PdCl2, Pd(OAc)2", 47: "AgCl, AgNO3, Ag2O, AgBr", 48: "CdO, CdCl2, CdS",
        49: "In2O3 (ITO), InCl3", 50: "SnO2, SnCl4, SnCl2", 51: "Sb2O3, SbCl3",
        52: "TeO2, Na2TeO4", 53: "I2, KI, AgI, I2O5", 54: "XeF2, XeF4, XeF6",
        55: "CsCl, CsOH", 56: "BaCO3, BaSO4, BaCl2", 57: "La2O3, LaNO3",
        58: "CeO2, CeCl3", 59: "Pr6O11", 60: "Nd2O3, NdFeB", 61: "Pm2O3",
        62: "SmCo5", 63: "Eu2O3", 64: "Gd2O3", 65: "TbO2", 66: "Dy2O3",
        67: "Ho2O3", 68: "Er2O3", 69: "Tm2O3", 70: "Yb2O3", 71: "Lu2O3",
        72: "HfO2, HfCl4", 73: "Ta2O5, TaCl5", 74: "WO3, Na2WO4", 75: "Re2O7",
        76: "OsO4", 77: "IrCl3, IrO2", 78: "PtCl2, PtCl4, PtO2", 79: "AuCl3, HAuCl4, Au(CN)2-",
        80: "HgO, HgCl2, HgS", 81: "Tl2O3, TlCl", 82: "PbO, PbO2, Pb(NO3)2",
        83: "Bi2O3, BiCl3", 84: "PoO2", 85: "AtI (predicted)", 86: "RnF2 (reported)",
        87: "FrCl, FrF (predicted)", 88: "RaCl2, RaBr2, RaCO3", 89: "Ac2O3", 90: "ThO2, ThCl4",
        91: "Pa2O5, PaF5", 92: "UO2, UO3, U3O8, UF6", 93: "NpO2", 94: "PuO2, PuCl3",
        95: "AmO2, AmCl3", 96: "Cm2O3", 97: "BkO2", 98: "Cf2O3",
    },
    # standard reduction half-reactions (aqueous, 25 C)
    "half_rxn": {
        3: "Li+ + e- = Li   E0 = -3.04 V", 4: "Be2+ + 2e- = Be   E0 = -1.85 V",
        5: "B3+ + 3e- = B   E0 = -0.83 V", 6: "CO2 + 4H+ + 4e- = C + 2H2O  E0 = +0.53 V",
        7: "N2 + 6H2O + 6e- = 2NH3 + 6OH- E0 = -0.26 V",
        8: "O2 + 2H2O + 4e- = 4OH-  E0 = +0.40 V", 9: "F2 + 2e- = 2F-  E0 = +2.87 V",
        11: "Na+ + e- = Na   E0 = -2.71 V", 12: "Mg2+ + 2e- = Mg  E0 = -2.37 V",
        13: "Al3+ + 3e- = Al  E0 = -1.66 V", 14: "Si4+ + 4e- = Si  E0 = -0.28 V",
        15: "H3PO4 + 3H+ + 3e- = P + 4H2O  E0 = +0.41 V",
        16: "S + 2H+ + 2e- = H2S  E0 = +0.14 V", 17: "Cl2 + 2e- = 2Cl-  E0 = +1.36 V",
        19: "K+ + e- = K    E0 = -2.93 V", 20: "Ca2+ + 2e- = Ca  E0 = -2.87 V",
        21: "Sc3+ + 3e- = Sc  E0 = -2.03 V", 22: "Ti2+ + 2e- = Ti  E0 = -1.63 V",
        23: "V2+ + 2e- = V   E0 = -1.18 V", 24: "Cr3+ + 3e- = Cr  E0 = -0.74 V",
        25: "Mn2+ + 2e- = Mn  E0 = -1.18 V", 26: "Fe2+ + 2e- = Fe  E0 = -0.44 V",
        27: "Co2+ + 2e- = Co  E0 = -0.28 V", 28: "Ni2+ + 2e- = Ni  E0 = -0.25 V",
        29: "Cu2+ + 2e- = Cu  E0 = +0.34 V", 30: "Zn2+ + 2e- = Zn  E0 = -0.76 V",
        31: "Ga3+ + 3e- = Ga  E0 = -0.56 V", 32: "Ge4+ + 4e- = Ge  E0 = -0.33 V",
        33: "As + 3H+ + 3e- = AsH3 E0 = -0.22 V", 34: "Se + 2H+ + 2e- = SeH2 E0 = -0.10 V",
        35: "Br2 + 2e- = 2Br-  E0 = +1.07 V", 37: "Rb+ + e- = Rb  E0 = -2.93 V",
        38: "Sr2+ + 2e- = Sr  E0 = -2.89 V", 39: "Y3+ + 3e- = Y  E0 = -2.37 V",
        40: "Zr4+ + 4e- = Zr  E0 = -1.53 V", 41: "Nb5+ + 5e- = Nb  E0 = -0.43 V",
        42: "MoO4^2- + 4H2O + 6e- = Mo + 8OH- E0 = -0.34 V",
        43: "TcO4- + 8H+ + 7e- = Tc + 4H2O  E0 = +0.45 V",
        44: "RuO4 + 4H2O + 8e- = Ru + 8OH-  E0 = +0.40 V",
        45: "Rh3+ + 3e- = Rh   E0 = +0.61 V", 46: "Pd2+ + 2e- = Pd  E0 = +0.95 V",
        47: "Ag+ + e- = Ag    E0 = +0.80 V", 48: "Cd2+ + 2e- = Cd  E0 = -0.40 V",
        49: "In3+ + 3e- = In  E0 = -0.34 V", 50: "Sn2+ + 2e- = Sn  E0 = -0.14 V",
        51: "Sb + 3H+ + 3e- = SbH3 E0 = -0.24 V", 52: "TeO3^2- + 3H2O + 4e- = Te + 6OH- E0 = +0.38 V",
        53: "I2 + 2e- = 2I-   E0 = +0.54 V", 55: "Cs+ + e- = Cs   E0 = -3.03 V",
        56: "Ba2+ + 2e- = Ba  E0 = -2.91 V", 57: "La3+ + 3e- = La  E0 = -2.38 V",
        72: "Hf4+ + 4e- = Hf  E0 = -0.64 V", 73: "Ta5+ + 5e- = Ta  E0 = -0.25 V",
        74: "WO4^2- + 4H2O + 6e- = W + 8OH- E0 = -0.15 V",
        75: "ReO4- + 4H2O + 6e- = Re + 8OH- E0 = +0.26 V", 77: "Ir3+ + 3e- = Ir  E0 = +1.06 V",
        78: "Pt2+ + 2e- = Pt  E0 = +1.18 V", 79: "Au3+ + 3e- = Au  E0 = +1.50 V",
        80: "Hg2+ + 2e- = Hg  E0 = +0.85 V", 81: "Tl3+ + 3e- = Tl  E0 = +0.72 V",
        82: "Pb2+ + 2e- = Pb  E0 = -0.13 V", 83: "Bi3+ + 3e- = Bi  E0 = +0.94 V",
        88: "Ra2+ + 2e- = Ra  E0 = -2.83 V", 91: "Pa4+ + 4e- = Pa  E0 = -0.82 V",
        92: "UO2^2+ + 4H+ + 2e- = U4+ + 2H2O  E0 = +0.33 V",
        94: "Pu4+ + 4e- = Pu  E0 = +0.98 V",
    },
    # reactivity / handling summary for the "chemistry" tab
    "reactivity": {
        3: "Fastest of the alkali metals in air; stored under oil.",
        4: "Forms protective oxide; toxic dust.",
        5: "Inert metal; B2O3 glass former.",
        6: "Inert at ambient; oxidises at high T.",
        7: "N2 very inert (triple bond 945 kJ/mol).",
        8: "Strong oxidiser.",
        9: "Most reactive element.",
        11: "Violent with water.",
        12: "Burns in air, hard to extinguish.",
        13: "Passivating oxide film.",
        14: "Inert; attacked by HF/alkali.",
        16: "Burns to SO2.",
        17: "Strong oxidiser, toxic gas.",
        22: "Corrosion resistant due to TiO2 film.",
        24: "Passivates; Cr(VI) is oxidising.",
        26: "Rusts in moist air.",
        29: "Tarnishes; dissolves in oxidising acids.",
        46: "Absorbs H2 up to 900x its volume.",
        50: "Soft, non-toxic; tarnishes slowly.",
        77: "Most corrosion-resistant metal.",
        79: "Noble; dissolves only in aqua regia/cyanide.",
        82: "Soft, corrodes slowly.",
    },
}

# ---------------------------------------------------------------- property registry
# Every numeric property the UI can colour, chart, compare or sort by.
PROPS = [
    # key, label, unit, group, decimals
    ("en", "Electronegativity", "Pauling", "electronic", 2),
    ("ea", "Electron affinity", "eV", "electronic", 2),
    ("i1", "1st ionisation", "eV", "electronic", 2),
    ("i2", "2nd ionisation", "eV", "electronic", 2),
    ("i3", "3rd ionisation", "eV", "electronic", 2),
    ("i4", "4th ionisation", "eV", "electronic", 2),
    ("bandgap", "Band gap", "eV", "electronic", 2),
    ("wf", "Work function", "eV", "electronic", 2),
    ("m", "Atomic mass", "u", "atomic", 3),
    ("ar", "Atomic radius", "pm", "atomic", 0),
    ("cov", "Covalent radius", "pm", "atomic", 0),
    ("vdw", "van der Waals radius", "pm", "atomic", 0),
    ("mp", "Melting point", "K", "thermal", 0),
    ("bp", "Boiling point", "K", "thermal", 0),
    ("sub", "Sublimation point", "K", "thermal", 0),
    ("hf", "Enthalpy of fusion", "kJ/mol", "thermal", 2),
    ("hv", "Enthalpy of vapourisation", "kJ/mol", "thermal", 1),
    ("hc", "Molar heat capacity", "J/mol K", "thermal", 1),
    ("tc", "Thermal conductivity", "W/m K", "thermal", 1),
    ("texp", "Thermal expansion", "1e-6/K", "thermal", 1),
    ("triple_k", "Triple point", "K", "thermal", 1),
    ("crit_k", "Critical temperature", "K", "thermal", 0),
    ("crit_p", "Critical pressure", "MPa", "thermal", 2),
    ("rho", "Density", "g/cm3", "physical", 3),
    ("res", "Resistivity", "ohm m", "electrical", 8),
    ("sound", "Speed of sound", "m/s", "mechanical", 0),
    ("young", "Young modulus", "GPa", "mechanical", 0),
    ("shear", "Shear modulus", "GPa", "mechanical", 0),
    ("bulk", "Bulk modulus", "GPa", "mechanical", 0),
    ("mohs", "Mohs hardness", "", "mechanical", 1),
    ("brinell", "Brinell hardness", "MPa", "mechanical", 0),
    ("poisson", "Poisson ratio", "", "mechanical", 3),
    ("vickers", "Vickers hardness", "MPa", "mechanical", 0),
    ("tensile", "Tensile strength", "MPa", "mechanical", 0),
    ("curie", "Curie temperature", "K", "magnetic", 0),
    ("susceptibility", "Molar susceptibility", "1e-6 cm3/mol", "magnetic", 1),
    ("superconducting", "Superconducting Tc", "K", "magnetic", 4),
    ("lat", "Lattice constant", "pm", "structural", 0),
    ("ppm", "Crust abundance", "ppm", "resource", 1),
    ("prod", "Annual production", "t/yr", "resource", 0),
    ("half_y", "Longest half-life", "yr", "nuclear", 3),
]


def prop_stats(elements, key):
    vals = [e[key] for e in elements if isinstance(e.get(key), (int, float))]
    if not vals:
        return None, None
    return min(vals), max(vals)


# ---------------------------------------------------------------- build
def vapour_pressure_25C(vp, bp):
    """Clausius-Clapeyron extrapolation of the infobox vapour-pressure table to 25 C."""
    pts = sorted((p, t) for p, t in vp)
    if len(pts) < 2:
        return None

    def fit(p1, p2):
        # ln P = A - B/T  (Clausius-Clapeyron, B = dHvap/R > 0 for P rising with T)
        (P1, T1), (P2, T2) = p1, p2
        if T1 == T2 or T1 < 1 or T2 < 1 or P1 <= 0 or P2 <= 0:
            return None
        B = math.log(P2 / P1) / (1 / T1 - 1 / T2)
        if B <= 0:                      # not a real vapour-pressure curve
            return None
        A = math.log(P1) + B / T1
        return math.exp(A - B / 298.15)

    below = [p for p in pts if p[1] <= 298.15]
    above = [p for p in pts if p[1] > 298.15]
    if below and above:
        val = fit(below[-1], above[0])
    else:
        val = fit(pts[0], pts[1])
    if val is None or val <= 0:
        return None
    return float(f"{val:.3g}")


def main():
    base = load_base()
    bow = load_bowser()
    names = {z: base[z]["n"] for z in base}
    box = load_infoboxes(names)
    abund = load_abundance()
    oxstates = load_oxidation(names)
    WF = load_work_functions()
    HL = load_half_lives(names, {z: base[z]["s"] for z in base})
    REDOX = load_redox({b["s"] for b in base.values()})
    NXS = load_neutron({b["s"] for b in base.values()})

    out = []
    seed_only = []   # thermal numbers with no live source, reported at the end
    for z in range(1, 119):
        b = base[z]
        w = fields(box[z])
        bw = bow.get(z, {})

        def gv(key):
            return w.get(key.lower(), "")

        rec = {
            "z": z,
            "s": b["s"],
            "n": b["n"],
            "m": bw.get("atomic_mass", b["m"]),
            "cat": b["cat"],
            "blk": b["blk"],
            "grp": bw.get("group") or None,
            "per": bw.get("period") or None,
            "natural": b.get("natural", True),
            "stable": b.get("stable", True),
            "ec": b["ec"],
            "shells": bw.get("shells") or [],
            "en": bw.get("electronegativity_pauling", b.get("en")),
            "ea": bw.get("electron_affinity"),
            "ov": oxstates.get(z, (None, None))[0] or b.get("ov") or CURATED["oxidation"].get(z, []),
            "ov_rare": oxstates.get(z, (None, None))[1] or [],
            "epot": b.get("epot"),
            "uses": b.get("uses", ""),
            "app": clean(gv("appearance")) or bw.get("appearance", ""),
        }

        # elements.json has a typo for tantalum ([Xe] 4f14 5d1 6s2 = 71 e-). Trust the
        # configuration that actually accounts for Z electrons.
        if electron_count(rec["ec"]) != z and electron_count(bw.get("electron_configuration", "")) == z:
            rec["ec"] = to_shorthand(bw["electron_configuration"])

        # ionisation ladder in eV
        ies = bw.get("ionization_energies") or []
        if not ies and gv("ionization energy 1"):
            ies = [first(gv("ionization energy %d" % i)) for i in range(1, int(w.get("number of ionization energies", 1)) + 1)]
        ies = [v for v in ies if v is not None]
        rec["i1"] = round(ies[0] / 96.485, 2) if ies else (round(b["ion1"] / 96.485, 2) if b.get("ion1") else None)
        rec["i2"] = round(ies[1] / 96.485, 2) if len(ies) > 1 else None
        rec["i3"] = round(ies[2] / 96.485, 2) if len(ies) > 2 else None
        rec["i4"] = round(ies[3] / 96.485, 2) if len(ies) > 3 else None
        rec["ies"] = [round(v / 96.485, 2) for v in ies[:12]]   # full ladder for the dossier chart
        rec["ie_tot"] = round(sum(ies[:min(len(ies), 5)]), 0) if ies else None

        if rec["ea"] is not None:
            rec["ea"] = round(rec["ea"] / 96.485, 3)

        # thermal. parse_val() rather than first() so that "9.43x10^-3" and
        # "(N2) 0.72" do not read as 9.43 and 2.
        seed_only += apply_thermal(rec, w, b, z)
        rec["crit_k"] = parse_val(gv("critical point K"))
        rec["crit_p"] = parse_val(gv("critical point MPa"))
        rec["hf"] = parse_val(gv("heat fusion"))
        rec["hv"] = parse_val(gv("heat vaporization"))
        # Infoboxes carry two heat capacities for some elements: the plain one for the
        # standard state and "heat capacity 2" for a second allotrope or molecule. For
        # the diatomic elements the second is the molecule (H2, N2, ...), which is what
        # handbooks quote and what matches the heat of fusion/vapourisation. For carbon
        # the second is diamond, so it must not be picked.
        hc2 = parse_val(gv("heat capacity 2"))
        rec["hc"] = (hc2 if b["s"] in DIATOMIC and hc2 is not None else parse_val(gv("heat capacity"))) or bw.get("molar_heat")
        # infoboxes sometimes write isotope-by-isotope densities, e.g. "alpha-145Pm: 7.149 g/cm3"
        # or "98Tc: 11.359 g/cm3<br />99Tc: 11.475 g/cm3"; drop the isotope labels so the
        # bulk density is the number we pick up, not the mass number of the isotope.
        # Density: the plain |density= field, then |density gpcm3nrt= (the room
        # temperature value the infoboxes actually carry), then Bowserinator.
        dens = clean(gv("density") or gv("density gpcm3nrt"))
        dens = re.sub(r"\d+\s*[A-Za-z\u03b1-\u03c9]{1,2}\s*:", "", dens)
        dens = re.sub(r"[A-Za-z\u03b1-\u03c9]+\s*-?\s*\d*\s*[A-Za-z]*\s*:", "", dens)
        rec["rho"] = None
        if dens:
            if "g/L" in dens or "g/l" in dens:
                rec["rho_gas"] = parse_val(dens)
            else:
                rec["rho"] = parse_val(dens)
        if rec["rho"] is None:
            rec["rho"] = bw.get("density") if isinstance(bw.get("density"), float) else None
        gl = gv("density gplstp")
        if gl:
            low = gl.lower()
            if "cvt" in low and "g/cm3" in low:
                rec["rho_gas"] = (first(gl) or 0) * 1000
            elif "g/l" in low:
                rec["rho_gas"] = first(gl)
        rec["phase"] = clean(gv("phase")).lower() or (bw.get("phase", "").lower() or b.get("ph"))
        # gas densities from infoboxes are g/L; normalise rho to g/cm3 for every element so
        # one column is directly comparable, and keep the gas value in rho_gas
        if rec["rho"] is not None and rec["phase"] == "gas" and rec["rho"] > 0.02:
            rec["rho_gas"] = rec.get("rho_gas") or rec["rho"]
            rec["rho"] = round(rec["rho"] / 1000.0, 6)
        rec["texp"] = parse_val(gv("thermal expansion comment")) or parse_val(gv("thermal expansion at 25")) or first(gv("thermal expansion"))
        if rec["texp"] is not None:
            # infoboxes write either 12.07e-6 /K or a bare 12.07 in 1e-6 /K; normalise to 1e-6 /K
            rec["texp"] = round(rec["texp"] * 1e6, 2) if rec["texp"] < 1e-3 else round(rec["texp"], 2)
            if not 0.1 <= rec["texp"] <= 200:
                rec["texp"] = None

        # vapour pressure table (K at given pressure) - very useful for engineers
        vp = []
        for key, pa in (("vapor pressure 1", 1), ("vapor pressure 10", 10), ("vapor pressure 100", 100),
                       ("vapor pressure 1 k", 1000), ("vapor pressure 10 k", 10000), ("vapor pressure 100 k", 100000)):
            v = parse_val(gv(key))
            if v:
                vp.append([pa, v])
        rec["vp"] = vp
        rec["vp25"] = vapour_pressure_25C(vp, rec["bp"])
        if rec["phase"] == "gas":       # supercritical at 25 C: no vapour pressure to report
            rec["vp25"] = None

        # electronic / structural
        rec["tc"] = parse_val(gv("thermal conductivity"))
        rec["res"] = parse_resistivity(gv)
        rec["mag_note"] = None
        mag_raw = clean(gv("magnetic ordering")).lower()
        rec["mag"] = norm_mag(mag_raw)
        if rec["mag"] and mag_raw != rec["mag"]:
            rec["mag_note"] = mag_raw          # e.g. "ferromagnetic-paramagnetic transition at 293.4 K"
        rec["curie"] = parse_val(gv("curie point K")) or CURATED["curie"].get(z)
        rec["neel"] = parse_val(gv("neel point K")) or CURATED["neel"].get(z)
        # molar susceptibility is written as {{val|-3.98|e=-6}} (cm3/mol); keep it in 1e-6 cm3/mol
        sus = parse_val(gv("magnetic susceptibility"))
        rec["susceptibility"] = round(sus * 1e6, 2) if sus is not None else None
        rec["cs"] = clean(gv("crystal structure")) or None
        rec["pearson"] = clean(gv("crystal structure Pearson symbol")) or None
        lat_raw = clean(gv("lattice constants")) or clean(gv("lattice constant"))
        lat = nums(lat_raw)
        if lat:
            v = lat[0]
            low = lat_raw.lower()
            if "nm" in low:
                v *= 1000
            elif ("\u00c5" in lat_raw or " ang" in low) and v < 20:
                v *= 10
            rec["lat"] = v if v > 2 else None
        else:
            rec["lat"] = None
        rec["cs2"] = clean(gv("crystal structure 2")) or None
        rec["ar"] = parse_val(gv("atomic radius")) or b.get("ar")
        rec["cov"] = parse_val(gv("covalent radius")) or b.get("cov")
        # No infobox value means no van der Waals radius. The old fallback used the
        # legacy "rw" field (an empirical/calculated radius), which produced vdW radii
        # smaller than the covalent radius for every transition metal and lanthanide.
        rec["vdw"] = parse_val(gv("Van der Waals radius"))
        rec["superconducting"] = CURATED["tc_super"].get(z)
        rec["bandgap"] = CURATED["bandgap"].get(z)

        # mechanical (infoboxes often quote a range; the midpoint is the single value)
        rec["young"] = parse_range(gv("Young's modulus"))
        rec["shear"] = parse_range(gv("Shear modulus"))
        rec["bulk"] = parse_range(gv("Bulk modulus"))
        rec["poisson"] = parse_range(gv("Poisson ratio"))
        # Hardness depends strongly on temper and work hardening; the infobox's leading
        # figure is the quoted "typical" value, so keep it rather than averaging a range.
        rec["mohs"] = parse_val(gv("Mohs hardness"))
        rec["vickers"] = parse_val(gv("Vickers hardness"))
        rec["brinell"] = parse_val(gv("Brinell hardness"))
        rec["tensile"] = parse_range(gv("tensile strength"))
        rec["sound"] = sound_speed(gv("speed of sound rod at r.t."), gv("speed of sound rod at 20"),
                                   gv("speed of sound"))
        sanity(rec)

        # discovery & occurrence
        rec["disc"] = clean(gv("discovery date")).replace("before ", "c. ") or bw.get("discovered_by", "")
        rec["disc_by"] = clean(gv("discovered by")) or clean(gv("discovery and first isolation by"))
        rec["cas"] = CAS_FIX.get(z) or cas_number(gv("CAS number"))
        rec["ppm"] = abund.get(z, {}).get("ppm")
        rec["prod"] = abund.get(z, {}).get("prod")
        rec["gold"] = abund.get(z, {}).get("gold")

        # nuclear
        hl = HL.get(z) or HALFLIFE.get(z)
        if rec["stable"]:
            # Rhodium's only natural isotope is stable; the infobox isotope table still
            # lists a long-lived radioisotope (Rh-101, 3.3 yr), which is not the element's
            # half-life and must not be reported as one.
            hl = None
        rec["half"] = hl_text(z, hl)
        rec["half_y"] = float("%.4g" % (hl[1] / 3.156e7)) if hl else None
        rec["spin"] = None
        if NMR.get(z):
            spin, ab = NMR[z]
            rec["spin"] = spin
            rec["iso_abundance"] = ab

        rec["safety"] = CURATED["safety"].get(z, "Handle with standard lab precautions.")
        ppm = rec["ppm"]
        if not rec["natural"]:
            rec["supply"] = "synthetic"
        elif ppm is None:
            rec["supply"] = "unknown"
        elif ppm >= 1000:
            rec["supply"] = "abundant"
        elif ppm >= 5:
            rec["supply"] = "moderate"
        else:
            rec["supply"] = "scarce"
        rec["recycle"] = CURATED["recycle"].get(z, "")
        lo, hi = WF.get(b["s"], (None, None))
        if lo is not None:
            rec["wf"] = (lo + hi) / 2.0
            rec["wf_lo"] = lo
            rec["wf_hi"] = hi
        rec["redox"] = REDOX.get(b["s"], [])
        rec["xs"] = NXS.get(b["s"], [])
        rec["processes"] = CURATED["processes"].get(z, "")
        rec["compounds"] = CURATED["compounds"].get(z, "")
        rec["half_rxn"] = CURATED["half_rxn"].get(z, "")
        rec["material"] = CURATED["material"].get(z, "")
        rec["reactivity"] = CURATED["reactivity"].get(z, "")
        rec["summary"] = clean(bw.get("summary", ""))
        for k, v in FIXED.get(b["s"], {}).items():
            rec[k] = v

        out.append(rec)

    # sanity report
    def cov(key):
        return sum(1 for e in out if e.get(key) is not None)

    print("coverage:")
    for k in ["mp", "bp", "rho", "hf", "hv", "hc", "tc", "res", "cs", "lat", "mag", "curie",
              "young", "bulk", "mohs", "sound", "i1", "i2", "i3", "ea", "ppm", "prod", "cas", "vp"]:
        print("  ", k, cov(k))

    bad = []
    for e in out:
        if e.get("cas") and not cas_checksum_ok(e["cas"]):
            print("  invalid CAS number:", e["s"], e["cas"])
        for k in ("mp", "bp", "rho", "rho_gas", "hf", "hv", "hc", "tc", "res", "young", "shear",
                  "bulk", "mohs", "vickers", "brinell", "tensile", "sound", "ppm", "prod", "vp25",
                  "half_y", "ar", "cov", "vdw", "lat"):
            v = e.get(k)
            if isinstance(v, (int, float)) and v < 0:
                bad.append((e["s"], k, v))
        if e.get("vp25") is not None and e["vp25"] > 1e6:
            bad.append((e["s"], "vp25", e["vp25"]))
    if bad:
        print("data anomalies:")
        for b in bad:
            print("  ", b)

    # ---- POS grid (element -> [row, col] in the 18-column table) ----
    # Built from period/group so it never depends on a previous elements.js file.
    pos = {}
    for e in out:
        g, p = e.get("grp"), e.get("per")
        if not g or not p:
            continue
        row = 9 if 57 <= e["z"] <= 71 else 10 if 89 <= e["z"] <= 103 else p
        col = 3 + (e["z"] - 57) if 57 <= e["z"] <= 71 else 3 + (e["z"] - 89) if 89 <= e["z"] <= 103 else g
        pos[e["z"]] = [row, col]
    if len(pos) < 118:
        src = open(os.path.join(HERE, "elements.js.bak")).read() if os.path.exists(os.path.join(HERE, "elements.js.bak")) else open(os.path.join(HERE, "elements.js")).read()
        m = re.search(r"const POS = \{(.*?)\};", src, flags=re.S)
        if m:
            for k, r, c in re.findall(r'"?(\d+)"?:\[(\d+),(\d+)\]', m.group(1)):
                pos.setdefault(int(k), [int(r), int(c)])

    stats = {}
    for key, label, unit, group, dec in PROPS:
        lo, hi = prop_stats(out, key)
        stats[key] = {"min": lo, "max": hi, "label": label, "unit": unit, "group": group, "dec": dec}

    def js(v):
        if v is None:
            return "null"
        if isinstance(v, bool):
            return "true" if v else "false"
        if isinstance(v, float):
            return json.dumps(float(f"{v:.6g}"))
        if isinstance(v, list):
            return "[" + ",".join(js(x) for x in v) + "]"
        if isinstance(v, int):
            return str(v)
        return json.dumps(v)

    lines = ["// Generated by gen_data.py - do not edit by hand.",
             "// Sources: Wikipedia element infoboxes, Bowserinator periodic-table JSON,",
             "// Wikipedia crust-abundance table, plus curated engineering notes.",
             "const ELEMENTS = ["]
    for e in out:
        parts = []
        for k, v in e.items():
            parts.append("%s:%s" % (k, js(v)))
        lines.append("{" + ",".join(parts) + "},")
    lines.append("];")
    lines.append("const PROPS = " + json.dumps(stats) + ";")
    lines.append("const POS = " + json.dumps(pos, separators=(",", ":")) + ";")
    text = "\n".join(lines)
    if seed_only:
        # A thermal number with no live source is a legacy seed-table value, and those
        # are the ones nobody checks. Surface them in the build log instead of letting
        # them survive quietly into elements.js.
        print("thermal values needing attention (%d): %s" % (len(seed_only), ", ".join(seed_only)))

    dest = os.path.join(HERE, "elements.js")
    open(dest, "w").write(text)
    json.dump(out, open(os.path.join(CACHE, "elements_full.json"), "w"), indent=1)
    print("wrote", dest, len(text) // 1024, "KB", len(out), "elements")


if __name__ == "__main__":
    main()
    print("done")
