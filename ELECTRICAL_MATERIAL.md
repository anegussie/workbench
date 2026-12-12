# Making the tool genuinely useful for electrical engineers

Written against the measured state of the tool, not against a wish list. Counts below were
re-measured from the code, and every physics claim was checked by hand or against a tabulated
figure. Supersedes nothing: `ELECTRICAL_GAP.md` records what shipped, this records what is
still worth building and, more importantly, what should NOT be built from this data.

## What the tool already is, electrically

Eighty-nine calculator panels, thirty-nine of them electrical: fault current, cable withstand,
earthing loop, electrode resistance, AWG ampacity, skin depth, three-phase power, PFC, buck and
boost, MOSFET switching, fuse derating, transformer ratio, shunt sensing, ADC resolution, and the
analogue basics. The protection arithmetic an engineer does by hand is already there.

So the useful question is not "what formula is missing". It is **what does this tool have that a
generic calculator site cannot?** The answer is the element data: 118 elements carrying 87
properties, of which 81 have resistivity, 95 have thermal conductivity, 109 have electron
affinity and 63 have work function. Electrical design is full of material choice. That is the
lever, and it is the one this tool can pull and a resistance-table website cannot.

## R1. Derive the fuse melting I²t from element data instead of hardcoding it

This is the clearest defect, because the tool already does it properly everywhere else.
`insulK` derives the withstand constant from `hc`, `m`, `rho` and `res` and lands on 116.2 for
Cu/PVC against the tabulated 115, and 144.5 for Cu/XLPE against 143. Two percent, from data the
file already holds.

The fuse panel does the opposite. `FUSE_MELT` is hardcoded:

```js
const FUSE_MELT = {rho:8960, cp:385, dT:1065, latent:205000, res:1.72e-8, jPerMm2:600};
```

Those are copper's numbers, transcribed by hand, and they are not the numbers in the data file:

| quantity | hardcoded | element data |
|---|---|---|
| density | 8960 kg/m3 | 8.935 g/cm3 = 8935 kg/m3 |
| resistivity | 1.72e-8 ohm m | 1.678e-8 ohm m |
| specific heat | 385 J/kg K | 24.44/(63.546/1000) = 384.6 J/kg K |
| melt rise | 1065 K | 1357.77 - 273.15 - 20 = 1064.6 K |

The `dT` row is the tell. 1065 is exactly the copper melting point in the data, converted from
Kelvin and dropped to a 20 C ambient. So the constant is already sitting in the file, already
correct, and the panel re-derives it by hand into a magic number that nothing checks.

Recomputing a 32 A fuse melting I²t both ways:

| source | melting I²t |
|---|---|
| panel constants | 911 A²s |
| derived from element data, K converted | 931 A²s |
| derived, forgetting that `mp` is Kelvin | 1090 A²s |

The correct derivation lands 2% from the hardcoded figure, which is the same agreement
`insulK` gets. The third row is the trap: `mp` is in Kelvin, and using it naively is 18% wrong.
That is exactly the class of error the derive-don't-quote pattern exists to prevent, and it is
currently latent in the file.

**Recommendation:** give `fuseI2t` the same treatment `insulK` got. Derive from `hc`, `m`, `rho`,
`res` and `mp`, convert Kelvin explicitly, keep `latent` and `jPerMm2` as the two genuinely
external figures and name them as such.

## R2. Close the protection loop: fuse against cable

The two numbers that decide whether a installation is safe already exist in the tool and nothing
compares them. Cable withstand I²t is `(k·S)²` from the derived `k`. Fuse melting I²t is
`fuseI2t`. The question an engineer actually asks is whether the protective device clears before
the cable is damaged, and that is a ratio of the two.

```
cable I²t        1.5 mm2      2.5 mm2       4 mm2        6 mm2
10 A fuse             341x         948x        2428x        5462x
32 A fuse              33x          93x         237x         533x
64 A fuse               8x          23x          59x         133x
```

The ratio is wide across most pairings, which is the reassuring result and worth stating rather
than hiding. But it discriminates at the edge, and the worst case inside the panels' own input
ranges is real:

```
1.5 mm2 cable, 100 A slow-blow:  30,380 vs 26,699 A²s  ->  1.1x margin
1.5 mm2 cable, 100 A fast-blow:  30,380 vs  8,900 A²s  ->  3.4x margin
```

A 1.1x margin is a fail-grade verdict, not a pass. That is the single most valuable electrical
check available from the current code, and it needs no new data at all. It is the same shape as
the verdicts already shipped for bearing life, fillet weld and shaft key: grade a ratio, name the
fix, reverse-size it ("10 mm2 gives 8.0x margin at 100 A slow-blow").

## R3. Conductor material trade, derived from resistivity and density

Directly derivable, directly useful, and impossible for a resistance-table site to answer. For
equal resistance, cross-section scales with resistivity and mass scales with density:

| element | resistivity vs Cu | mass for equal resistance |
|---|---|---|
| Al | 1.58x | **0.48x Cu** |
| Ag | 0.95x | 1.11x Cu |
| Au | 1.32x | 2.85x Cu |
| W | 3.15x | 6.78x Cu |

Aluminium carrying the same resistance at less than half the mass is the standard result every
cable engineer quotes, and it falls straight out of `res` and `rho`. Note it interacts with the
ampacity panel: `awgAmpacity` scales as `d^1.5` and `1/sqrt(res)`, so aluminium is penalised far
less than a resistivity rescaling implies. A panel that ranks candidate conductors on resistance,
mass per metre and fault withstand together is the honest way to show that, and the tool has
every input it needs.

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

1. **R1**, fuse I²t from element data. Smallest change, removes a latent unit error, matches the
   pattern already shipped.
2. **R2**, fuse-cable I²t ratio with a verdict. Highest value, zero new data, and the edge case
   at 1.1x proves it discriminates.
3. **R3**, conductor material trade. Best showcase of what the element data uniquely buys.
4. **R4**, write the `ea` warning into the docs rather than building the panel.
5. **R5**, unchanged, keep naming the gaps.

R1 and R2 are the ones worth doing first. Together they turn the fuse panel and the withstand
panel from two numbers into one answer: does the protection clear before the cable is damaged.