# Making the tool useful for electronics engineers

`ELECTRICAL_GAP.md` and `ELECTRICAL_MATERIAL.md` cover the electrical engineer: fault current,
conductor sizing, earthing, protection coordination. This document is a different audience. An
electronics engineer designs components and semiconductor systems, not installations, and the
questions are thermal, contact and junction level.

Every figure below was checked against the element data or against fundamental constants before
being written here. Two recommendations are grounded, one is a prohibition, and one is a list of
things that cannot be sourced.

**R1 and R2 have shipped.** The Lorenz number is now derived from `KB` and `QE`, and the
"Thermal conductivity from resistivity" panel scores its prediction against the file's own `tc`.
The measured accuracy across the 64 metals carrying both fields is a 12% median, best case 1%.
R3 and R4 remain open recommendations.

## R1. Wiedemann-Franz: predict thermal conductivity from resistivity

This is the strongest candidate, because it is a law that links two fields the file already holds
(`res` for 81 elements, `tc` for 95), and both are independently tabulated, so the panel can be
scored against the data instead of merely reporting a number.

The Lorenz number was hardcoded:

```js
const LORENTZ = 2.44e-8;         // W ohm / K2, Lorenz number
```

It did not need to be. It is derivable from constants the file already defines (`KB` and `QE`):

```
L0 = (pi^2 / 3) (kB / e)^2 = 2.4430e-8 W ohm / K2
```

That lands 0.12% from the hardcoded 2.44e-8, so the derivation costs nothing and confirms the
figure. It also had to move below `KB` in the constants block, because it now depends on both
`KB` and `QE`. The constants table row prints the derived value rather than the transcribed
string, so the page cannot drift from its own constant.

This is the same derive-don't-quote move already applied to `insulK` and the fuse melt
constants.

The panel then predicts `tc` from `res` and reports the error against the file's own `tc`. Across
the 64 metals carrying both fields, the median absolute error is 12%, and the best cases are
within 1%:

| element | `tc` in data | predicted from `res` | error |
|---|---|---|---|
| Pb | 35.3 | 35 | -1% |
| Mo | 138.0 | 136 | -1% |
| Be | 200.0 | 202 | +1% |
| Au | 318.0 | 329 | +3% |
| Pt | 71.6 | 69 | -3% |
| Cu | 401.0 | 434 | +8% |
| Ag | 429.0 | 459 | +7% |
| Al | 237.0 | 275 | +16% |
| Ni | 90.9 | 105 | +16% |

The honest recommendation is to ship this as a cross-check, not as a prediction tool. A 12% median
error is fine for triage and too coarse for a thermal design, and the panel should say which is
which. It is genuinely useful in the direction the data does not cover: an engineer who knows a
material's resistance but not its thermal conductivity gets a usable estimate, and the panel names
the accuracy so nobody over-trusts it.

## R2. Name where Wiedemann-Franz breaks, rather than hiding it

The value of the panel is mostly in its failure cases, and they are real and checkable:

- **Semiconductors and insulators.** Silicon has `res = 2300` ohm m and `tc = 149` W/m K. Plugging
  those in gives a nonsense number, because in a semiconductor heat is carried by phonons and the
  charge is carried by a different population. Germanium (`res = 1.0`) and carbon fail the same
  way. The panel must refuse these rather than print a plausible number.
- **Magnetic rare earths.** Sm, Eu, Gd, Ho and Dy miss by -42% to -46%. Their thermal conductivity
  is contaminated by magnon and local-moment scattering, which the free-electron law does not
  cover.
- **Semimetals.** Arsenic misses by -56%, strontium by +56%.

So the recommendation is a panel that gates on `res < 1e-6` ohm m (the guard the existing derived
`wfk` column already uses) and states the excluded classes by name. A calculator that
names its own domain of validity is worth more than one that silently returns garbage for
silicon, and silicon is exactly what an electronics engineer reaches for.

**As shipped**, the panel refuses silicon and germanium with an explicit reason (phonons carry the
heat), grades the result in three bands (usable for triage under 15%, coarse only up to 40%, law
fails beyond that), prints the 12% median and the best cases, and adds a second hint when the
error exceeds 40% naming magnon scattering and the semimetals as the cause. It registers no
verdict key, because it reports accuracy rather than passing or failing a design.

## R3. Do NOT derive a Schottky barrier from `ea`

Carried forward from `ELECTRICAL_MATERIAL.md` and worth restating here because the electronics
audience is the one most likely to fall into it. The `ea` field is the **atomic** electron
affinity, not the solid-state one. Silicon's entry is 1.39 eV; the solid-state affinity is about
4.05 eV.

```
Au on n-type Si:
  wf(Au) - solid chi (4.05 eV)  =  1.24 eV   literature value
  wf(Au) - element ea (1.39 eV) =  3.90 eV   wrong by 2.7 eV
```

The naive form is off by a factor of three and produces a plausible-looking number. Fermi-level
pinning then makes even the correct value an upper bound rather than a prediction. There is no way
to build this panel from the data, so it should not be built, and the trap should stay written down
so it is not rediscovered.

Work function *is* usable for metal-metal contact, though, and that is a legitimate narrower panel:
two metals in contact develop a contact potential equal to their work function difference. Au-Al
gives +1.125 eV, Cu-Al +0.655 eV. The caveat is that the file carries `wf_lo` and `wf_hi` face
ranges, and for some pairs the worst-case band straddles zero: Pt-Au is nominal +0.240 eV but runs
from -0.350 to +0.830 depending on crystal face and contamination, so its sign is not determined.
Any such panel must report the range, not the nominal figure.

## R4. What this tool cannot source for an electronics engineer

None of this is derivable from the element data, and the panels should say so rather than guess:

- manufacturer time-current curves and trip curves
- real semiconductor doping profiles, carrier lifetimes and surface recombination velocities
- package thermal resistances (theta-JA, theta-JC), which are package geometry, not element
  properties
- PCB stackup, dielectric constants and controlled-impedance geometry
- noise figures, gain-bandwidth and loop compensation for real parts

The existing MOSFET panel already handles this correctly: it labels its package figures as
"representative figures for sizing triage, not datasheet maxima". That framing is the right
pattern and should be extended to anything new.

## Suggested order

1. **Derive `LORENTZ` from `KB` and `QE`**, replacing the hardcoded 2.44e-8. Smallest change, and
   it makes the constants self-consistent rather than transcribed. **Done.**
2. **Ship the Wiedemann-Franz panel as a cross-check** with the accuracy stated (median 12%, best
   1%) and the excluded classes named. **Done.**
3. **Keep the `ea` prohibition written down.** It is the highest-consequence trap in this data
   file for this audience. **Standing prohibition, still open.**
4. **Extend the "triage, not datasheet" framing** to whatever else is added. **Open.**

The reason R1 is worth doing first is that it is the only place where two independently tabulated
fields in the file can validate each other. That makes it testable in a way nothing else on this
list is.