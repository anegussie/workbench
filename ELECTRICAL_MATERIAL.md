# Making the tool genuinely useful for electrical engineers

Written against the measured state of the tool, not against a wish list. Counts below were
re-measured from the code, and every physics claim was checked by hand or against a tabulated
figure. Supersedes nothing: `ELECTRICAL_GAP.md` records what shipped, this records what is
still worth building and, more importantly, what should NOT be built from this data.

## What the tool already is, electrically

Eighty-nine calculator panels, forty-one of them electrical: fault current, cable withstand,
earthing loop, electrode resistance, AWG ampacity, skin depth, three-phase power, PFC, buck and
boost, MOSFET switching, fuse derating, fuse-cable coordination, conductor material trade,
transformer ratio, shunt sensing, ADC resolution, and the analogue basics. The protection
arithmetic an engineer does by hand is already there, and the material arithmetic is now there too.

So the useful question is not "what formula is missing". It is **what does this tool have that a
generic calculator site cannot?** The answer is the element data: 118 elements carrying 87
properties, of which 81 have resistivity, 95 have thermal conductivity, 109 have electron
affinity and 63 have work function. Electrical design is full of material choice. That is the
lever, and it is the one this tool can pull and a resistance-table website cannot.

## R1. Derive the fuse melting I²t from element data - SHIPPED

This was the clearest defect, because the tool already did it properly everywhere else.
`insulK` derives the withstand constant from `hc`, `m`, `rho` and `res` and lands on 116.2 for
Cu/PVC against the tabulated 115, and 144.5 for Cu/XLPE against 143. Two percent, from data the
file already holds.

The fuse panel did the opposite. `FUSE_MELT` was hardcoded:

```js
const FUSE_MELT = {rho:8960, cp:385, dT:1065, latent:205000, res:1.72e-8, jPerMm2:600};
```

Those were copper's numbers, transcribed by hand, and they were not the numbers in the data file:

| quantity | was hardcoded | element data |
|---|---|---|
| density | 8960 kg/m3 | 8.935 g/cm3 = 8935 kg/m3 |
| resistivity | 1.72e-8 ohm m | 1.678e-8 ohm m |
| specific heat | 385 J/kg K | 24.44/(63.546/1000) = 384.6 J/kg K |
| melt rise | 1065 K | 1357.77 - 273.15 - 20 = 1064.6 K |

The `dT` row was the tell. 1065 was exactly the copper melting point in the data, converted from
Kelvin and dropped to a 20 C ambient. So the constant was already sitting in the file, already
correct, and the panel re-derived it by hand into a magic number nothing checked.

`FUSE_MELT` is now derived from the copper entry by the same treatment `insulK` got, and returns
`null` when a source field is missing, with `fuseI2t` returning `NaN` and the report guarding on
`haveMelt` rather than dividing by it. The melting I²t now reads:

| rating | fast-acting | slow-blow |
|---|---|---|
| 10 A | 91 A²s | 273 A²s |
| 32 A | 931 A²s | 2,792 A²s |
| 64 A | 3,723 A²s | 11,168 A²s |
| 100 A | 9,088 A²s | 27,265 A²s |

Only `latent` (205 kJ/kg) and the assumed element current density of 600 A/mm² sit outside the
data, and both are named as such in the panel hint. The Kelvin conversion is load-bearing: using
`mp` raw would be 18% high, which is the exact class of error this pattern exists to prevent.

## R2. Close the protection loop: fuse against cable - SHIPPED

The two numbers that decide whether an installation is safe already existed in the tool and
nothing compared them. Cable withstand I²t is `(k·S)²` from the derived `k`. Fuse melting I²t is
`fuseI2t`. The question an engineer actually asks is whether the protective device clears before
the cable is damaged, and that is a ratio of the two.

`coordReport` now answers it, on the Cu/PVC derivation:

```
margin, cable I²t / device I²t
  section     10 A slow   32 A slow   64 A slow   100 A slow   100 A fast
  1.5 mm2       111x        10.9x        2.7x        1.1x        3.3x
  2.5 mm2       309x        30.2x        7.6x        3.1x        9.3x
  6 mm2        1782x       174.0x       43.5x       17.8x       53.5x
  10 mm2       4950x       483.4x      120.8x       49.5x      148.5x
```

The ratio is wide across most pairings, which is the reassuring result and worth stating rather
than hiding. But it discriminates at the edge, and the worst case inside the panels' own input
ranges is real:

```
1.5 mm2 cable, 100 A slow-blow:  30,365 vs 27,265 A²s  ->  1.1x margin   (tight)
1.5 mm2 cable, 100 A fast-blow:  30,365 vs  9,088 A²s  ->  3.3x margin   (OK)
1 mm2  cable, 100 A slow-blow:  13,495 vs 27,265 A²s  ->  0.5x margin   (FAIL)
10 mm2 cable, 100 A slow-blow: 1,349,547 vs 27,265 A²s ->  49.5x margin (OK)
```

A 1.1x margin is not a pass, and the panel grades it `tight` rather than `OK`, then reverse-sizes:
holding a 2x margin at 100 A slow-blow needs `sqrt(I²t x 2)/k` = 2.01 mm², so the standard pick
is 2.5 mm². The 1 mm² case grades `FAIL` and names the cable as the weak link, which is the
direction an engineer most needs told.

The panel states its own limit: both integrals are adiabatic, so neither accounts for heat
escaping or for arcing time after the element opens, and this compares two integrals rather than
performing a coordination study. It cross-references the withstand panel, which sizes the cable
against a fault current instead.

## R3. Conductor material trade, derived from resistivity and density - SHIPPED

Directly derivable, directly useful, and impossible for a resistance-table site to answer. For
equal resistance, cross-section scales with resistivity and mass scales with density, so mass at
equal resistance scales as `rho x res`:

| element | resistivity vs Cu | mass for equal resistance |
|---|---|---|
| Al | 1.58x | **0.48x Cu** |
| Mg | 2.62x | **0.51x Cu** |
| Ag | 0.95x | 1.11x Cu |
| Au | 1.32x | 2.85x Cu |
| W | 3.15x | 6.78x Cu |

Aluminium carrying the same resistance at less than half the mass is the standard result every
cable engineer quotes, and it falls straight out of `res` and `rho`. `tradeReport` now ranks the
metals actually used as conductors on section and mass for a target resistance over a length, and
grades the trade rather than just listing it: aluminium wins on mass but needs 1.58x the section,
so the verdict is a compromise naming the conduit and terminal consequence, not a clean pass.

Note it interacts with the ampacity panel: `awgAmpacity` scales as `d^1.5` and `1/sqrt(res)`, so
aluminium is penalised far less than a resistivity rescaling implies, and the panel says so rather
than implying resistance settles the question. One unit trap worth recording: the data carries
density in g/cm3, so mass needs the x1000 conversion. A first version that forgot it printed
0.00 kg for every conductor, which is why the suite asserts the absolute masses and not only the
ratios.

## R4. Do NOT build a semiconductor contact panel from `ea`

A negative recommendation, and the most important one here. The temptation is obvious: work
function is in the data for 63 elements, so a Schottky barrier panel writes itself as
`φB = wf(metal) - ea(semiconductor)`.

That is wrong, because the `ea` field is the **atomic** electron affinity, not the solid-state
one. For silicon the data carries 1.39 eV; the solid-state electron affinity is about 4.05 eV.

```
Au on n-type Si:
  wf(Au) - solid chi (4.05 eV)  =  1.24 eV   literature value, about 1.2 eV
  wf(Au) - element ea (1.39 eV) =  3.90 eV   wrong by 2.7 eV
```

The naive version is off by a factor of three and would produce a plausible-looking number.
Fermi-level pinning then makes even the correct value an upper bound rather than a prediction,
so the panel would need an external table to be right and cannot get it. **Skip it, and record
why**, so the trap is not rediscovered later. The same caution applies to any panel that reaches
for `ea` as if it were a solid-state quantity.

## R5. Still needs data this tool cannot source

Carried forward from `ELECTRICAL_GAP.md` and unchanged, because none of it is derivable:

- conduit fill (NEC chapter 9 tables)
- arc flash boundary and incident energy (IEEE 1584)
- harmonic analysis and true-RMS measurement
- ampacity tables under real installation conditions (NEC/IEC 60364)
- device time-current curves, which is what a real coordination study needs and is why R2 must be
  labelled an adiabatic I²t comparison rather than a coordination verdict
- IEC 60664 creepage and clearance distances

Say so in the panels. A calculator that names its own limit is worth more than one that guesses.

## Suggested order

R1, R2 and R3 are shipped, and R4 is recorded here rather than built. What remains:

1. **R5**, unchanged: keep naming the gaps that need data this tool cannot source.
2. **R4** stands as a standing prohibition: never reach for `ea` as a solid-state quantity.
3. Extend the coordination panel once a manufacturer time-current curve is available, which is the
   only way to turn the adiabatic comparison into a real coordination study.
4. `ENGINEER_PLAN.md` Priority 1 still owes gear tooth bending (Lewis), compression spring,
   hydraulic cylinder, pump/fan affinity laws and minimum rebar.

The point of R1 and R2 together is that the fuse panel and the withstand panel stopped being two
numbers and became one answer: does the protection clear before the cable is damaged.