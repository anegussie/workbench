# Making the tool useful for analog engineers

`ELECTRICAL_GAP.md` and `ELECTRICAL_MATERIAL.md` cover the installation engineer, and
`ELECTRONICS.md` covers the component and semiconductor engineer. This document is a third
audience. An analog engineer's questions are about noise floors, drift and signal integrity:
what the smallest signal you can resolve is, and what moves it.

Every figure below was checked against the element data or against the constants the file
already defines before being written here. The strongest recommendations need no new data at
all, because `KB` and `QE` are already constants in the file.

## R1. Johnson-Nyquist noise, derived from `KB` - SHIPPED

This is the strongest candidate and the clearest gap, because the file already asserts the
effect without ever computing it. The op-amp panel says:

```
Keep both resistors in the 1k-100k range: higher values add Johnson noise and bias-current
offset, lower ones load the previous stage.
```

That advice is right but unquantified, so an engineer cannot tell whether 100k costs them a bit
or a decade. Johnson noise needs nothing but `KB`, which is already defined:

```
e_n = sqrt(4 kB T R)   V per sqrt(Hz)
```

The independent anchor is the textbook figure everyone quotes: 1 k ohm at 290 K gives
4.00 nV/sqrt(Hz), and the formula reproduces 4.00 exactly. Checking the range the op-amp hint
actually recommends, at 298.15 K:

| R | e_n (nV/sqrt(Hz)) | over 1 kHz | over 20 kHz | over 1 MHz |
|---|---|---|---|---|
| 100 ohm | 1.28 | 0.04 uV | 0.18 uV | 1.28 uV |
| 1 k | 4.06 | 0.13 uV | 0.57 uV | 4.06 uV |
| 10 k | 12.8 | 0.41 uV | 1.81 uV | 12.8 uV |
| 100 k | 40.6 | 1.28 uV | 5.74 uV | 40.6 uV |

That table converts the op-amp's qualitative advice into a number: going from 1k to 100k costs
10x the noise density, and integrated over 1 MHz it is 40.6 uV rms, which settles the
"1k-100k range" recommendation instead of leaving it as folklore.

Recommendation: a noise panel taking resistance and bandwidth, reporting density and integrated
rms, with the 4.00 nV/sqrt(Hz) anchor stated so the result is checkable. Derive it from `KB`
rather than quoting a constant, the same derive-don't-quote move already applied to `LORENTZ`,
`insulK` and the fuse melt constants.

As shipped, the panel is "Johnson noise floor": resistance, bandwidth and temperature with a K/C/F
selector, defaulting to 10k, 20 kHz and 25 C. It reports density in nV per sqrt(Hz) and integrated
rms in uV (switching to nV below 1 uV), prints the anchor line itself, and ties the result back to
the op-amp gain panel's 1k-100k advice. Resistance renders with a thousands separator rather than
`fmtOhm`, which would have shown 10,000 as "10000.000 ohm".

## R2. Thermal voltage, and why 60 mV per decade is not a magic number - SHIPPED

`VT = kB T / QE` is derivable from constants the file already holds, and it is the single most
load-bearing number in analog design:

```
VT(298.15 K) = 25.69 mV
VT(300 K)    = 25.85 mV
```

Three consequences follow from it directly, which is what makes this worth shipping rather than
just printing a constant:

- Transconductance is `gm = IC / VT`, so 1 mA gives 38.9 mS. Gain per stage follows without
  any new data.
- The subthreshold slope is `ln(10) x VT` = 59.2 mV per decade at 298.15 K. This is where the
  ubiquitous "60 mV/decade" comes from, and it explains why it is a consequence of temperature
  rather than a device parameter. It also sets the floor on how low a MOSFET can turn on.
- The drift coefficient is `dVT/dT = kB / e` = 86.17 uV/K, and this is verifiable from the file
  itself: the constants table already prints the Boltzmann constant as
  `1.380649e-23 J/K = 8.617333e-5 eV/K`. So the same number appears twice in independent
  units, which is a real consistency check rather than a transcription.

Recommendation: report `VT` at the entered temperature with `gm`, the subthreshold slope and
86.17 uV/K alongside it, and name what each is used for.

As shipped, the panel is "Thermal voltage and transconductance": temperature with a K/C/F
selector and a bias current in amperes. It prints `VT`, the subthreshold slope with an explicit
note that the familiar "60 mV/decade" is a consequence of temperature rather than a device
parameter, the drift coefficient, and `gm` whenever a positive current is given. A non-positive
current omits the `gm` line instead of printing a negative transconductance.

## R3. Shot noise and kTC noise, from `QE` - SHIPPED

Shot noise is the other fundamental floor an analog engineer meets, and it needs only `QE`:

```
i_n = sqrt(2 q I B)   A rms
```

At 1 mA over 1 MHz that is 17.9 nA rms, and 1 µA over the same bandwidth is 0.57 nA rms. Shot
noise scales as sqrt(I) while Johnson noise does not depend on current at all, and the two
floors are equal where `R^2 x 2qIB = 4kTR`, that is at `I = 2 kB T / (q R)`. At 298.15 K over
1 MHz that is 51.4 uA for 1k, 5.1 uA for 10k and 0.51 uA for 100k, so above those currents
shot noise dominates and below them resistance dominates. That crossover is the useful thing to
say, because it tells an engineer which floor to attack.

Sampled systems have a floor that catches people out, because it depends on neither R nor I:

```
v_n = sqrt(kB T / C)   V rms
```

A 1 pF sampling capacitor at 298.15 K holds 64.2 uV rms, which sets a hard limit on any
switched-capacitor or sample-and-hold stage regardless of how quiet the amplifier is. 1 nF
holds 2.03 uV and 1 uF holds 0.06 uV. This is worth stating plainly, since it is the noise
people forget: it is set by charge, not by resistance.

**Shipped** as a "Shot and kTC noise floors" panel (`snI`, `snB`, `snC`/`snCUnit`, `snT`/`snTUnit`),
giving both floors plus the crossover. Verified at 298.15 K over 1 MHz: 17.90 nA rms at 1 mA,
0.57 nA rms at 1 uA, 64.16 uV on 1 pF, 2.03 uV on 1 nF, and a crossover of 51.39 uA / 5.14 uA /
0.51 uA for 1k / 10k / 100k. The crossover reads the Johnson panel's resistance, so changing that
panel refreshes this one; that coupling is regression-tested, because a stale crossover would
silently mislead.

## R4. Close the ADC panel's own claim with a number - SHIPPED

The ADC panel already computes ideal SNR as `6.02 N + 1.76` and then warns that "real converters
fall short of the ideal - noise, jitter and reference drift eat the last few bits". That warning
is exactly the kind of statement this file should not leave unquantified, because R1 already
supplies the missing term. Combining the two gives effective bits:

For a 16-bit converter on a 1 V reference with a 10k source over 1 MHz, taking the signal as a
full-scale sine (rms Vref/(2 sqrt(2)) = 0.3536 V) against 12.8 uV rms of Johnson noise:

```
SNR = 88.8 dB   ->   ENOB = (88.8 - 1.76) / 6.02 = 14.46 bits
```

So thermal noise alone costs about 1.5 of the 16 bits, and the noise sits only 1.5 dB below one
LSB. That is the concrete answer to "how many bits can I really get", and it links two panels
that currently do not talk to each other. Jitter and reference drift are still absent, so this
should be labelled as the thermal floor only, in the spirit of the MOSFET panel's "representative
figures for sizing triage, not datasheet maxima".

**Shipped** inside the existing ADC panel via `adcRs` and `adcBw`. The temperature still comes
from the Johnson panel's `jnT`, so changing it there refreshes this panel too. Verified:
1 V / 16-bit / 10k / 1 MHz gives 12.83 uV rms, 88.8 dB, ENOB 14.46 bits and a stated cost of
1.54 bits. Two branches are regression-tested:

- when ENOB exceeds the nominal bit count (3.3 V / 12-bit gives ENOB 16.18) the panel says
  quantization is the limit rather than printing a negative "cost" of bits,
- the hint labels the figure as the thermal floor only and still says jitter is ignored.

## R5. `tc` is thermal conductivity, not temperature coefficient - PARTIAL

A naming trap worth a warning, because an analog engineer reaches for it first. The file's `tc`
field is thermal conductivity in W/m K: copper's `tc` is 401. There is no temperature coefficient
of resistance anywhere in the data. Someone asking "what is copper's tempco" and finding `tc = 401`
gets a number that is wrong by orders of magnitude and plausible-looking, which is the worst
combination.

Recommendation: state the absence explicitly wherever `tc` appears, and do not build any drift
calculation on it.

**Partially shipped.** The dossier's thermal conductivity row now reads "401.0 W/m K - thermal
conductivity, not a resistance tempco; this data set carries no TCR", and the caveat survives the
US unit switch where the value renders as BTU/h ft F. `tc` also appears in the summary block, the
comparison tables and the thermal/sound table, which are left bare, so the caveat currently covers
only the dossier row. Widening it to those tables is the remaining work. Regression-tested,
including that the unit is not printed twice. Resistor drift, offset drift and reference drift cannot be sourced from this
data file, so those panels should not be attempted until a real TCR source exists.

## R6. Do NOT derive a compound-semiconductor bandgap, and do NOT use `ea`

Carried forward from `ELECTRONICS.md` R3, but sharper for this audience.

The `bandgap` field covers only 11 elements: C 5.5, Si 1.12, Ge 0.66, Se 1.23, Sn 1.11, Sb 0.83,
Te 0.29, I 1.35, Pb 0.73, Po 0.94, At 1.1. Two problems for an analog engineer:

- These are elemental values only. The compounds that actually matter (GaAs, GaN, SiC, InGaAs)
  are absent entirely, and `Ga` and `As` carry no bandgap at all. So a GaN or SiC bandgap cannot
  be looked up or derived here.
- The list mixes semiconductors with insulators and highly unstable elements (I, At, Po), so the
  set is not a coherent materials class to rank.

The `ea` prohibition applies to Schottky contacts specifically. `ea` is the atomic electron
affinity: Si is 1.39 eV, while its solid-state electron affinity is about 4.05 eV. A Schottky
barrier is `wf` minus the solid-state affinity, so building it from `ea` overshoots by about
2.66 eV, which is the difference between an ohmic contact and a rectifying one. `wf` is usable for
metal-metal contact, but it must report the face range rather than one number: Pt spans
`wf_lo` 5.12 to `wf_hi` 5.93 and Au spans 5.10 to 5.47, so a Pt-Au pair is anywhere from -0.350 to
+0.830 eV depending on crystal face and the sign of the barrier is not determined.

## R7. What this tool cannot source for an analog engineer

Stating these prevents someone from building a panel on a guess:

- temperature coefficient of resistance, and therefore resistor and reference drift
- flicker (1/f) noise corner and its dependence on device area
- op-amp offset voltage, offset drift, bias current, GBW, CMRR and PSRR for real parts
- jitter and its contribution to converter error
- distortion figures (THD, SFDR, IM3) for real amplifiers
- compound-semiconductor bandgaps and compound thermal conductivities
- noise figures and intermodulation for real RF parts

The honest framing for anything above is the one the MOSFET panel already uses: representative
figures for triage, not datasheet values.

## Suggested order

1. DONE. **Johnson-Nyquist noise from `KB`**, with the 4.00 nV/sqrt(Hz) anchor at 1 k and 290 K stated.
   It quantifies advice the op-amp panel already gives, and needs no new data.
2. DONE. **Thermal voltage from `KB` and `QE`**, with `gm`, the 59.2 mV/decade subthreshold slope and
   the 86.17 uV/K drift coefficient, the last of which cross-checks against the constants table.
3. **Shot and kTC noise** - shipped, both floors plus the Johnson/shot crossover.
4. **Fold the Johnson figure into the ADC panel** - shipped as a thermal-floor ENOB, labelled as
   the thermal floor only with jitter still called out as ignored.
5. **Write down the `tc` warning and the `ea` prohibition.** `tc` is partly done: the dossier row
   now says it is thermal conductivity and that the data set carries no TCR. The `ea` prohibition
   is still open, and widening the `tc` caveat beyond the dossier row remains.
6. **Leave R7 unsourced** rather than estimating it.

The remaining open items are R6 (temperature coefficient of resistance) and R7 (op-amp offset,
drift, bias, GBW, CMRR), both of which need external data. They should stay open rather than be
estimated, because a plausible-looking wrong number is worse than an absent one.
---

# Round 2: what is still missing for an analog engineer

R1-R4 shipped and R5 is partial. A1 through A6 below have since been implemented in
`periodic-table.html` and locked down by regression suites: aperture jitter and oversampling in the
ADC panel, feedback noise in the op-amp panel, cascade factors in the RC panel, a bandgap reference
panel, and a rise-time-to-bandwidth panel. The panels below close claims the file already makes but
never quantifies, and each one chains two panels together. Every figure was recomputed before being
written here; the numbers quoted are the ones the formulas actually produce.

## A1. Aperture jitter, closing the ADC panel's own caveat - STRONGEST

The ADC panel now computes a thermal-floor ENOB and then says, honestly:

```
...and still ignores jitter and reference drift, so real converters fall further short than this
number says.
```

That caveat is now the last unquantified claim in the panel, and jitter is the one that binds
first in any fast converter. The limit is fully derivable with no new data:

```
SNR_jitter = -20 log10(2 pi f_in t_j)
```

| f_in | t_j | SNR | ENOB | verdict against the 88.8 dB thermal floor |
|---|---|---|---|---|
| 1 MHz | 1 ps | 104.0 dB | 16.99 | not binding |
| 1 MHz | 10 ps | 84.0 dB | 13.67 | binding |
| 10 MHz | 1 ps | 84.0 dB | 13.67 | binding |

The useful output is the comparison, not either number alone: at 1 MHz and 1 ps the converter is
thermal-limited, and at 10 MHz the same part is jitter-limited. That is the single fact an analog
engineer needs, and the file currently asserts it without computing it. Note the 1 MHz/10 ps and
10 MHz/1 ps rows coincide at 84.0 dB, which is a free cross-check that the formula is right, since
the product f x t_j is what matters.

Recommendation: add a jitter field to the ADC panel, report the jitter-limited ENOB, and say which
of the two floors binds. Keep the existing wording that quantization and reference drift are still
ignored, since neither is derivable here.

## A2. Op-amp feedback noise, closing the "keep them in the 1k-100k range" advice

The op-amp panel tells the reader to keep R1 and R2 in the 1k-100k range because "higher values add
Johnson noise and bias-current offset" - and now that Johnson noise is computed in its own panel,
that advice can carry a number. The feedback network's noise density is

```
density = sqrt(4 kB T (R1 || R2)),  output density = density x noise gain,  noise gain = 1 + R2/R1
```

| R1 | R2 | R1 \|\| R2 | source density | noise gain | output density | over 20 kHz |
|---|---|---|---|---|---|---|
| 1k | 1k | 500 | 2.87 nV/sqrt(Hz) | 2 | 5.74 nV/sqrt(Hz) | 0.81 uV |
| 10k | 100k | 9.09k | 12.23 nV/sqrt(Hz) | 11 | 134.6 nV/sqrt(Hz) | 19.0 uV |
| 100k | 1M | 90.9k | 38.69 nV/sqrt(Hz) | 11 | 425.6 nV/sqrt(Hz) | 60.2 uV |

The 1k/1k row is an independent check: a unity-gain inverter with R1 = R2 = R must give
sqrt(4 kB T x 2R), and 5.7386 nV/sqrt(Hz) matches both routes exactly.

This is worth doing for a second reason beyond the number. Noise gain is 1 + R2/R1 in both
topologies, so an inverting stage with gain -10 has a noise gain of 11, not 10. That asymmetry
between signal gain and noise gain is exactly the kind of thing the file's own prose gets right
and a reader gets wrong. The bias-current half of the advice stays unquantified, since the data set
carries no input bias current.

## A3. Cascaded RC stages, which the single-pole panel hides

The RC filter panel computes one corner and one gain/phase point. Real filters cascade, and two
identical stages do not put the -3 dB point where the first stage says. For two buffered stages the
corner moves by sqrt(sqrt(2) - 1) = 0.6436; for two stages that load each other, solving
(1 - x^2)^2 + 9x^2 = 2 gives x = 0.3742. So the corner is 64% or 37% of the single-stage figure.

Both factors are pure algebra from the panel's own inputs, with no new data. This is a good
recommendation because the failure mode is silent: an engineer who cascades two "1 kHz" stages and
measures 370 Hz has not made an arithmetic error, and the panel as written would not have told them.

## A4. Bandgap reference, using `bandgap` data the file already carries

The data set has `bandgap` for 11 elements and the file already renders it, but no calculator uses
it. Silicon's 1.12 eV gives Eg/q = 1.12 V, which is the scale every bandgap reference is built
around, and the PTAT term follows from `KB` and `QE` alone:

```
drift coefficient kB/q = 86.17 uV/K   (already cross-checked against the constants table in R2)
PTAT slope = (kB/q) ln(N)
```

| N | ln N | PTAT slope | ratio K to cancel a -2 mV/K CTAT |
|---|---|---|---|
| 4 | 1.3863 | 119.5 uV/K | 16.74 |
| 8 | 2.0794 | 179.2 uV/K | 11.16 |
| 16 | 2.7726 | 238.9 uV/K | 8.37 |

The -2 mV/K base-emitter drift and the ~0.7 V operating point are representative device figures, not
data set values, so they must be labelled that way. Everything else is derivable. The honest output
is Eg/q for the selected semiconductor plus the PTAT slope, and a note that the reference nulls the
drift at the temperature where Vbe plus K x delta-Vbe lands near Eg/q.

## A5. Oversampling, which the ADC panel can now afford

With the thermal floor computed, the ADC panel can also answer the cheapest accuracy question there
is. For white noise, every doubling of the sample rate buys half a bit: OSR 2 gives +0.50 bits, 4
gives +1.00, 8 gives +1.50, 16 gives +2.00. This costs nothing to compute and pairs naturally with
the thermal-floor ENOB, since oversampling only helps while the quantization floor dominates - which
is precisely the branch the panel already detects.

## A6. Rise time to bandwidth, a link the file never draws

`0.35 / tr` appears nowhere in the file, although rise time is computed in three panels (I2C pull-ups,
level shifters, MOSFET gate drive). The relation is one line:

| tr | bandwidth |
|---|---|
| 1 ns | 350 MHz |
| 10 ns | 35.0 MHz |
| 100 ns | 3.5 MHz |

Worth adding because it converts a timing figure the file already produces into a bandwidth figure,
and connects to the RC corner panel and the skin-depth panel.

## Still open, and worth leaving open

R6 (temperature coefficient of resistance) and R7 (op-amp offset, drift, bias, GBW, CMRR) need
external data and should stay unsourced. A plausible-looking wrong number is worse than an absent
one. The `ea` prohibition from `ELECTRONICS.md` R3 is also still open.

## Suggested order for round 2

1. **A1 aperture jitter** - closes the last unquantified claim in the ADC panel, no new data, and
   the f x t_j coincidence at 84.0 dB is a free correctness check.
2. **A2 op-amp feedback noise** - closes the op-amp panel's own advice, with the unity-gain check
   confirming the formula.
3. **A3 cascaded RC** - pure algebra, and the silent failure mode makes it worth the code.
4. **A4 bandgap reference** - the only recommendation that spends `bandgap` data, with the device
   figures labelled as representative.
5. **A5 oversampling** and **A6 rise time to bandwidth** - both cheap, both chain to existing panels.

# Round 3: what an analog engineer would reach for next

All of A1-A6 are now implemented, so this round looks past them. Three recommendations survive the
bar the previous rounds set: each one is derivable from data the file already carries, each one
chains two panels together, and each one answers a question an analog engineer actually asks. Every
figure below was recomputed from `data/elements_full.json` before being written.

## B1. Metal-metal contact potential, the one `wf` panel `ELECTRONICS.md` endorsed

Work function is carried for 63 elements, and the file uses it in exactly two derived properties
(photoemission threshold, thermionic emission at 1000 K) plus a trend table. No calculator reads it.
`ELECTRONICS.md` R3 already rules out the Schottky-barrier form and explicitly blesses the narrower
one:

```
contact potential = wf(A) - wf(B)   in eV, which divided by the electron charge is volts
```

The important detail is that the file carries `wf_lo` and `wf_hi` face ranges, so the honest output
is a band and not a nominal figure. Recomputed from the data:

| pair | nominal | face band | sign determined? |
|---|---|---|---|
| Au-Al | +1.125 V | +0.840 to +1.410 | yes |
| Cu-Al | +0.655 V | +0.270 to +1.040 | yes |
| Sn-Pb | +0.170 V | +0.170 to +0.170 | yes, zero-width faces |
| Pt-Au | +0.240 V | -0.350 to +0.830 | **no, straddles zero** |
| Ag-Cu | -0.315 V | -0.840 to +0.210 | **no** |
| Cu-W | +0.380 V | -0.020 to +0.780 | **no** |

The band is `[wf_lo(A) - wf_hi(B), wf_hi(A) - wf_lo(B)]`, which is the worst case over both faces of
each metal, and it is much wider than the nominal figure suggests: Pt-Au looks like a clean +0.240 V
until the faces are taken into account and the sign becomes undetermined. Three of the six pairs
above straddle zero, so a panel that prints only the nominal number would be wrong about the sign for
half of them. That is the whole reason this panel is worth building carefully rather than quickly.

Two cases need explicit handling rather than arithmetic. An identical pair (Au-Au) gives nominal
0.000 V but a face band of -0.370 to +0.370, so it must be special-cased as "no contact potential
between identical metals" instead of reporting a straddling band. And a pair whose band straddles
zero must be told that crystal face and surface contamination decide the polarity, which is exactly
the caveat `ELECTRONICS.md` already writes down. This panel would be the first place the file uses
`wf_lo`/`wf_hi` anywhere.

## B2. ADC acquisition time, which the two panels can now chain

The ADC panel knows the resolution and the RC panel knows R and C, and nothing currently connects
them, yet the connection is the question every analog engineer driving an ADC through a filter asks.
An RC step settles as e^(-t/RC), and landing within half an LSB of full scale needs

```
t >= (N + 1) ln 2 x RC
```

| N | time constants | at the panels' defaults (RC = 1 ms) |
|---|---|---|
| 8 | 6.24 | 6.24 ms |
| 10 | 7.62 | 7.62 ms |
| 12 | 9.01 | 9.01 ms |
| 16 | 11.78 | 11.78 ms |

Nothing new is needed: `tools.adcBits` defaults to 12, and `tools.rcR` 10 k with `tools.rcC` 100 nF
gives RC = 1 ms, so the default pair already yields the 9.01 ms figure. That combination is itself a
useful finding, because 9 ms is far too slow for a converter sampling at microsecond rates, and the
panel would say so instead of leaving the reader to multiply it out. The formula is pure algebra with
no device data, and it inherits the same caveats the RC panel already states about single-pole
response.

## B3. The nearest real capacitor, which turns the exact corner into a buildable one

The RC panel solves for an exact capacitance, but capacitors come in E12, and the file already
builds that series (`E12_M`, `E12_CAPS`, `pickStd`) for three other panels. Reusing it here is cheap
and closes a gap between the answer the panel gives and the part an engineer can buy:

| R | target corner | exact C | nearest E12 | resulting corner |
|---|---|---|---|---|
| 10k | 1 kHz | 15.92 nF | 15 nF | 1061 Hz (+6.1%) |
| 4.7k | 100 Hz | 338.6 nF | 330 nF | 102.6 Hz (+2.6%) |

The useful part is the bound rather than the individual cases. The widest gap in the E12 series is
12 to 15, whose geometric mean sits 11.8% from either end, so rounding to a standard value can move
the corner by at most about 12%, and never more. Stating that ceiling is more valuable to a designer
than any single example, because it tells them how much tolerance they can get away with.

## What should stay open

R6 (resistance temperature coefficient) and R7 (op-amp offset, drift, bias current, GBW, CMRR) need
external data and should remain unsourced, as `ANALOG.md` and `RECOMMENDATIONS.md` both already say.
The `ea` prohibition from `ELECTRONICS.md` R3 should also stay: `ea` is atomic electron affinity, not
the solid-state one, and using it for a barrier height is off by a factor of three. Silicon's entry is
1.39 eV against a solid-state affinity near 4.05 eV, so the new bandgap panel must keep reading
`bandgap` and never `ea`.

## Suggested order for round 3

All three are now implemented, built in this order.

1. **B2 ADC acquisition time** - cheapest of the three, needs no new data at all, and the default
   inputs already produce the 9.01 ms result that makes the point.
2. **B3 nearest E12 capacitor** - reuses existing helpers, and the 12% ceiling is the real payload.
3. **B1 contact potential** - the most work and the most data risk, since three of six pairs have
   undetermined sign. Built last, reporting bands rather than nominals.

Two notes from building them. B2 reads `tools.rcR` and `tools.rcC`, so the acquisition figure and the
RC corner can no longer drift apart, which is the whole point of chaining the panels; it also needed
a capacitance formatter, since printing 100 nF as `100000.0 pF` is correct and unreadable. And B1
first printed the face band as magnitudes, which made Pt/Au read "0.350 to 0.830 V" while claiming
the band straddles zero - self-contradictory, and now caught by a regression test that asserts the
band is signed.

