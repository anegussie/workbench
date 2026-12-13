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