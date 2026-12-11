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

At the time of writing `verdictCache` held exactly four keys (`beam`, `buck`, `pv`,
`wire`); of the 36 electrical panels only `wireReport` emitted a PASS / marginal / FAIL
badge. It now holds nine. `fsReport`, `pcbReport`, `shuntReport`, `mfReport` and
`tfReport` grade their number against a limit and reverse-size where the algebra
allows, and design sheet capture covers the same nine panels.

The fuse panel was the clearest case. It computed the inrush energy as
`i2t = inrush*inrush*dur` and then said only that the fuse "should absorb it; verify
against the manufacturer curve" - it had the number but no data to compare it with, so
the engineer was sent away to a datasheet. The shipped fix derives the melting integral
rather than tabulating fuse data, because a table of manufacturer I²t figures would be
unsourced: `K = rho*(cp*dT + Lf)/rho_e` for a copper element at an assumed 600 A/mm²
gives `3.204e17`, so a 7.5 A slow-blow element is 150.2 A²s (50.1 fast-acting, since a
slow-blow has roughly three times the thermal mass). The panel states plainly that this
is an order-of-magnitude estimate and that the manufacturer curve governs.

Verdict set for the electrical panels. Items 1-5 are shipped; item 6 is still open.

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

## Finding 2 - The ampacity rule has the wrong physical dependence

`awgAmpacity` is:

```js
function awgAmpacity(el, A_mm2){ return Math.round(A_mm2 * 5.7 * (CU_RES / el.res)); }
```

It holds current density fixed at 5.7 A/mm2 for copper and rescales by resistivity.
That is not how ampacity behaves. Heating goes as I²R, cooling goes as surface area, so
at fixed geometry the allowable current scales roughly as sqrt(1/ρ), and empirically
ampacity tracks diameter to about the 1.5 power rather than to area. Rescaling by
resistivity alone therefore penalises aluminium far too hard and understates small
gauges badly.

Measured against commonly tabulated copper values (indicative, and worth confirming
against the actual table before committing):

| AWG | diameter | app (Cu) | app (Al) | d^1.5 fit (Cu) | d^1.5 fit (Al) |
|----:|--------:|---------:|---------:|---------------:|---------------:|
| 10 | 2.588 mm | 30 A | 19 A | 28 A | 23 A |
| 12 | 2.053 mm | 19 A | 12 A | 20 A | 16 A |
| 14 | 1.628 mm | 12 A |  8 A | 14 A | 11 A |
| 16 | 1.291 mm |  7 A |  5 A | 10 A |  8 A |
| 20 | 0.812 mm |  3 A |  2 A |  5 A |  4 A |

Mean absolute error against those references: the current rule is about 27% on copper
and 38% on aluminium; a diameter-based fit anchored on one published point is about
14% and 13%.

Recommended change:
- Fit ampacity as `I = k * d^1.5 * sqrt(ρ_ref/ρ)`, anchored on a published table point
  rather than on a remembered rule of thumb, and pin the anchor in a test.
- Add the derating factors the panel currently only mentions in prose: insulation
  temperature rating, ambient, and bundling or conduit fill. There is no ampacity table
  anywhere in the file and no mention of conductor types, so every wire answer is a bare
  rule of thumb.
- Keep the hint that says to consult the NEC/IEC tables, and say in the verdict text
  whether the number came from a table or from a fit.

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

Of the 36 electrical panels, only `skinReport`, `acReport` and `motReport` consult the
units mode. Everything else prints SI only, so a US-mode user gets no imperial
companions on voltage drop, cable size, shunt dissipation or transformer ratings, while
`cdropReport` already carries kcmil and `insReport` already carries R-value and Btu/h.

Recommended: add imperial companions in parentheses after the SI value on the panels
where US practice differs in kind rather than scale - conductor size in kcmil and AWG
side by side, cable drop in percent and volts, shunt dissipation in watts, transformer
rating in kVA. Keep SI mode free of imperial noise, as the existing suites enforce.

Also worth adding: imperial literals in free-text search ("0.5 inch", "3/4 in"), which
the query engine does not currently parse.

---

## Finding 5 - No persistence and no chaining for electrical work

`tools` now holds 382 keys and nothing but the saved element filters persists, so a
reload still wipes every electrical calculation. Two consequences specific to electrical
work:

- A voltage divider, shunt, ADC and amplifier chain has to be rebuilt by hand after
  every reload, because each stage's output is the next stage's input.
- The design sheet used to capture only beam, buckling, vessel and wire. That half is
  now fixed: capture covers nine panels including fuse, trace, shunt, MOSFET and
  transformer, so an electrical calculation can be handed on.

Recommended, still open: persist `tools` under its own localStorage key with the same
validation the inputs use, and let each panel push its result into the dependent panel's
field.

Worth recording here because it is the same class of bug: six electrical panels had no
`tools` defaults at all and opened on their guard message with the inputs rendering the
literal string `undefined`. LC resonance, buck converter, power factor correction,
current sense shunt, ADC resolution and DC cable voltage drop were silently dead. They
are fixed, and a test now requires every numeric input to arrive pre-filled - a panel
whose output is a guard message is not a pass, and "not empty" is too weak a test.

---

## Suggested order of attack

1. DONE. Verdicts on fuse, PCB trace, shunt, MOSFET and transformer, with a derived
   adiabatic melting I²t for the fuse inrush check, and design sheet capture extended
   from four mechanical panels to nine.
2. Fix the ampacity dependence and add derating factors, with the anchor pinned in a test.
3. Persist and chain the electrical panels; extend design sheet capture to them.
4. Fault current and coordination, then insulation coordination, then earthing.
5. Signal integrity, harmonics, transformer losses, drive starting methods.
6. Imperial companions across the electrical panels and imperial literals in search.