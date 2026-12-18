# IC Design Workbench

Open **IC Design** in `periodic-table.html#t=ic` or its standalone build. The workspace opens on the **IC Block Dashboard** and organizes 15 tools across five engineering workflows (**Overview**, **Devices**, **Analog Blocks**, **Digital & Physical**, **Mixed-Signal & Export**). All computation runs locally.

## Workbench capabilities (Phases 1–6)

- **Projects & Block Dashboard**: Save multiple IC blocks and revisions locally (`New block`, `+ SKY130 OTA`, `New rev`, `Delete`). The dashboard summarizes worst-case PVT sign-off checks across `TT`, `FF`, `SS`, `FS`, and `SF` corners; click any row to open its tool.
- **PVT Corner Matrix**: Evaluates OTA gain, GBW, phase margin, quiescent power, MOSFET $I_D$, and mirror ratio error across configurable supply ($\pm\%$), process ($\Delta V_{th}, \mu$), and temperature ($T_{\min}\text{–}T_{\max}$) corners.
- **All-Region EKV & PDK $g_m/I_D$ LUT**: Switch between **Square-law**, **All-region EKV** (continuous weak/moderate/strong inversion with slope factor $n$ and velocity saturation $E_{\text{crit}}$), and **PDK $g_m/I_D$ LUT** (includes an illustrative SKY130 180 nm table and JSON/CSV import).
- **Mismatch & Noise**: Pelgrom $\sigma(V_{th})$ and $\sigma(\Delta\beta/\beta)$ for $3\sigma$ diff-pair offset and mirror ratio yield, plus thermal + $1/f$ flicker noise PSD plot, corner frequency $f_c$, and integrated RMS noise.
- **OTA Designer**: Two-stage Miller, Folded-Cascode and Telescopic topologies with dominant/non-dominant poles, nulling resistor zero, one-click **Auto-size $C_C$ & $R_Z$ (60° PM)**, slew rate, offset, noise, and interactive Bode magnitude/phase SVG plot.
- **Layout capacitance**: New amplifiers count the junction and wiring capacitance of every transistor, in the estimate and in every simulation file (`CwM...` lines). Wiring comes from the matched pair that Magic extracts on SKY130 and is used for every process. Junctions come from the SKY130 and GF180 foundry models; 65 nm and 28 nm use a generic value. It usually costs 10 to 20% of bandwidth and 5 to 15° of phase margin. Designs saved earlier keep their setting; **Include layout parasitics** in the OTA Designer changes it. This is an estimate, not an extracted layout.
- **Supply and common-mode rejection**: PSRR and CMRR at low frequency for all three OTA types, over every corner. The small-signal network of the drawn circuit and its bias branches gives the error built into matched transistors, and 3 sigma of random mismatch is added to it. Against the SKY130 and GF180 foundry models the result was at most 3 dB optimistic over 24 designs, and up to 18 dB pessimistic. Simulation files measure both without mismatch, since simulated transistors match perfectly. Ask for them as "70 dB PSRR" or "CMRR above 80 dB"; a limit at another frequency, such as "80 dB PSRR at 1 MHz", is reported as not checked. Both start at 40 dB.
- **Design from a description**: Type limits such as `SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 450 uW`. The page lists what it applied, what it did not understand, and any limit given twice with the value it used. This runs offline.
- **EM, Coupling, Repeaters & OCV**: DC electromigration density ($J$ vs $J_{\max}$), Miller coupling capacitance, optimal repeater count/spacing, and OCV-derated STA setup/hold slacks.
- **SPICE Export**: Generates runnable **ngspice / Xyce** `.cir` testbenches (`.op`, `.ac`, `.noise`, `.dc`, `.tran`) for OTA, Current Mirror, Differential Pair, Single MOSFET, and RC Interconnect.
- **LDO & Bandgap** (Phase 7): Evaluates LDO dropout, load pole, ESR zero, light/full-load phase margin, efficiency, and PSRR alongside PTAT/CTAT bandgap reference temperature coefficient, auto-zero $R_2/R_1$, and amplified $3\sigma$ offset.
- **PLL & SAR ADC** (Phase 8): Synthesizes Type-II 2nd-order charge-pump PLL loop filters ($R_p, C_1, C_2$) with Gardner stability and VCO jitter checks, plus switched-capacitor SAR ADC $kT/C$ noise, $R_{on}$ settling error, and DAC $3\sigma$ DNL/INL.

## Compare two routes

1. Choose **Interconnect**, select **SKY130 routing** and click **M1**.
2. Set temperature to 25 °C, length to 100 µm, width to 1 µm and current to 1 mA.
3. Enable the via to M2 and choose two parallel cuts. The line contributes
   12.5 Ω and the via pair adds 2.25 Ω. The predicted drop is 14.75 mV.
4. Click **Pin baseline**, change width to 2 µm and select **IR drop**.
   At 100 µm the new drop is 8.5 mV. Use the slider to inspect other lengths.
5. **CSV** exports the selected sweep and any baseline. **Export setup** saves
   the operating conditions, device inputs, routing selections, active tool,
   last valid sweep and pinned baseline as JSON. **Import setup** accepts older
   v1 files and supplies defaults for the added analog inputs. View links open
   the selected tool. Use a setup file to exchange actual inputs.

## Explore a two-device current mirror

1. Choose **Current mirror** and **NMOS**. Use 1.8 V, 25 °C, 10 µm reference
   width, 1 µm length, 100 µA reference current, a width ratio of 2 and a
   1.2 V drain bias. Start with zero output threshold shift.
2. With the example device parameters, the model predicts 203.4 µA. Pin that
   baseline. Choose **Ratio error** under **Plot result**. Sweep the output
   threshold shift from −20 to 20 mV.
3. Move the cursor to +10 mV and choose **Use point**. The output drops to
   about 190.55 µA. The Δ values compare the two operating points.
4. Switch the sweep to drain bias to see both curves. During a sweep the
   x-axis value replaces that input in both setups, so sweeping the only
   changed input makes the curves coincide. Clear the baseline when done.

The analog tools share device geometry and polarity. Current and bias labels
use magnitudes for VGS/VDS on NMOS and VSG/VSD on PMOS. Node voltages and
input common mode are measured relative to ground.

## Models and limits

- **MOSFET** uses a long-channel square law with channel modulation. **Sizing**
  estimates the gm and bias for a single stage driving a capacitive load. Transfer
  the result to MOSFET to inspect the operating point at the saturation boundary.
  The model omits subthreshold conduction and short-channel effects.
- **Current mirror** solves the diode-connected reference bias, then evaluates
  the second device with the selected width ratio and threshold shift.
  A negative compliance margin means the output device is in triode.
- **Common source** solves the intersection of the resistor load line and the
  device current curve. Gain uses the local gm and drain conductance. The
  single output pole omits internal and Miller capacitances.
- **Differential pair** assumes a matched pair at zero differential input,
  identical drain resistors and a fixed tail current above the entered
  headroom. Differential gain is twice the single-ended gain. Gain and pole
  estimates are unavailable outside the saturation and tail compliance window.
  See [MIT 6.012 on differential amplifiers](https://ocw.mit.edu/courses/6-012-microelectronic-devices-and-circuits-fall-2009/27dce54a63b9a793be542cb457d1c865_MIT6_012F09_lec20_loads.pdf).
- **CMOS power** counts rising transitions per clock and adds user-supplied
  leakage. The fanout estimate is separate from the total switched capacitance.
- **Timing** checks a single register path. Enter characterized delays for the
  intended conditions. Positive capture skew increases setup slack and reduces
  hold slack. Setup fmax alone cannot establish timing closure.
- **Interconnect** uses [SKY130 Table 91](https://skywater-pdk.readthedocs.io/en/main/rules/rcx.html#resistance-values)
  for the optional M1–M5 sheet and via resistances. The layer drawing is schematic.
  Capacitance and TCR are editable assumptions. See the
  [distributed line delay model](https://transport.ece.illinois.edu/ECE340S16-Lectures/CMOSInverter-Notes.pdf#page=30).
- **ADC noise** takes VDD as the reference and combines independent RMS terms in
  quadrature, following [Analog Devices AN-1067](https://www.analog.com/en/resources/app-notes/an-1067.html).
  Only white quantization noise receives oversampling gain in this model.
  The effective bits estimate excludes distortion.

**Model inputs** exposes editable analytical device parameters. To define a custom
stack, copy the current stack and enter five sheet values in mΩ/□ and four via
values in Ω per cut. Setup files use those units and retain the last valid inputs
locally when browser storage is available. SKY130 routing does not load any MOS
models or certify layout rules. Check estimates against the appropriate PDK,
simulator and extracted circuit before relying on them for implementation.

# Original analysis of the elemental data

An IC designer is a different reader from the board-level analog engineer `ANALOG.md` serves, and
the difference matters for what can honestly be built here. Board design needs resistors, corners
and op-amp noise. IC design needs doping profiles, oxide thickness, threshold voltage, mobility,
device matching and the 1/f noise corner, and the data set carries none of them. Confirmed by
enumerating the field list: there is no mobility, doping, oxide, Vt, Pelgrom, 1/f or latch-up key
anywhere in the 118 elements.

So the derivable set is small. Three recommendations survive that bar, plus one validation worth
doing, and everything else on an IC designer's list has to stay open rather than be faked.

Every figure below was recomputed from `data/elements_full.json` before being written, using the
file's own constants (`KB` = 1.380649e-23 J/K, `QE` = 1.602176634e-19 C).

# What the file already gives an IC designer

Worth naming, because it means the gap is narrower than it looks:

- thermal voltage and transconductance are already a panel, which is the `g_m = I_D/V_T` core of
  analog design
- Johnson, kTC and shot noise are panels, covering resistor, capacitor-reset and diode noise
- the bandgap reference panel reads `bandgap` for eleven elements and derives the PTAT slope from
  `KB` and `QE`, which is the canonical IC reference
- the metal contact potential panel now reports work function differences with face bands, which is
  the thermal-offset question at every metal contact

# C1. Subthreshold swing floor, the one canonical IC number the file can compute

This is the most recognisable quantity in analog IC design that the file can derive, and it needs no
new data at all:

```
SS = (kT / q) ln 10        minimum gate voltage per decade of drain current
```

| temperature | swing floor |
|---|---|
| 273 K | 54.17 mV/decade |
| 300 K | 59.53 mV/decade |
| 358 K | 71.03 mV/decade |
| 400 K | 79.37 mV/decade |

The 59.53 mV at 300 K is the famous "60 mV per decade" room-temperature limit that no MOSFET can beat
in subthreshold, and the table above explains why designers care: the floor degrades badly with
temperature, so a hot-corner design loses swing exactly where leakage is worst. It reads the
Johnson panel's temperature like the bandgap and thermal panels already do, and it is the same
`V_T` = kT/q (25.85 mV at 300 K) that the existing transconductance panel prints, so it chains to
that panel rather than standing alone.

The body-effect factor `1 + C_dep/C_ox` is process-dependent and must be left out rather than
assumed, since the data carries no oxide thickness or capacitance.

# C2. Intrinsic carrier density versus temperature, from the band gaps

`bandgap` is carried for eleven elements and Si and Ge are the two that matter here. The intrinsic
density scales as

```
n_i(T) proportional to T^1.5 exp(-Eg / 2kT)
```

Only the ratio needs `Eg` and `kT`, so this is fully derivable even though the absolute value is not:

| | Si, Eg = 1.12 eV | Ge, Eg = 0.66 eV |
|---|---|---|
| doubling every | 9.25 K | 15.28 K |
| 10x every | 32.99 K | 57.10 K |
| n_i(400)/n_i(300) | 346.2 | 37.4 |

This is the physics behind the rule of thumb that junction leakage roughly doubles every ten degrees,
and behind why Ge parts run cooler than Si ones: the smaller gap makes the density far more
temperature-sensitive per kelvin in absolute terms but the doubling interval is longer, which is the
comparison an IC designer actually makes when choosing a process for a hot environment.

Two caveats belong in the panel rather than in a comment. The ratio above holds `Eg` constant, which
ignores the Varshni narrowing of the gap with temperature and therefore understates the rise. And the
absolute `n_i` needs the effective densities of states `Nc` and `Nv`, which the data set does not
carry, so the panel must report ratios only and never print an absolute carriers-per-cubic-centimetre
figure.

# C3. Weak-inversion transconductance efficiency

`g_m/I_D` in weak inversion is `1/(n V_T)`, the metric analog designers actually trade against:

| body factor n | g_m/I_D |
|---|---|
| 1.0 | 38.68 V^-1 |
| 1.2 | 32.23 V^-1 |
| 1.3 | 29.76 V^-1 |
| 1.5 | 25.79 V^-1 |

Those land in the range analog design targets, so the arithmetic is sound. It chains to the existing
thermal voltage panel and needs `n` as a user input, since the body factor is process-dependent and
cannot be derived from anything in the file. That is a legitimate input rather than a dodge: it is
the one number the designer knows about their process.

# A validation worth doing rather than a panel

The file carries `res`, the electrical resistivity, and Si's entry is 2300 ohm-m, against the
textbook intrinsic value near 2200 ohm-m. That gives sigma = 4.35e-4 S/m. Taking the textbook
intrinsic `n_i` for silicon at 1.5e10 cm^-3:

```
sigma = q n_i (mu_n + mu_p)   ->   mu_n + mu_p = 1809 cm^2/Vs
```

against the textbook low-doping figure near 1880 cm^2/Vs, which is 3.8% low. That is a genuine
independent cross-check: it confirms the `res` field for Si from a quantity the file does not store.
Worth adding as a regression test, because it would catch a corrupted Si resistivity that no
existing test looks for. Note the direction of the dependency - this needs the absolute `n_i` from
outside the data set, so it is a validation of stored data, not a derived quantity the tool should
compute at runtime.

# What must stay open, and why

None of these can be built without data the file does not carry, and inventing them would be worse
than leaving them out:

- **Sheet resistance of diffused and poly resistors** - needs doping concentration and junction depth
- **Oxide capacitance and gate capacitance density** - needs oxide thickness
- **Threshold voltage** - process- and doping-specific
- **Pelgrom mismatch coefficients** - process-specific, and the whole basis of matched-pair design
- **1/f noise corner** - process-specific
- **Latch-up and snapback** - process and layout specific
- **Absolute intrinsic carrier density, and therefore carrier mobility** - needs `Nc` and `Nv`
- **Schottky barrier to silicon** - already prohibited. `ea` is atomic electron affinity (Si 1.39 eV),
  not the solid-state value near 4.05 eV, so using it would be off by a factor of three. This is the
  prohibition `ELECTRONICS.md` records, and it applies here as much as anywhere.

# Suggested order

All four are now built, in the order above. Two panels shipped rather than three, because C1 and C3
both read off `V_T` and belong together: the MOSFET subthreshold panel prints the swing floor and
`g_m/I_D` side by side, and intrinsic carrier density is separate because it needs an element rather
than a body factor.

Two things building them turned up, both worth recording because they are the kind of failure that
hides:

- **`subOut` was already taken.** The element-substitute panel owns that id and that `subReport` name,
  so reusing both shadowed its function and silently broke that panel. The new panel became `ssOut`
  and `ssReport`. Nothing in the value tests caught it; only the substitute suite noticed, because its
  output still looked plausible. A new suite now asserts statically that no element id and no top-level
  function is declared twice, across 613 ids and 268 functions, which guards the class rather than the
  instance.
- **The default temperature is 298.15 K, not 300 K**, so the panel prints 59.16 mV per decade rather
  than the 59.53 the table above quotes for exactly 300 K. Both are correct: the tests set `jnT = 300`
  and check the reference value, while the shipped default reflects 25 C.

## Live Transistor-Level IC Schematics & xschem (`.sch`) Export

- **Dedicated `Schematics` view (`#t=ic&ic=schematics`)**: Full-width interactive CMOS schematic viewer covering all 8 topologies (Two-Stage Miller OTA, Folded-Cascode OTA, PMOS Pass-FET LDO, Kuijk/Brokaw Bandgap, Type-II Charge-Pump PLL, Switched-Cap SAR ADC, Current Mirror, Differential Pair) with zoom (`80%–150%`), Virtuoso-style DC operating-point annotation toggle, live device sizing table, `Edit Sizing →` jump, and one-click SVG / `xschem` (`.sch`) / SPICE (`.cir`) export.
- **Embedded schematics & `xschem` exporter**: Live transistor-level schematics with `Download SVG ↓` also appear inside **OTA Designer**, **LDO & Bandgap**, and **PLL & SAR ADC**, and `SPICE Export` supports switching between **SPICE / ngspice (`.cir`)** and **xschem Schematic (`.sch`)**.
