# Recommendation - what makes the tool useful for an electrical engineer

Every item below is shipped, so this doc is closed. The successor, `ELECTRICAL_GAP.md`,
takes up the next round: cable short-circuit withstand, earthing verification and earth
electrode resistance, each with its examples checked by hand.

This is the "how" behind the open items 4 to 6 in `ELECTRICAL_PLAN.md`. That document
records findings and status; this one records the recommendation, with worked examples
checked by hand so the numbers can be trusted before they are written into code.

Measured state at the time of writing: 86 calculator panels, and 15 panels registered as
carrying a PASS / marginal / FAIL verdict.

---

## The core observation

An electrical engineer does not want more calculators. The 36 electrical panels already
cover most of what gets run by hand. What they want is three answers, in this order:

1. **What size do I pick?** A standard part, not a float.
2. **Is that acceptable?** Graded against a limit whose origin is named.
3. **What fails first?** Which constraint binds, so the next change is obvious.

Every panel already computes some of these. The gap is that most stop at the raw number.
So the highest-value work is not new panels, it is finishing the ones that exist and
then adding only the panels where a wrong number is dangerous.

---

## Recommendation 1 - finish verdict coverage, in risk order

Fifteen panels now carry a verdict. The two that matter most where being wrong hurts
someone come first, even though they need data the tool does not have yet.

Priority order:

1. **Fault current and interrupting rating.** Highest value and the only place where a
   wrong number is dangerous.
2. **Voltage drop.** The DC cable panel already picks a standard size, so it needs only
   a grading bar, not new maths.
3. **Smoothing capacitor ripple.** The panel computes ripple; the bar is the ripple the
   load tolerates, which the user enters rather than being given.
4. **Battery C-rate.** A computed limit, already implied by the runtime maths.
5. **ADC resolution, zener shunt, LED, I2C, transformer** - done.

Concrete worked example for item 1, checked by hand:

A 100 kVA transformer at 480 V three-phase has a full-load current of
`100000 / (sqrt(3) * 480) = 120.28 A`. With a typical 5.75% impedance the prospective
fault current is `120.28 / 0.0575 = 2092 A`. That single number is what decides whether
a protective device can interrupt the fault at all, so the panel should compare it
against the device's interrupting rating and say plainly when the user must supply that
rating, because the tool has no manufacturer data.

**Honest limit:** the adiabatic model in the fuse panel must not be stretched across this
range. At a 2092 A fault the 7.5 A slow-blow melting integral of 150.2 A²s implies a
melt time of 34 microseconds, which is physically meaningless because at that current
density heat diffuses out of the element instead of accumulating. Fault coordination
needs a manufacturer time-current curve. The panel should say so rather than extrapolate.

---

## Recommendation 2 - build the source-to-load chain

Persistence and chaining shipped, but only within one direction. The chain an electrical
engineer actually works along is source, conductor, protection, load, and each stage's
output is the next stage's input:

- fault current feeds the interrupting-rating check;
- cable size feeds the voltage-drop check;
- load current feeds the fuse rating and the ampacity panel;
- converter output feeds the fuse and the cable.

Two additions worth making, both verified by hand:

- **Star-delta starting** cuts the line current to one third of direct-on-line. Derived:
  delta DOL line current is `sqrt(3) * V / Z`, star is `(V / sqrt(3)) / Z`, ratio
  `1/3`. That feeds the inrush I²t the fuse panel already computes, which is exactly the
  comparison an engineer wants.
- **Voltage drop sizing** against a recommended ceiling. At 240 V, 20 A over a 30 m copper
  run, a 3% limit needs `2.87 mm²`, and the picked 4 mm² standard size actually gives
  5.17 V, which is 2.16% - inside the bar. That is the full pick-and-grade loop in one
  panel, and it is the template for the rest.

---

## Recommendation 3 - one standard-size picker, used everywhere

Five panels each hand-roll a standard-size loop: `cdropReport` picks mm², `fsReport`
picks amperes, the trace panel picks mils, the AWG panel picks a gauge, and the LED panel
picks an E12 resistor. They agree on nothing about rounding direction or on whether the
result clears the limit.

Recommendation: extract one helper that takes a value and a list and returns the smallest
entry that fits, and have every panel use it. Then the pick-and-grade wording is
consistent across all of them, which is what makes a design sheet readable rather than a
list of unrelated sentences.

---

## Recommendation 4 - imperial companions, and imperial in search

Measured: 21 of the 84 report functions consult the units mode, so the gap is narrower
than it looked. Cable drop already prints percent and volts and the shunt panel already
prints watts, so those two need nothing. What was missing is the conductor size: US
practice quotes kcmil and AWG rather than mm2.

Add imperial equivalents in parentheses where US practice differs in kind rather than
scale, gated on US mode so SI output stays clean, which the suites enforce. The conductor
panel now prints kcmil and the AWG gauge beside every mm2 figure, derived from the
existing `awgFromDiameter` helper rather than a second gauge table. Parsing imperial
literals in free-text search ("0.5 inch", "3/4 in") is the other half of this item.

---

## Recommendation 5 - be explicit about what cannot be sourced

Three limits the tool would like to use are tables the generator cannot fetch, and each
should be handled by naming the gap instead of inventing figures:

- **Fuse time-current curves.** No manufacturer data. Say the curve governs.
- **Creepage and clearance** (IEC 60664 style tables). No table available. The only
  defensible figure is the dielectric strength of air, commonly quoted near 3 kV/mm, and
  even that varies with humidity, altitude and gap geometry, so it must be labelled an
  approximation rather than a coordination result.
- **NEC and IEC ampacity tables.** Already handled correctly: the ampacity panel states
  its number comes from a heat-balance fit anchored on one published point, and still
  tells the user to consult the tables.

The pattern to keep: derive from physics where a derivation is sound, cite a limit where
one exists, and name the gap where neither is available.

---

## Order of attack and status

1. Fault current and interrupting rating - **shipped**. The panel derives full-load
   current and the bolted fault, grades the device's rating at a 1.25x bar, and refuses
   to extrapolate the adiabatic melt integral, naming the manufacturer time-current
   curve instead.
2. Voltage drop grading - **shipped**. The DC cable panel now reports the real drop of
   the chosen standard size and grades the allowance against the 3% branch and 5% total
   ceilings, labelled as NEC informational guidance rather than a requirement.
3. One shared standard-size picker - **shipped** as `pickStd` over `STD_WATTS` and
   `E12_M`, used by the LED, shunt, conductor and fuse panels. The trace and AWG panels
   still hand-roll their loops.
4. Star-delta starting - **shipped** in the motor panel: direct-on-line and star line
   currents from supply voltage and per-phase locked-rotor impedance, with a chain chip
   feeding the fuse inrush field. The impedance is an input, because no NEMA code table
   is available to derive it.
5. Imperial companions and imperial literals in search - **shipped**, in two halves.
   The search parser takes per-bound range units, `k`, `deg F` and `lb/in3`. The conductor
   panel prints kcmil and AWG beside mm2 in US mode only, and switching the unit system
   now re-runs every calculator instead of leaving them stale until the next keystroke.
6. Smoothing capacitor ripple and battery C-rate verdicts - **shipped**.
   - The capacitor panel grades in check mode against the tolerance the user enters: inside
     it passes, within one decade of it is marginal, and past twice it fails and names the
     capacitance that would fix it. Sizing mode deliberately registers no verdict, because
     it solves for the capacitance that hits the tolerance exactly and grading that would
     be circular; it names the next standard value instead.
   - The battery panel grades the discharge rate against the range rated capacity is quoted
     at (0.2C to 0.5C), labelled as a datasheet convention rather than a requirement, and
     above 1C points at the cell's own continuous-current rating, which the tool does not
     carry.
   - Standard capacitance values come from a new `E12_CAPS` list, the E12 series scaled
     across nine decades, picked with the shared `pickStd`.