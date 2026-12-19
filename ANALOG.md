# Analog Circuit Design Workbench

Open [Analog](periodic-table.html#t=ana) in the offline engineering reference.
The workspace opens on the **Analog Verification Dashboard** and provides board-level precision analog, active filter, stability, power conversion, and SPICE export tools.

## 1. Dashboard & Presets

- **Verification dashboard**: Summarizes signal-chain ENOB, DC offset + drift vs. 1 LSB, active filter op-amp GBW margin, TIA bandwidth & phase margin, 3-op-amp In-Amp internal node headroom, SMPS efficiency & loop phase margin, and SAR ADC $kT/C$ noise. Click any row to jump directly to its calculator.
- **Presets & JSON**: Switch between **16-Bit Sensor Front-End** and **10 MHz Optical Photodiode Receiver**, or export/import `ANA-1` JSON setups.

## Real Op-Amps

`Error & Noise`, `Active Filter` and `TIA & Stability` start with an **Op-amp** list of real parts. Choosing one fills in its datasheet values and links the datasheet and revision they come from. Changing one of those values by hand goes back to **Custom values**.

- Offset, drift, bias current, CMRR and supply current are datasheet limits, so a DC error is a worst case. Values the datasheet gives only as typical are named under the list. Noise, bandwidth and output resistance are typical.
- A part that is stable only above a minimum gain (OPA657, OPA847) fails the check in a circuit that gives it less.
- **Compare op-amps in this circuit** runs every part through your circuit. Those that meet its checks come first, lowest supply current first.
- Price, slew rate, output swing and your supply rails are not checked. In a photodiode amplifier, add the part's own input capacitance to $C_{\text{in}}$.

The values live in `workbench/opamps.js`.

## 2. Op-Amp Signal-Chain Error, Noise & ENOB Budget (`Error & Noise`)

- Combines input offset voltage ($V_{\text{os}}$), thermal drift ($dV_{\text{os}}/dT \cdot \Delta T$), input bias current ($I_b \cdot R_{\text{eq}}$), CMRR error, and resistor gain tolerance.
- Sums op-amp voltage noise ($e_n$), current noise ($i_n \cdot R_{\text{eq}}$), resistor thermal noise ($\sqrt{4kTR_{\text{eq}}}$), and $1/f$ corner frequency over the effective noise bandwidth to report RTO RMS noise, SNR, **ENOB**, and **Noise-Free Bits**.

## 3. Active Filter Synthesizer (`Active Filter`)

- Synthesizes 2nd-order and cascaded 4th-order **Sallen-Key** and **Multiple-Feedback (MFB)** LPF/HPF (Butterworth, Bessel, Chebyshev 0.5/1.0 dB), **MFB Band-Pass**, and **Active Twin-T Notch (50/60 Hz mains rejection)** with tunable $Q$.
- Automatically snaps resistors to **E96** and capacitors to **E12** standard values, checks op-amp GBW margin ($f_{\text{GBW}} \ge 100\,Q\,f_0\,K$), and plots a dual-trace **Magnitude (dB) + Phase ($^\circ$) Bode SVG**.

## 4. Photodiode TIA & Capacitive-Load Stability (`TIA & Stability`)

- **Photodiode TIA**: Computes the feedback capacitance ($C_f$) for a $65^\circ$ Butterworth or $45^\circ$ max-bandwidth target. Enter the capacitor you fitted to see its own phase margin. Also computes the phase margin where the loop gain crosses 1, the closed-loop $-3\text{ dB}$ bandwidth, noise gain peaking ($1 + C_{\text{in}}/C_f$) and output RMS noise for a single-pole op-amp, and plots a dual-trace **Loop-Gain Bode SVG**.
- **Capacitive-load stability**: Computes the open-loop load pole $f_{pL} = 1/(2\pi R_{\text{out}} C_L)$ and sizes an out-of-loop isolation resistor ($R_{\text{iso}}$, E96) and in-the-loop dual-feedback capacitor ($C_f$).

## 5. Instrumentation Amplifier & Wheatstone Bridge (`In-Amp & Bridge`)

- Computes exact E96 gain resistor $R_G = 2R_1/(G-1)$, resistor-mismatch CMRR, and Wheatstone bridge output & excitation power.
- Performs a **3-op-amp diamond-plot check** on internal nodes $V_{A1}, V_{A2}$ and output $V_{\text{out}}$ against rail headroom limits.

## 6. SMPS Buck / Boost & Type-II/III Loop Compensator (`SMPS & Loop`)

- Sizes synchronous Buck or Boost inductance ($L$), ripple current ($\Delta I_L$), peak current ($I_{\text{pk}}$), CCM/DCM boundary, output voltage ripple (capacitive + ESR), and estimated MOSFET efficiency.
- Computes LC double pole ($f_{LC}$), ESR zero ($f_{\text{esr}}$), error-amplifier compensation values. **Type-III** (the default, voltage mode) lists its six parts in E96 and E12 values, and the crossover and phase margin are those of the snapped parts with the PWM ramp you enter; **Type-II** lists $R_c, C_c, C_{cp}$ with the loop normalized at the crossover. PWM and sampling delay are left out, and plots the **SMPS Loop-Gain Bode SVG**.

## 7. SAR ADC Kickback RC & Comparator Hysteresis (`ADC & Schmitt`)

- Sizes SAR ADC charge-kickback RC filter ($R_{\text{flt}}, C_{\text{flt}}$) for $\le 0.5\text{ LSB}$ settling within $t_{\text{acq}}$ (`(N+1) ln 2` time constants), required driver GBW, and $kT/C$ noise vs. 1 LSB.
- Synthesizes exact E96 feedback resistor $R_2$ and reference voltage $V_{\text{ref}}$ for non-inverting Schmitt trigger hysteresis ($V_{\text{TH}}, V_{\text{TL}}$).

## 8. Monte Carlo & Worst-Case Tolerance (`Monte Carlo`)

- Runs 500-trial Gaussian Monte Carlo and Extreme-Value Analysis (EVA) across resistor/capacitor tolerances and TCR drift ($\text{ppm}/^\circ\text{C}$) for op-amp gain, filter $f_0$, and resistor dividers, rendering a 20-bin **yield histogram SVG** with $\pm$ spec markers.

## 9. Current-Sense Shunt, E96 Divider & Crystal Load Caps (`Shunt & Xtal`)

- Sizes Kelvin current-sense shunts ($R_{\text{shunt}}$, $I^2R$ self-heating TCR drift, minimum resolvable current) and input overvoltage clamp resistors ($R_{\text{prot}}$ fault current & added noise).
- Exhaustively searches **E96 resistor pairs** for minimum voltage-divider ratio error and computes **Pierce crystal load capacitors** ($C_1, C_2$), drive level ($\mu\text{W}$), and negative-resistance margin ($5\times R_{\text{ESR}}$).

## 10. Voltage Reference, TL431/Zener Shunt & LDO PSRR (`Ref & LDO`)

- Sizes Zener / TL431 shunt resistor $R_s$ min/max bounds across input line and load current swings, plus precision reference RC noise filters ($f_c$, 16-bit settling time, filtered RMS noise).
- Calculates cascaded SMPS switching-ripple attenuation through an LC pi-filter and LDO PSRR at $f_{\text{sw}}$.

## 11. Oscillators & 555 Timer Designer (`Oscillators`)

- Synthesizes E96 resistors for **Wien-Bridge sine**, **op-amp relaxation**, **555 astable** (target frequency & duty cycle), and **555 monostable** pulse-width circuits.

## 12. Live SVG Schematics, SPICE (`.cir`) & KiCad (`.kicad_sch`) Export

- **Parametric IEEE/IEC SVG schematics**: Topology-accurate live vector schematics with E96/E12 part annotations, color-coded In-Amp diamond-plot node badges, and one-click `Download SVG ↓` across `Active Filter` (Sallen-Key LPF/HPF, MFB LPF/HPF/BPF, Twin-T Notch), `TIA & Stability`, `In-Amp & Bridge`, `SMPS & Loop` (Buck & Boost), `ADC & Schmitt`, and `Ref & LDO`.
- **SPICE & KiCad exporter (`SPICE Export`)**: Generates runnable SPICE `.cir` decks (`.ac`, `.noise`, `.op`, `.tran`, with optional LTspice Monte Carlo `.step param run`) and **KiCad 7/8 `.kicad_sch`** S-expression schematic files.
