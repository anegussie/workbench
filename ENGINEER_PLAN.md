# Making the tool genuinely useful inside a design workflow

State of the app as measured after `348b6d8`: 87 report functions, 89 calculator cards,
400 `tools` state keys (294 numeric inputs, 106 selectors), 36 engineering materials, and
495 passing checks. Seventeen panels carry a sizing verdict and feed the design sheet, so
the app still answers "what is the number" for 70 of the 87 report functions. What an
engineer actually needs is "is this part acceptable, what do I change, and how do I
hand it on".

This plan is ordered by how much it changes daily use, not by cost.

---

## What is already in place

- Sizing verdicts (PASS / marginal / FAIL with the reason) on **beam bending,
  column buckling, pressure vessel wall, bolt preload, wire ampacity, fuse sizing, PCB
  trace, current sense shunt, MOSFET loss, transformer core, fault current, LED
  resistor, I2C pull-up, conductor voltage drop, smoothing capacitor ripple and battery
  discharge rate**. 17 of the 87 report functions at load, and design sheet capture
  covers the same set. The other 69 print a number and leave the judgement to the
  reader.
- Reverse sizing on the panels where the algebra allows it: required section modulus, minimum depth or
  diameter naming which limit governs, max span, max load with stress and deflection
  caps separately, length before yielding governs instead of buckling, required AWG
  gauge and cross section, minimum fuse rating for an inrush pulse, required trace
  width in mils, and minimum primary turns to hold flux density under 1.5 T.
- A persisted, exportable design sheet (`ptDesignSheet` in localStorage): title,
  timestamp, verdict, inputs and reasoning, with capture / CSV export / clear /
  per-row remove, now covering all seventeen verdicted panels.
- Saved element filters and calculator inputs both persist across reloads; the
  calculator state lives under its own key (`ptTools`) and is validated on restore.

---

## Priority 1 - Verdicts everywhere, not on seventeen panels

The seventeen verdicted panels prove the pattern works. The value comes from covering the
panels where a wrong number is expensive rather than merely inconvenient.

Add a verdict to, in this order:

1. DONE. **Bolt tightening torque** - the preload fraction is graded against the proof
   load, which is a defined stress (Sp = 0.9 x yield reproduces the ISO 898-1 proof
   stress for these classes) rather than an invented bar. The verdict says plainly that
   75% of proof is a convention and not a code clause, and that the ±30% torque
   scatter is why the band stops at 90%. It also prints the torque that lands at 90% of
   proof so the reader can see the headroom. The joint-stiffness and gasket data needed
   to check separation are not carried, and the wording names that instead of inventing it.
2. DONE. **Fuse size and derating** - the rating against the 125% continuous-load bar
   after the ambient derate, with an inrush I²t verdict and the minimum rating that
   keeps a repetitive pulse inside 25% of the melting estimate.
3. DONE. **PCB trace current capacity** - IPC-2221 margin against the requested current,
   reverse-sized to a required width in mils.
4. **Bearing life (L10)** - verdict on whether the requested service life is met, and
   reverse-solve the speed or load that would meet it. Still open.
5. **Fillet weld shear, shaft key shear** - against the allowable shear of the weld or
   key material. Still open.
6. DONE for **MOSFET switching** and **current sense shunt**. Still open: minimum
   rebar, gear tooth bending (Lewis), compression spring, hydraulic cylinder, pump and
   fan affinity laws, LED resistor.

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

- **Persist calculator inputs.** The 382 `tools` keys reset to defaults on every reload, so a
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