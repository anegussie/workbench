# Recommendation - the next round for electrical engineers

`ELECTRICAL_NEXT.md` is fully shipped, so this doc is its successor. It answers the same
question - what makes the tool useful to an electrical engineer - but for the work that
round left open, with every worked example checked by hand before it was written down.

Status: recommendations 1 through 4 are **shipped**. Recommendation 5 is a list of gaps to
name rather than build, so it stays open.

Measured state at the time of writing: 89 calculator panels, 22 carrying a verdict at load
(23 with smoothing capacitor ripple in check mode), and 41 electrical panels.

---

## The core observation

The electrical panels already cover the arithmetic an engineer does by hand. The gap was
not more formulas, it was the **protection loop**: the tool could compute a fault current
and it could compute a cable's voltage drop, but it never asked whether that fault current
*survives the cable*, or whether the earthing is low enough to trip the device fast.

Those two questions are where being wrong hurts someone, and both are derivable from data
the tool already holds. That made them the highest-value work, because they need no table
the generator cannot fetch.

---

## Recommendation 1 - cable short-circuit withstand, derived not quoted (shipped)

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
insulation properties the user must supply. The shipped `insulK()` returns `NaN` for an
unknown metal instead of a number.

**Worked chain, checked by hand.** A 100 kVA transformer at 480 V has a full-load current
of `100000 / (sqrt(3)*480) = 120.28 A`. At 5.75% impedance the bolted fault is
`120.28 / 0.0575 = 2092 A`. For a 0.1 s clearing time, `sqrt(I^2 t) = 661.5 A s^0.5`, so
the minimum section is `661.5 / 116.2 = 5.69 mm2`, and the standard pick is 6 mm2. The
same fault over 1 s needs 18.0 mm2, picked as 25. That is the whole point: the required
section swings by a factor of three across a realistic clearing-time range, so the panel
shows the time it assumed rather than returning one number.

**What shipped.** The panel takes the fault current from a chain chip fed by the fault
panel's bolted fault, so it reuses the current the tool computes rather than asking for it
twice. It grades the pick against the requirement with a 20% margin band, adds kcmil
alongside mm2 in US mode, and names both limits: the adiabatic model assumes no heat
escapes, which holds for short faults and grows optimistic as `t` rises, and it says
nothing about terminations or the insulation surviving the peak temperature. `t` must come
from a device time-current curve, which the app has no data for.

---

## Recommendation 2 - earthing verification, `Zs x Ia <= U0` (shipped)

The disconnection rule for a final circuit is that the earth-fault current must be large
enough to trip the device within the required time, which in its simplest form is
`Zs x Ia <= U0` with `Ia` the current that operates the device and `U0` the nominal
voltage to earth.

Checked by hand at 230 V against a type B 32 A device, whose operating current is
`5 x 32 = 160 A`, so the largest loop that still trips is `230/160 = 1.44 ohm`:

| Zs | earth-fault current | operates a type B 32 A? |
| --- | --- | --- |
| 1.0 ohm | 230.0 A | yes |
| 1.4 ohm | 164.3 A | yes, barely |
| 1.5 ohm | 153.3 A | no |
| 5 ohm | 46.0 A | no |
| 10 ohm | 23.0 A | no |

The useful case is 1.5 ohm: it misses the threshold by 4%, which is exactly the kind of
answer that looks plausible and looks fine until the current is compared. An earlier
version of this table called 1.5 ohm a pass, which was wrong; the corrected table above is
what the panel prints, and it labels the 1.4 ohm case "OK but tight" rather than plain OK
so the colour and the wording agree.

The device operating current for a type B is a multiple of the rating rather than a curve,
so the simple form is defensible if it is labelled as the threshold and not as a
guaranteed disconnection time. The panel does: it names the trip band as the upper edge
and says the disconnection-time limit is the clause that actually governs.

---

## Recommendation 3 - earth electrode resistance (shipped)

For a single driven rod, `R = rho / (2*pi*L) * ln(4L/d)`. Checked by hand: at
`rho = 100 ohm m`, `L = 3 m`, `d = 15 mm` that gives 35.5 ohm, and 19.6 ohm for 6 m, so
doubling the length cuts resistance by about 45% rather than half. At `rho = 500 ohm m`
the same rod is 177.3 ohm, which shows how strongly the answer depends on soil.

This matters because electrode resistance sets the loop impedance in Recommendation 2.
Soil resistivity is a site measurement, not a table, so the panel takes it as an input and
offers no default that could pass for typical.

**A bug this exposed.** The first version of the panel validated the diameter in metres
while the field was labelled mm, so the 15 mm default tripped the "between 0 and 1 metre"
guard and the panel refused its own default. Storing the field in mm and converting inside
the formula fixed it, and the guard is now stated in millimetres.

---

## Recommendation 4 - share the standard conductor list (shipped)

`cdropReport` hand-rolled the mm2 series inline:
`[1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300]`. It passed that
list through `pickStd`, but the list itself was local, so the withstand panel would have
had to copy it and the two could drift.

It is now `STD_MM2` next to `STD_WATTS` and `E12_CAPS`, and both the voltage-drop and the
withstand panel read it. This is the last piece of the shared-picker item.

---

## Recommendation 5 - name what cannot be sourced (open)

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

1. Cable short-circuit withstand - shipped. The strongest item, because `k` is derived
   rather than quoted, it reuses the fault panel's current, and it is the one place a wrong
   answer is a fire risk.
2. Earthing verification - shipped. Highest safety value per line of code, and it needs no
   table.
3. Earth electrode resistance - shipped, and it feeds item 2.
4. Shared `STD_MM2` - shipped, and it makes the conductor panels agree on wording.
5. Conduit fill, arc flash, harmonics - still open. Name the gaps rather than inventing
   figures.

The next round, built on what the element data uniquely buys an electrical engineer, is in
`ELECTRICAL_MATERIAL.md`. Its highest-value item needed no new data at all: the fuse melting I²t
and the cable withstand I²t both already existed in the tool and nothing compared them, so the
protection loop was open at exactly the point where a 1.1x margin is a fail. That loop is now
closed, the fuse constants are derived from the copper entry rather than hardcoded, and the
conductor material trade is a panel.