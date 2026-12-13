# Recommendations - periodic-table.html

Assessment of the next highest-value improvements, grounded in the state of the
project as of commit `85e7ba4` (180 tests passing, ~79/83 calculator outputs
value-asserted). Ordered by the risk each addresses.

Context: the project is in strong shape. These are incremental hardening steps,
not fixes for anything currently broken. They focus on the two bug classes we
just hit - a `dL*1000` unit error and two calculators left empty on load because
they were never wired into the tools init render.

**Status after the follow-up pass (413 tests passing).** Items 1, 2, 3 (partly)
and 4 (partly) are done as noted below. A whole new bug class surfaced while
auditing the element data itself; see "What the data audit found".

---

## Priority 0 - Make the tool useful inside a design workflow - MOSTLY DONE

The calculators answered "what is the number", not "is this part acceptable".
An engineer still had to compare the number against a limit, redo the algebra
backwards, and retype the inputs for whoever reviews the work.

**Action taken - sizing verdicts.** `beamReport`, `buckReport`, `pvReport` and
`wireReport` now print a PASS / marginal / FAIL badge with the reason attached:
- beam: deflection ratio against span/360 (brittle ceilings) and span/250
  (general), and stress against the usual SF 1.5 target;
- buckling: whether elastic Euler applies, plus KL/r when the column is so slender
  that Euler is optimistic;
- vessel wall: whether the ASME thin-cylinder rule is even valid (r/t > 10) and what
  pressure the rounded-up wall actually carries;
- wire: ampacity margin against the 125% continuous-load bar.

**Action taken - reverse sizing.** Each panel now runs the algebra backwards from
the same terms it already computed: required section modulus `S = M/sigma_allow`,
minimum depth or diameter (stating which limit governs), maximum span before
span/250 bites, maximum load at the current section with the stress and
deflection caps separately, the length before yielding rather than buckling
governs, and the AWG gauge and cross section a given current actually needs.

**Action taken - design sheet.** A persisted log in `localStorage` (key
`ptDesignSheet`, alongside the saved filters) holds title, timestamp, verdict,
inputs and the sizing reasoning, with capture / export CSV / clear / per-row
remove. Captures are explicit rather than automatic so typing in a field does not
pile up rows, and an identical re-capture is skipped.

**Action taken - guard units.** `pipeReport` divided the flow into m3/s and then
checked it against a limit written in L/min, so a legal 200 L/min was refused by
a message claiming the ceiling was 120 L/min. The message now matches the field.

**Action taken - electrical verdicts.** The verdict layer now covers twenty panels,
not four. `fsReport`, `pcbReport`, `shuntReport`, `mfReport` and `tfReport` each grade
their number against a limit and reverse-size where the algebra allows it, and
design sheet capture was extended to the same five. The fuse check needed real
reference data, so the melting I²t is derived from the adiabatic integral for a copper
element at 600 A/mm² (`K = 8960*(385*1065 + 205000)/1.72e-8 = 3.204e17`) rather than
invented, and the panel says so: it is order-of-magnitude and the manufacturer curve
governs. Repetitive pulses must stay inside 25% of it, single surges under it, and the
panel reports the minimum rating that keeps the pulse inside the rule.

Tests: `sizing verdicts and the design sheet` pins every mechanical sizing number
against a hand calculation (1744 mm3 required modulus, 18.7 mm minimum depth, 393 mm
maximum span, 154 N deflection-capped load, 10.0 MPa carried at r/t = 13.5, AWG 16.0
for 10 A), plus a negative-safety-factor refusal, CSV shape, reload persistence and
clear. `electrical sizing verdicts` does the same for the five new panels (6.8 A
required fuse rating at 1.39x margin, 32.0 A²s against a 150.2 A²s melting estimate,
30.8 mil required trace width, 0.500 W against a 1 W shunt, 1.51 W against the 1.5 W
TO-220 limit, 1.50 T and 101 minimum turns). `AWG ampacity is anchored` then pins the
ampacity fit itself: AWG 12 copper at exactly 20.0 A, AWG 8/10/12/14 within 6% of the
tabulated figures (mean absolute error 2.9%, against 11.5% for the old rule), the
d^1.5 ratio of 1.42x rather than the 1.59x area ratio, and sqrt-of-rise insulation and
ambient derating. 413 checks pass.

**Action taken - persistence and chaining.** Calculator inputs now persist under
`ptTools` and restore after a reload with the same validation the fields use: a
non-numeric, non-finite, over-long or non-option value is refused and the default
stands. Panels chain by dispatching the target field's own event, so a chained value is
validated exactly like a typed one, and the gauge chain is rounded to 0.1 AWG so the
ampacity panel is not fed raw float noise.

That restore path had a defect worth naming, because it was invisible until a select panel was
added. Every calculator handler binds `input`, but restore and chaining dispatched `change` for
`<select>` elements, and a synthetic `change` event does not reach an `input` listener. A real
select interaction fires both events, which is why picking by hand worked and reloading did not:
the box showed the restored element while `tools.*` and the panel output kept the previous one.
Restoring copper into the galvanic couple left the box reading Cu while the panel still computed
aluminium against iron at 1.22 V instead of 0.78 V. Both paths now go through one `fireField`
helper that fires `input` and, for selects, `change`, matching what a genuine interaction does.
The regression test picks copper by hand, reloads, and asserts the recomputed 0.78 V rather than
the stale 1.22 V, so the failure cannot come back through a future refactor of the restore path.

Done since: the bolt preload verdict grades the preload against the proof load, with the
75% figure named as a convention and the ±30% torque scatter as the reason the band
stops at 90%. Cable short-circuit withstand, earthing loop verification and earth electrode
resistance have since shipped, and the withstand constant `k` is derived from the element
heat capacity and resistivity rather than quoted from a table. Bearing life, fillet weld
shear and shaft key stresses have since been added too: bearing life grades against the
service life entered and reverse-sizes the capacity that would meet it, the weld grades
utilisation against 0.3 x electrode tensile and reverse-sizes the leg, and the key takes
the governing ratio of its two allowables and reverse-sizes the length. Still open on this
priority: the verdict layer covers twenty panels rather than all 87 report functions.

---

## Priority 1 - Guard the exact bug classes we just fixed (cheap, high value)

### 1. Add a "no empty calculator output on load" test - DONE
The `renderTools` bug left `tsOut`/`trOut` empty until the user first touched an
input. The existing `no NaN / Infinity in rendered text` suite only scans for
those tokens - an *empty* output passes it silently.

**Action taken:** `suite('no calculator renders empty on load')` walks every tab
and every `[id$="Out"]` panel and fails if any is blank apart from a plot. All 89
rendered panels have content the moment their tab opens.

### 2. Add a structural wiring check - DONE (static half)
New calculators added without being wired into the tools init render are the
silent-failure mode we just hit.

**Action taken:** the same suite parses the source and fails if a function named
`...Report(` is defined but never called anywhere. A dangling `*Out` div with no
matching report function is still not detected.

### 3. Guard the "pre-filled input" class - DONE (found two live instances)
The empty-output test passed on six panels that were never actually working: they had
content, but it was the guard message, because their `tools` defaults had never been
written and the inputs rendered the literal string `undefined`. LC resonance, buck
converter, power factor correction, current sense shunt, ADC resolution and DC cable
voltage drop each opened on a refusal such as "Inductance must be positive and at most
1 kH." with no value to refuse. This bug predates the verdict work; it was present at
`HEAD` and was only visible once a probe dumped each panel's text rather than checking
it was non-empty.

**Action taken:** defaults added for the 19 numeric fields and their 4 unit selectors,
each chosen to sit inside the panel's own guard range and commented so the bug class is
explained for future readers. The suite now requires every `input[type="number"]` in
every tab to arrive pre-filled, exempting the `sel*` filters where blank legitimately
means "no limit". A panel with a guard message is not a pass.

### 4. `isFinite` is not an input guard - DONE
`isFinite(null)` is `true` because `Number(null)` is `0`, so `engFmt` accepted a cleared
field and then threw on `v.toFixed` downstream. Any helper that formats user input must
use `isNum` (`typeof v === 'number' && isFinite(v)`); `isFinite` alone lets cleared
fields, `undefined` and numeric strings straight through.

---

## Priority 2 - Deepen correctness assurance (the `dL*1000` bug exposes a limit)

### 5. Cross-check high-stakes calculators against independent references - PARTLY DONE
Expected values are currently hand-derived, which can encode the *same*
misconception as the code. For the safety-critical calculators (pressure vessel,
bolt torque, rebar, beam/buckling), verify against a textbook / NIST known-answer
rather than re-deriving from the same formula.

**Action taken:** `mechanical calculators against textbook answers` pins beam
stress and deflection (187.5 MPa and 7.81 mm for a 1 m simply supported 20 x 20 mm
steel bar under 1 kN), Euler buckling (pi^2 EI/L^2 = 26.3 kN), ASME UG-27 wall
thickness (0.286 mm), the M10 tensile stress area (57.98 mm2) and AWG 12 copper
resistance (50.7 milliohm per 10 m). `thermal and flow calculators against hand
calculations` does the same for insulation R-values, counter-flow LMTD, battery
pack energy and orifice flow. Still untested against an outside reference: rebar,
weld sizing, vessel heads, psychrometrics beyond the Magnus equation.

### 6. Add property / dimensional tests, not only point values - PARTLY DONE
- Monotonicity: "more load -> more deflection".
- Limit behavior: "L -> 0 => stress -> ...".
- Dimensional sanity: stress in MPa, length in mm, energy in J.

These catch unit bugs like `dL*1000` without needing exact reference numbers.

**Action taken:** the mechanical suite sweeps scaling laws instead of single
points: doubling the load doubles stress and deflection, doubling the span doubles
stress but multiplies deflection by eight (L cubed), doubling the section depth
quarters the stress (S goes as h squared), doubling column length quarters the
Euler load, doubling vessel diameter doubles the required wall, and AWG 10 has
lower resistance than AWG 12. Scaling checks catch exponent and unit errors that a
single point value cannot.

### 7. Dedicated unit / temperature audit
`dL*1000` was a unit bug. Temperature handling (C/K/F/R offsets in
`convertUnit`, `periodic-table.html:3023`) and mm-vs-m are classic trap doors.
A focused test per unit path is worth it.

**Done since writing this.** The prefix dropdowns are now cross-checked against each
other and against numbers worked by hand, in the suite "unit prefixes and temperature
spellings agree": pF/nF/uF in the RC filter and the LC tank, mW/W/kW in the battery
time, Hz/kHz/MHz in skin depth, K/C/F and Pa/kPa/atm in the gas law, C/K/F including the
reference point in the RTD panel, metres versus feet in cable drop, litres versus
millilitres in solution prep, and kW versus hp in the motor torque.
Three genuine problems came out of it: the cable-drop hint printed copper resistivity as
1.724e-6 where the code uses 1.724e-8 ohm m; the RTD panel rejected a kelvin reference of
0 with a message that did not explain that the unit applies to both temperatures; and
several panels had no imperial alternative at all. Bending, buckling and torsion stress
now print psi next to MPa and the Euler load prints lbf in US mode, the insulation panel
shows the US R-value (ft2 deg F h/Btu) and Btu/h, and the gas calculator quotes ft3 as
well as m3 and litres.
A fuzz pass feeds every numeric input 0, -5, 1e12, 1e-12, junk text and an empty string
and asserts no panel answers with NaN, Infinity or undefined; nothing leaked.
Still open: imperial queries in free-text search ("0.5 inch", "3/4 in") are not parsed.

---

## What the data audit found (new bug class, Priority 0)

Auditing the element data against the Wikipedia infoboxes turned up problems no UI
test could see, because they are conflicts between two sources inside one record:

1. **Stale infobox caches from redirects.** `load_infoboxes` fetched page text
   without `&redirects=1`, so for Z = 55 and 105-111 the cache held a redirect stub
   and the parser silently fell back to the legacy seed table. Caesium carried a
   boiling point of 1643 K instead of the infobox value. Stubs are now detected,
   deleted and refetched, and a cache file is overwritten only when the fetch
   returned real content (`gen_data.py`).
2. **Seed values that are physically wrong.** Arsenic's "melting point 817" came
   from a seed table that mixed Celsius into a kelvin column; arsenic has no 1 atm
   melting point at all, it sublimes at 887 K. Carbon's seed melt and boil are
   high-pressure numbers incompatible with 1 atm. Both are handled by explicit
   `SEED_CORRECTIONS` plus rules in `apply_thermal` that drop a boiling point when
   the infobox only reports sublimation at that same temperature.
3. **Temperature spreads read as single numbers.** An infobox range such as
   `637-780` is treated as an uncertainty band around its midpoint rather than a
   hard boundary, so single-value calculators stay coherent.
4. **Provenance is visible.** Values surviving only from the seed table (astatine,
   francium) carry an `est` flag and the dossier says "estimate".
5. **Vapour-pressure fits contradict the tabulated transition temperatures.** The
   Clausius-Clapeyron line through the CRC-style points reaches 1 atm near 948 K for
   francium while the infobox boiling point is 1437 K; ten elements differ by more
   than a factor of two at their stated boiling point. Before this fix the phase
   panel printed "liquid" and then "so at this pressure the element is gas" in one
   sentence. The transition temperatures now decide the phase, and the panel names
   the disagreement and how far the fit is extrapolated.

Follow-ups worth doing:
- Re-run `gen_data.py` with live network access to clear the remaining redirect
  stubs (Z = 105-111) and confirm the corrections against freshly parsed infoboxes.
- Decide whether phosphorus should keep its boiling point given the allotrope
  ambiguity, rather than relying on the current suppression rule.
- Emit a generator warning whenever the vapour-pressure table implies a 1 atm
  crossing more than 2x away from the stated boiling point, so bad pairs surface at
  build time rather than in the UI.

---

## Priority 3 - Robustness

### 8. Fuzz edge inputs, not just happy paths - DONE
The value-accuracy suite uses nominal inputs. Run each calculator through
0 / negative / extreme / empty values and assert the `BAD`
(`NaN|Infinity|undefined`) regex still holds. Edge checks are currently partial
and live in a separate `calculator edge values` suite.

**Action taken:** `suite('every calculator prints a number, never NaN')` calls every
report function with its default inputs and scans all output boxes, and
`suite('pathological inputs never print a bare number')` sets every numeric field to
0, -5, 1e12, 1e-12, `"abc"` and the empty string, re-runs all reports and asserts no
panel answers with NaN, Infinity or undefined. Nothing leaked. The sweep is coarse -
all fields move together rather than one at a time - so it proves no answer goes
numeric-on-garbage; per-panel messages for each rejected input are still worth writing.

---

## Priority 4 - Maintainability (within the single-file constraint)

### 9. Section-banner the 6329-line file
Group the 77 report functions by domain (chem / mech / elec / thermal) with
clear comment banners so the file is navigable.

### 10. Extract shared report boilerplate
The report functions repeat read-validate-format logic. A shared helper shrinks
the surface area for the next `dL*1000`.

---

## Priority 5 - Polish

### 11. Accessibility depth
Add `aria-live` on calculator output regions so screen readers announce results,
plus keyboard-operability tests. The a11y suite currently checks accessible
names, not announcement of dynamic updates.

### 12. Measure initial-render cost
~70 report functions fire on load. Measure it; if it janks on low-end devices,
lazy-render off-screen calculators.

---

## Suggested order of attack

For the next round of work on making the app useful *inside* a design workflow, see
`ENGINEER_PLAN.md`, which supersedes the engineer-usability part of this document.
For the electrical half specifically, see `ELECTRICAL_PLAN.md`, which covers the 36
electrical panels: verdicts, the ampacity scaling fix, and the missing protection,
insulation, earthing, signal-integrity and drive categories. The verdicts, the ampacity fix, persistence and panel chaining are now done; see
the DONE markers in that document. For what makes the tool uniquely useful to an electrical
engineer rather than a general calculator site, see `ELECTRICAL_MATERIAL.md`: deriving the fuse
melting I²t from element data instead of hardcoding it, closing the fuse-against-cable loop,
a conductor material trade study, and one data trap (`ea` is atomic, not solid-state) that rules
out a semiconductor contact panel. The first three are shipped; the fourth stands as a standing
prohibition rather than a panel.

For the electronics audience specifically (components and semiconductors rather than
installations), see `ELECTRONICS.md`: the Lorenz number is now derived from `KB` and `QE` rather
than hardcoded, the Wiedemann-Franz cross-check predicts thermal conductivity from resistivity and
is scored against the file's own `tc` (12% median, 1% best case), and the classes where that law
breaks are named in the panel itself rather than left to the reader.

For the analog audience specifically (noise floors, drift and signal integrity rather than
components), see `ANALOG.md`. It is the cheapest of the three documents to act on, because the
file already tells the reader to keep resistors in the 1k-100k range "because higher values add
Johnson noise" without ever computing it, and Johnson noise needs only `KB`, which is already a
constant in the file. The same constant gives thermal voltage, the 59.2 mV/decade subthreshold
slope and the 86.17 uV/K drift coefficient, the last of which cross-checks against the
Boltzmann row already printed in the constants table. It also warns that `tc` is thermal
conductivity rather than temperature coefficient, which is a plausible-looking wrong answer for
exactly this audience, and lists what cannot be sourced: TCR, flicker noise, op-amp offset and
drift, jitter, distortion and compound-semiconductor bandgaps.

Items 1 and 2 of that document are now shipped. The "Johnson noise floor" panel derives
`sqrt(4 kB T R)` from `KB` and prints the 4.00 nV/sqrt(Hz) anchor at 1 k and 290 K itself, so the
op-amp panel's unquantified advice now has a number behind it. The "Thermal voltage and
transconductance" panel derives `VT = kB T / QE` and reports `gm`, the subthreshold slope and the
86.17 uV/K drift coefficient. Two suites cover both.

Shot noise and kTC noise are shipped as a panel: `i_n = sqrt(2 q I B)` and `v_n = sqrt(kB T / C)`,
plus the crossover where the two floors are equal, `I = 2 kB T / (q R)` - 51.39 uA at 1k, 5.14 uA
at 10k, 0.51 uA at 100k at 298.15 K over 1 MHz. That crossover is the useful output, since it says
which floor to attack. It reads the Johnson panel's resistance, so editing that panel refreshes
this one.

The ADC panel's own warning that real converters fall short of the ideal is now backed by a number:
the Johnson floor against a full-scale sine gives SNR and ENOB, labelled as the thermal floor only
with jitter still named as ignored. 1 V / 16-bit / 10k / 1 MHz gives 14.46 ENOB, a cost of 1.54
bits. Where ENOB exceeds the nominal bit count the panel says quantization is the limit rather
than reporting a negative cost.

`tc` is thermal conductivity, and the data set carries no temperature coefficient of resistance,
so the dossier row now says so explicitly. Copper's `tc` of 401 read as a tempco would be wrong by
orders of magnitude while looking plausible. The caveat is on the dossier row only, not yet on the
comparison tables or summary block.

1. DONE. Calculator inputs persist under `ptTools` and panels chain, so a reload no
   longer resets the defaults. Mechanical chaining (torque into shaft, key and
   bearing) is the remaining half of that item.
2. Extend the verdict layer beyond the twenty panels that have one to the remaining
   mechanical panels: gear tooth bending, compression spring, hydraulic cylinder and the
   pump affinity laws.
3. **#5/#6** finish the independent-reference and scaling coverage for rebar, welds,
   vessel heads and psychrometrics. 704 checks run in about 80 seconds through one
   shared Chromium instance.
4. The generator follow-ups above (live re-fetch once the network is reachable, and a
   vapour-pressure consistency warning at generation time rather than only in the UI).
5. Imperial free-text queries in search ("0.5 inch", "3/4 in") - the calculators agree
   with themselves across units, but the query parser still does not read them.
6. The rest as capacity allows.