# Recommendation - the next round for electrical engineers

`ELECTRICAL_NEXT.md` is fully shipped, so this doc is its successor. It answers the same
question - what makes the tool useful to an electrical engineer - but for the work that
round left open, with every worked example checked by hand before it was written down.

Measured state at the time of writing: 86 calculator panels, 16 carrying a verdict
(15 at load, plus smoothing capacitor ripple in check mode), and 36 electrical panels.

---

## The core observation

The 36 electrical panels already cover the arithmetic an engineer does by hand. The gap
is not more formulas, it is the **protection loop**: the tool can compute a fault current
and it can compute a cable's voltage drop, but it never asks whether that fault current
*survives the cable*, or whether the earthing is low enough to trip the device fast.

Those two questions are where being wrong hurts someone, and both are derivable from data
the tool already holds. That makes them the highest-value work, because they need no
table the generator cannot fetch.

---

## Recommendation 1 - cable short-circuit withstand, derived not quoted

IEC 60364 style practice sizes a conductor against a fault by the adiabatic integral,
`S = sqrt(I^2 t) / k`, where `k` is a tabulated constant per conductor and insulation
(115 for copper with PVC, 143 for copper with XLPE, 76 for aluminium with PVC).

The important point is that `k` does **not** have to be quoted. It follows from the same
heat balance the tool already uses in the fuse panel, and the element data already holds
every input: molar heat capacity `hc`, molar mass `m`, density `rho` and resistivity
`res`.

    cv  = (hc / (m/1000)) * (rho*1000)            J/m3K
    k^2 = (cv / res) * (1/alpha) * ln[(1+a(Tf-20)) / (1+a(Ti-20))]

Checked against the tabulated values, using the tool's own copper data and one quoted
temperature coefficient `alpha = 0.00393` per K:

| case | derived | tabulated |
| --- | --- | --- |
| Cu, PVC, 70 -> 160 C | 116.2 | 115 |
| Cu, XLPE, 90 -> 250 C | 144.5 | 143 |
| Al, PVC, 70 -> 160 C | 76.7 | 76 |

`cv` comes out at 3.436e6 J/m3K against the textbook 3.43e6. The agreement is close
enough to trust the derivation and honest enough to state that `alpha` is the one figure
taken from outside the data, and that the conductor's initial and final temperatures are
insulation properties the user must supply.

**Worked chain, checked by hand.** A 100 kVA transformer at 480 V has a full-load current
of `100000 / (sqrt(3)*480) = 120.28 A`. At 5.75% impedance the bolted fault is
`120.28 / 0.0575 = 2092 A`. For a 0.1 s clearing time, `sqrt(I^2 t) = 661.5 A s^0.5`,
so the minimum section is `661.5 / 115 = 5.75 mm2`, and the standard pick is 6 mm2. The
same fault over 1 s needs 18.0 mm2, picked as 25. That is the whole point: the required
section swings by a factor of three across a realistic clearing-time range, so the panel
must show the time it assumed rather than return one number.

**Why it is worth doing.** This closes the loop the fault panel already opens, and it
reuses the fault current the tool computes rather than asking for it twice. It also has a
limit worth naming: the adiabatic model assumes no heat escapes, which holds for short
faults and becomes optimistic for long ones, and it says nothing about the insulation or
terminations surviving the temperature. The panel should say both.

---

## Recommendation 2 - earthing verification, `Zs x Ia <= U0`

The disconnection rule for a final circuit is that the earth-fault current must be large
enough to trip the device within the required time, which in its simplest form is
`Zs x Ia <= U0` with `Ia` the current that operates the device and `U0` the nominal
voltage to earth.

Checked by hand at 230 V:

| Zs | earth-fault current | trips a type B 32 A? |
| --- | --- | --- |
| 1.5 ohm | 153.3 A | yes |
| 5 ohm | 46.0 A | no |
| 10 ohm | 23.0 A | no |

That is a genuinely useful verdict: a 10 ohm loop looks plausible and looks fine until you
notice 23 A will not operate a 32 A type B device at all. The panel should grade the loop
against the device's operating current and name the trip curve that actually governs,
because the tool has no manufacturer curves.

The device operating current for a type B is a multiple of the rating rather than a curve,
so the simple form is defensible if it is labelled as the threshold and not as a
guaranteed disconnection time.

---

## Recommendation 3 - earth electrode resistance

For a single driven rod, `R = rho / (2*pi*L) * ln(4L/d)`. Checked by hand: at
`rho = 100 ohm m`, `L = 3 m`, `d = 15 mm` that gives 35.5 ohm, and 19.6 ohm for 6 m, so
doubling the length cuts resistance by about 45% rather than half. At `rho = 500 ohm m`
the same rod is 177.3 ohm, which shows how strongly the answer depends on soil.

This matters because electrode resistance sets the loop impedance in Recommendation 2.
Soil resistivity is a site measurement, not a table, so the panel should take it as an
input and refuse to guess it rather than presenting a default as if it were typical.

---

## Recommendation 4 - share the standard conductor list

`cdropReport` hand-rolls the mm2 series inline at line 5765:
`[1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300]`. It does pass
that list through `pickStd`, but the list itself is local, so a withstand panel would have
to copy it and the two could drift.

Extract it as `STD_MM2` next to `STD_WATTS` and `E12_CAPS`, and have both the voltage-drop
and the withstand panel use it. This is the last piece of the shared-picker item, and it
is cheap because the list already exists in the file.

---

## Recommendation 5 - name what cannot be sourced

Three things an electrical engineer would like, none of which the generator can fetch:

- **Conduit fill.** NEC Chapter 9 tables. The panel should compute the occupied area from
  conductor diameters and still tell the user to check the tables, because the fill
  percentages are the part that is tabulated.
- **Arc flash incident energy.** IEEE 1584 style methods need work distance, gap and
  device geometry. Without them the number is not defensible, so the panel should say so
  rather than offer a figure.
- **Harmonic neutral current.** A three-phase panel with nonlinear loads needs the
  harmonic spectrum, not just the fundamental. Deriving it needs data the tool does not
  have, so it should be left out rather than approximated.

The pattern to keep, unchanged from the last round: derive from physics where the
derivation is sound, cite a limit where one exists, and name the gap where neither is
available.

---

## Order of attack

1. Cable short-circuit withstand - the strongest item, because `k` is derived rather than
   quoted, it reuses the fault panel's current, and it is the one place a wrong answer is
   a fire risk.
2. Earthing verification - highest safety value per line of code, and it needs no table.
3. Earth electrode resistance - feeds item 2, so build it after.
4. Shared `STD_MM2` - small, and it unblocks consistent wording across conductor panels.
5. Conduit fill, arc flash, harmonics - name the gaps rather than inventing figures.