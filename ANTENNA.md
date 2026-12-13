# Antenna & RF Design Workbench

Open [Antenna Design](periodic-table.html#t=ant) in the offline engineering reference.
The workspace opens on the **Antenna Verification Dashboard** and organizes 8 engineering tools across five workflows (**Overview**, **Antennas**, **Matching & RF**, **Arrays & Links**, **Export**). All computation runs locally.

## Capabilities (Phases 1–7)

1. **Projects & Dashboard (`dashboard`)**: Save multiple antenna designs locally (`New`, `+ 28 GHz 5G`, `Delete`) or exchange `ANT-1` JSON setups. Continuously verifies $S_{11}$/VSWR, patch −10 dB bandwidth, realized gain, radiation efficiency, RF link margin, 1st Fresnel zone clearance, and phased-array grating lobes.
2. **Microstrip Patch Designer (`patch`)**: Synthesizes rectangular inset-fed and $\lambda/4$-matched patches on Rogers RO4350B, RO4003C, RT/duroid 5880, Isola FR408HR, FR-4, or custom substrates, displaying $W$, $L$, inset depth $y_0$, edge resistance, −10 dB bandwidth, directivity, efficiency, far-field distance, and a scaled top-down SVG layout.
3. **Wire, Helix, IFA & Yagi-Uda (`wire`)**: Sizes $\lambda/2$ dipoles, $\lambda/4$ monopoles, PCB Inverted-F (IFA) antennas, circularly polarized axial-mode helices (gain, HPBW, axial ratio), and 3–12 element Yagi-Uda arrays.
4. **Interactive Smith Chart & Matcher (`smith`)**: Plots complex load $Z_L = R_L + jX_L$ on an SVG Smith Chart with constant-VSWR circle, computing $S_{11}$, VSWR, mismatch loss, lumped L-network solutions, and single open-stub shunt matching lengths ($\lambda$ & mm).
5. **S-Param & Far-Field (`sparam`)**: Converts $|S_{11}| \leftrightarrow \text{VSWR} \leftrightarrow |\Gamma| \leftrightarrow \text{Mismatch Loss}$ and computes Fraunhofer far-field ($2D^2/\lambda$) and reactive near-field boundaries.
6. **Planar Phased Array (`array`)**: $M \times N$ planar array combining $\cos^q\theta$ element pattern × array factor with amplitude tapers, $B$-bit phase-shifter quantization sidelobes, grating-lobe checks, and a polar radiation pattern SVG.
7. **RF Link Budget & Fresnel Zone (`link`)**: Free-Space (Friis), Two-Ray Ground, and Urban Log-Distance path loss models computing EIRP, received power, thermal noise floor, sensitivity, link margin, max range, and 1st Fresnel zone 60% clearance.
8. **CAD & EM Export (`export`)**: Exports ready-to-use **KiCad Patch Footprints (`.kicad_mod`)**, **Touchstone 1-port S-parameters (`.s1p`)**, **NEC2 Wire Antenna Decks (`.nec`)**, and **openEMS 3D FDTD Python Scripts (`.py`)**.
9. **Offline Touchstone VNA Viewer (`vna`)**: Parses local `.s1p`/`.s2p` files (or sample 2-port MIMO `.s2p`), plots $S_{11}$/$S_{21}$ dB and swept Smith Chart locus, applies port-extension de-embedding ($\Delta\ell$), and computes measured −10 dB/−6 dB bandwidth, MIMO ECC, and Diversity Gain.
10. **Wilkinson Corporate Feed & Multi-Section $\lambda/4$ (`feed`)**: Computes finite-$Q$ SMD matching insertion loss, 2/4/8-way Wilkinson divider arm widths/lengths ($70.7\text{ }\Omega$, $100\text{ }\Omega$ $R_{\text{iso}}$), and 2–4 section Binomial/Chebyshev broadband transformers.
11. **Waveguide, Horn & Parabolic Dish (`aperture`)**: Sizes WR-90/62/42/28/15/10 rectangular waveguides ($TE_{10}$ cutoff, $\lambda_g$, $Z_{TE}$), pyramidal horns, and parabolic dishes ($f/D$, gain, HPBW, satcom $G/T$).
12. **EMC & MPE Safety (`emc`)**: Calculates Antenna Factor ($AF$), chamber E-field strength ($\text{dB}\mu\text{V/m}$), and FCC/ICNIRP MPE power density & minimum safe separation distance.
