# Making the tool useful for analog IC designers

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

1. **C1 subthreshold swing floor** - cheapest, needs no new data, and is the number an IC designer
   recognises instantly. Chains to the existing thermal voltage panel.
2. **C2 intrinsic density versus temperature** - uses `bandgap`, and the doubling intervals (9.25 K
   for Si, 15.28 K for Ge) answer the hot-corner question directly. Ratios only, with the Varshni
   caveat stated.
3. **C3 weak-inversion g_m/I_D** - needs `n` as an input, which is legitimate rather than a dodge.
4. **The Si mobility cross-check** as a regression test rather than a panel, since it validates
   stored data rather than computing anything.