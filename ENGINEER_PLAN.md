# Making the tool genuinely useful inside a design workflow

State of the app as of commit `2503927`: 89 rendered calculator panels, 83 report
functions, 85 calculator cards, 367 tool input fields, 36 engineering materials,
350 passing checks. The app answers "what is the number". What an engineer actually
needs is "is this part acceptable, what do I change, and how do I hand it on".

This plan is ordered by how much it changes daily use, not by cost.

---

## What is already in place

- Sizing verdicts (PASS / marginal / FAIL with the reason) on **beam bending,
  column buckling, pressure vessel wall, wire ampacity**. 4 of 83 report functions.
  The other 79 print a number and leave the judgement to the reader.
- Reverse sizing on those same 4 panels: required section modulus, minimum depth or
  diameter naming which limit governs, max span, max load with stress and deflection
  caps separately, length before yielding governs instead of buckling, required AWG
  gauge and cross section.
- A persisted, exportable design sheet (`ptDesignSheet` in localStorage): title,
  timestamp, verdict, inputs and reasoning, with capture / CSV export / clear /
  per-row remove.
- Saved element filters persist across reloads. Calculator inputs do not.

---

## Priority 1 - Verdicts everywhere, not on four panels

The four verdicted panels prove the pattern works. The value comes from covering the
panels where a wrong number is expensive rather than merely inconvenient.

Add a verdict to, in this order:

1. **Bolt tightening torque** - against the preload the joint actually needs and the
   yield limit of the bolt. Say explicitly that the 75% yield rule is a convention,
   not a code clause.
2. **Fuse size and derating** - the 80% continuous-load rule is the whole point of the
   panel; state it as a verdict, not a hint.
3. **PCB trace current capacity** - IPC-2221 style margin against the requested current.
4. **Bearing life (L10)** - verdict on whether the requested service life is met, and
   reverse-solve the speed or load that would meet it.
5. **Fillet weld shear, shaft key shear** - against the allowable shear of the weld or
   key material.
6. **Minimum rebar, gear tooth bending (Lewis), compression spring, hydraulic cylinder,
   pump and fan affinity laws, MOSFET switching, current sense shunt, LED resistor.**

Rules for every verdict, applied consistently:
- Name the origin of the limit (code clause, textbook, or rule of thumb) in the same
  sentence as the verdict.
- Reverse-size from the same terms the panel already computed, so the sizing line and
  the verdict cannot drift apart.
- Never silently substitute a default when the user types something invalid. Refuse
  with a message in the units shown beside the field.

Acceptance test: a suite asserting the verdict text and the reverse-sizing number
against hand calculations, one panel at a time, the way `sizing verdicts and the
design sheet` already does for the first four.

---

## Priority 2 - Persist inputs, chain panels, share state

Three separate annoyances that compound:

- **Persist calculator inputs.** 367 fields reset to defaults on every reload, so a
  design session is lost. Store `tools` under its own localStorage key alongside the
  saved filters, and restore on boot. Validate each restored value against the same
  guards the inputs use, so a corrupted save cannot inject a bad number.
- **Chain panels.** Torque is computed in the bolt panel and needed by the shaft, key
  and bearing panels. Give each panel a "use as input" affordance that copies its
  result into the matching field of a dependent panel and re-renders that panel. This
  turns 83 isolated lookups into one workflow.
- **Shareable state.** Put the tool parameters in the URL hash (the element filters
  already do this) so a calculation can be sent to a colleague and reproduced exactly.
  Combine with the design sheet: the CSV should carry the inputs, which it does, and a
  link should reproduce the panel.

---

## Priority 3 - Depth in the material data

`MATERIALS` carries 36 rows with ten fields: name, family, composition, density, E,
strength, melting point, note, cost, thermal conductivity. That supports room-temperature
single-point sizing and nothing else.

What is missing, in the order engineers hit it:

1. **Strength versus temperature.** Allowables at 100, 200, 300, 400 C for the metals,
   so the service-temperature panel can say "this alloy has lost 60% of its strength at
   400 C" instead of only comparing against melting point.
2. **Fatigue and creep data.** The file already carries creep as a rule of thumb
   (homologous temperature bands at 0.3 / 0.4 / 0.5 / 0.7 / 0.9 Tm and a 0.5 Tm
   practical ceiling) and mentions thermal fatigue as a stress-range effect, but there
   is no per-material datum: no endurance strength at 10^7 cycles and no allowable
   stress versus temperature. Adding S-N style points would let a verdict say "this
   cycle count exceeds the endurance limit" rather than leaving the reader to recall a
   curve.
3. **Designations engineers search by.** UNS numbers (K03100 for 1020 steel), EN numbers
   (1.0044) and the ASTM/AMS spec each grade is bought to. None appear anywhere in the
   file today, so a designer holding a mill certificate cannot look the grade up.
4. **Weld and joint data.** Joint efficiency and weld metal allowable, so weld sizing
   can be checked against the parent metal rather than in isolation.
5. **Anisotropy and batch scatter.** Composites and wood are single-number entries for
   materials that are strongly direction-dependent. Flag the direction rather than
   pretending one number covers it.

Each addition needs a provenance flag in the same style as the element `est` flag, so a
hand-entered allowable is distinguishable from a published one.

---

## Priority 4 - Uncertainty instead of one number

Element properties come from Wikipedia infoboxes with seed fallbacks, and some values
are already flagged as legacy estimates. Presenting a single number hides that.

- Carry a band (from the infobox spread, or an explicit uncertainty for seed values)
  and show it wherever a property feeds a calculation.
- When the band straddles a limit, say so: "marginal within data uncertainty" rather
  than a confident FAIL. This is exactly the case where a false verdict is worse than
  no verdict.
- Propagate the band through the reverse-sizing line, giving a range of required
  section rather than one figure.

---

## Priority 5 - Panels engineers keep needing that are absent

Confirmed absent from the file (zero matches): NPSH and cavitation, relief valve sizing,
conduit fill and breaker derating, tolerance stack-up, gasket seating, soil bearing and
anchorage, S-N endurance data.

Highest value first:
- **NPSH and cavitation margin** for pump systems - the classic silent failure.
- **Relief valve sizing** - safety-relevant, and the calculation is well defined.
- **Conduit fill and breaker derating** - the NEC-style rules engineers actually argue about.
- **Tolerance stack-up** for the fits and assemblies the app already sizes.

---

## Priority 6 - Input parsing and unit polish

- **Imperial free text in search.** The query engine does not read "0.5 inch" or
  "3/4 in", while the calculators agree with themselves across units. Add imperial
  literal parsing to the query engine so a typed value works in both modes.
- **Automated unit-symbol checks.** Assert that printed units match the mode and that
  SI mode emits no imperial noise, rather than relying on manual inspection.
- **Guard-message unit sweep.** `pipeReport` had a guard written in L/min checked
  against a value divided into m3/s. Sweep every panel for the same class of mismatch.

---

## Priority 7 - Hand-off artefacts

The design sheet is the right shape. Extend it:
- Print or PDF a calculation note: inputs, formula, constants used, result, verdict,
  limit origin, timestamp.
- Append the sheet as an appendix to an existing report rather than as a separate CSV.
- Include the assumptions the verdict relied on, so a reviewer can challenge them.

---

## Suggested order of attack

1. Priority 2 first - persistence, chaining and shareable state. It is the cheapest
   change in daily use and it multiplies the value of everything already built.
2. Priority 1 next - verdicts on bolts, fuses, PCB traces, bearings, welds and keys.
3. Priority 3 - temperature-dependent allowables and fatigue, which unblock honest
   verdicts at elevated temperature.
4. Priority 5 - NPSH, relief valve, conduit fill, tolerance stack-up.
5. Priorities 4, 6 and 7 as capacity allows.