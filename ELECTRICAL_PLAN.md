# Making the tool useful for electrical engineers

Scope: the 36 electrical panels already in `periodic-table.html` (wire resistance and
heating, AWG ampacity, PCB trace, skin depth, three-phase power, power factor
correction, current sense shunt, ADC resolution, transformer ratio, capacitor energy
and pulse, MOSFET switching, Schmitt trigger, NTC, 555 astable, strain gauge bridge,
voltage divider, zener shunt, I2C pull-up, smoothing capacitor, LC resonance, buck and
boost converters, LED resistor, battery runtime, battery pack builder, resistor colour
code, fuse sizing, logic level shifter, op-amp gain, RC filter, 4-20 mA loop, motor
torque, heat sink, DC cable voltage drop, galvanic couple, unit converter).

Three findings from reading the code, in order of how much they matter.

---

## Finding 1 - Only one electrical panel gives a verdict - ITEMS 1-5 SHIPPED

The next round of recommendations, for the work this plan left open, is in
`ELECTRICAL_GAP.md`.

At the time of writing `verdictCache` held exactly four keys (`beam`, `buck`, `pv`,
`wire`); of the electrical panels only `wireReport` emitted a PASS / marginal / FAIL
badge. It now holds seventeen keys at load: thirteen electrical panels (wire, trace, LED,
I2C, shunt, transformer, MOSFET, fuse, conductor voltage drop, fault current, battery
discharge rate, cable short-circuit withstand and earthing loop) plus four mechanical ones
(beam bending, column buckling, pressure vessel wall and bolt preload), and design sheet
capture covers the
same set.
The capacitor key only appears once the panel is in check mode, since sizing mode has no
verdict to register.
The list is derived from `verdictCache` rather than hand-kept, so adding a panel needs no
second edit.

The fuse panel was the clearest case. It computed the inrush energy as
`i2t = inrush*inrush*dur` and then said only that the fuse "should absorb it; verify
against the manufacturer curve" - it had the number but no data to compare it with, so
the engineer was sent away to a datasheet. The shipped fix derives the melting integral
rather than tabulating fuse data, because a table of manufacturer I²t figures would be
unsourced: `K = rho*(cp*dT + Lf)/rho_e` for a copper element at an assumed 600 A/mm²
gives `3.204e17`, so a 7.5 A slow-blow element is 150.2 A²s (50.1 fast-acting, since a
slow-blow has roughly three times the thermal mass). The panel states plainly that this
is an order-of-magnitude estimate and that the manufacturer curve governs.

Verdict set for the electrical panels. All six items are shipped; see `ELECTRICAL_NEXT.md` for the order of attack and what each one settled on.

1. DONE. **Fuse sizing** - the chosen standard rating against the 125% continuous bar
   after the ambient derate, plus an inrush I²t verdict and the minimum rating that
   keeps the pulse inside the 25% repetitive-pulse rule.
2. DONE. **PCB trace** - ampacity versus the requested current, with reverse sizing to
   a required width in mils for a given current, copper weight and rise.
3. DONE. **Current sense shunt** - dissipation against the standard resistor-watt list
   at the panel's own double-rating bar, recommending a part rating.
4. DONE. **MOSFET switching** - total loss against a package still-air limit, splitting
   conduction, switching and gate drive, naming the remedy when it is marginal.
5. DONE. **Transformer** - flux density `B = V/(4.44 f N A)` against the 1.5 T
   silicon-steel ceiling, with the minimum primary turns for that ceiling. This replaced
   the originally proposed "apparent power versus the core" check, which the panel does
   not compute; flux density is the limit that actually decides whether a winding is
   usable, and it reverse-sizes to turns.
6. OPEN. **ADC resolution, LED resistor, zener shunt, I2C pull-up, smoothing capacitor,
   battery runtime** - each has a natural pass bar already implicit in its maths.

Every verdict must name the origin of its limit and reverse-size from terms the panel
already computes, exactly as `beamReport` and `wireReport` do.

---

## Finding 2 - DONE. The ampacity rule had the wrong physical dependence

The rule was:

```js
function awgAmpacity(el, A_mm2){ return Math.round(A_mm2 * 5.7 * (CU_RES / el.res)); }
```

It held current density fixed at 5.7 A/mm2 for copper and rescaled by resistivity.
Heating goes as I²R and cooling as surface area, so the allowable current tracks
diameter to roughly the 1.5 power rather than to area, and falls as 1/sqrt(ρ) rather
than 1/ρ. Rescaling by resistivity alone penalised aluminium far too hard.

### What shipped

The heat balance per unit length, ohmic heating against convective cooling:

    I²ρ/A = h·π·d·ΔT,  with A = πd²/4
    I = π·sqrt(h·ΔT/(4ρ))·d^1.5          (d in metres)

h is not fitted to a curve. It is implied by a single anchor, AWG 12 copper at a 60 C
rating in a 30 C ambient carrying the tabulated 20 A, which gives
h = 10.4989 W/m2K - a plausible still-air value. The anchor is pinned in a test, and
the constant `AMP_H` is that number, so nothing else is tuned to it.

Insulation rating and ambient now enter only through the allowable rise
ΔT = rating - ambient. The old code applied a 1.15/1.30 rating factor **and** a separate
linear ambient derate, which double-counted and used factors that are not physical; both
are gone. Bundling stays an explicit empirical allowance and is labelled as one.

### Measured error, and a correction to the earlier claim

The table below in this document originally compared the old rule against an "app"
column that was itself the old rule rounded, so its error figures were circular. They
have been replaced with the commonly tabulated copper figures at 60 C in a 30 C ambient:

| AWG | diameter | tabulated (Cu) | old 5.7 A/mm2 | new d^1.5 fit | new error |
|----:|--------:|---------------:|--------------:|--------------:|----------:|
|  8 | 3.264 mm | 40 A | 47.68 A | 40.10 A | +0.3% |
| 10 | 2.588 mm | 30 A | 29.99 A | 28.32 A | -5.6% |
| 12 | 2.053 mm | 20 A | 18.86 A | 20.00 A |  0.0% |
| 14 | 1.628 mm | 15 A | 11.86 A | 14.12 A | -5.8% |

Mean absolute error: old 11.5%, new 2.9%.

Honest caveats, stated rather than hidden:

- AWG 16 and 20 have no building-wire table figure below 14 AWG, so 9.97 A and 4.97 A
  are extrapolation from the same fit, and they sit above the chassis-wiring rule of
  thumb (7.5 A and 3.0 A). The fit is least trustworthy at small gauges.
- Aluminium is unverified here. The model gives 11.25, 15.92, 22.55 and 31.93 A for
  AWG 14, 12, 10 and 8; a linear resistivity rescaling would have given 12.7 A for
  AWG 12 instead of 15.9 A. Which is right needs a real table.
- Both panels still tell the user to consult the NEC/IEC tables. These are reference
  estimates, not code compliance figures, and the hint now says the number came from a
  fit rather than from a table.

---

## Finding 3 - Whole categories of electrical work are missing

Confirmed absent from the file (zero matches each):

- **Protection and coordination**: short-circuit and fault current, prospective current,
  X/R, trip curves, relay coordination, selectivity, let-through, arc flash, GFCI/RCD,
  touch voltage.
- **Earthing and bonding**: earthing, grounding, ground loop, equipotential, lightning
  protection, surge protective devices.
- **Insulation and isolation**: dielectric strength, breakdown voltage, kV/mm, creepage
  and clearance, insulation resistance, megger, dielectric withstand (hipot), galvanic
  isolation, optocouplers.
- **Power quality**: harmonics and THD as a panel (the three THD matches are the
  variable `depthD`, not power quality).
- **Signal integrity**: transmission line, characteristic impedance, impedance control,
  differential pairs, termination, decoupling, slew rate.
- **Power conversion detail**: dead time, snubber, charge pump, SMPS, LDO, bridge
  rectifier, transformer core loss, no-load loss, voltage regulation.
- **Machines and drives**: VFD, star-delta, soft start, servo sizing, IE efficiency
  class (one IE3 mention, no IE4).
- **Installation**: busbar, conduit fill, cable tray, connector current rating, terminal
  torque.
- **Generation and storage**: solar and PV, Peukert as a computed effect (one prose
  mention), C-rate as a computed limit (one prose mention).

Highest value first, because each is a calculation an engineer runs repeatedly and
currently runs elsewhere:

1. **Fault current and protective device coordination** - the calculation behind every
   safety decision in the panel, and the one place where a wrong number is dangerous.
2. **Insulation coordination**: creepage and clearance versus working voltage and
   pollution degree, plus dielectric withstand.
3. **Earthing and ground loop** analysis, including touch voltage.
4. **Signal integrity**: characteristic impedance, termination and rise-time budget.
5. **Harmonics and THD** from nonlinear loads, feeding the existing power factor panel.
6. **Transformer losses**: core loss, copper loss, regulation, inrush.
7. **Drive starting methods**: star-delta, soft start, and the inrush they avoid, which
   the fuse panel already computes an I²t for.

---

## Finding 4 - Electrical panels ignore the units mode

Measured: 23 of the 87 report functions consult the units mode, and they are almost all
mechanical - beam, buckling, torsion, bolt, spring, gear, vessel, pipe, pump, orifice,
weir, water hammer, critical speed, heat sink, transient and part cost, plus `skinReport`,
`acReport` and `motReport`. So the electrical half is thin rather than absent: US-mode
users get no imperial companions on voltage drop, cable size, shunt dissipation or
transformer ratings, while `cdropReport` already carries kcmil and `insReport` already
carries R-value and Btu/h.

Recommended: add imperial companions in parentheses after the SI value on the panels
where US practice differs in kind rather than scale - conductor size in kcmil and AWG
side by side, cable drop in percent and volts, shunt dissipation in watts, transformer
rating in kVA. Keep SI mode free of imperial noise, as the existing suites enforce.

Also worth adding: imperial literals in free-text search. Fraction literals ("3/4 in")
are still not parsed, but the unit spellings themselves are now covered: `k`, `y`,
`lb/in3`, `deg F`, `deg F` written across two tokens and the spelled-out degree forms all
reach the converter, and each bound of a range carries its own unit.

---

## Finding 5 - No persistence and no chaining for electrical work

`tools` now holds 400 keys. This finding is fixed: the state persists across reloads and
panels chain into each other. The two consequences it had were specific to electrical
work:

- A voltage divider, shunt, ADC and amplifier chain has to be rebuilt by hand after
  every reload, because each stage's output is the next stage's input.
- The design sheet used to capture only beam, buckling, vessel and wire. That half is
  now fixed: capture covers seventeen panels including fuse, trace, shunt, MOSFET,
  transformer, I2C pull-up, LED resistor, capacitor ripple and battery rate, so an
  electrical calculation can be
  handed on.

Also DONE: `tools` persists under its own localStorage key (`ptTools`) with the same
validation the inputs use, so a reload no longer resets the calculators, and dependent
panels chain into one another - a pack voltage feeds the converter input, a required
AWG gauge feeds the ampacity panel, a shunt sense voltage feeds the ADC reference.

Worth recording here because it is the same class of bug: six electrical panels had no
`tools` defaults at all and opened on their guard message with the inputs rendering the
literal string `undefined`. LC resonance, buck converter, power factor correction,
current sense shunt, ADC resolution and DC cable voltage drop were silently dead. They
are fixed, and a test now requires every numeric input to arrive pre-filled - a panel
whose output is a guard message is not a pass, and "not empty" is too weak a test.

---

## Suggested order of attack

The concrete recommendation, with worked examples checked by hand, is in
`ELECTRICAL_NEXT.md`. It covers the open items 4 to 6 and adds two items this plan did
not name: a shared standard-size picker across the five panels that each hand-roll one,
and an explicit refusal to extrapolate the adiabatic melt model across fault currents.

1. DONE. Verdicts on fuse, PCB trace, shunt, MOSFET and transformer, with a derived
   adiabatic melting I²t for the fuse inrush check, and design sheet capture extended
   from four mechanical panels to nine.
2. DONE. Ampacity now comes from the heat balance I = pi*sqrt(h*dT/(4*rho))*d^1.5,
   anchored on AWG 12 copper at 20 A with h pinned in a test; insulation rating and
   ambient act through the allowable rise alone, and bundling is an explicit allowance.
3. DONE. Calculator state now persists under its own storage key and dependent panels
   chain into one another; design sheet capture covers seventeen panels.
4. Fault current and coordination, then insulation coordination, then earthing.
5. Signal integrity, harmonics, transformer losses, drive starting methods.
6. Imperial companions across the electrical panels and imperial literals in search.