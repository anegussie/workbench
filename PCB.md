# PCB Design

Open [PCB Design](periodic-table.html#t=pcb) in the offline engineering reference.
The example board has four layers and a 1.6 mm finished thickness. Replace the
example dimensions with your fabricator's stackup before making design decisions.

## Size a supply path

1. Choose **Trace sizing** and the **3V3** rail. The example draws 2 A through
   100 mm of copper, counting the return. The trace is 0.8 mm wide with 35 µm
   finished copper. Copper temperature is 20 °C and allowed rise is 10 °C.
2. The **IPC-2221** estimate calls for 0.781 mm. The existing width meets that
   estimate, but its 61.43 mΩ resistance drops 122.86 mV and dissipates 0.246 W.
   The 50 mV budget calls for **1.966 mm**. Choose **Pin baseline**, then
   **Use required width** to compare the result.
3. Select **Vias**. Four parallel through vias with 0.30 mm finished holes and
   25 µm plating add about 0.54 mV per array at 2 A. Reserve part of the drop
   budget for vias, connectors and other series elements before final sizing.

The trace calculator in **Calculators** can also transfer its width, copper
weight, allowed rise and requested current to PCB Design. This updates the
first matching signal layer and the selected rail. Choose an example with
an internal signal layer before transferring an internal trace.

## Use a shared stackup

**Edit stackup** offers even layer counts from 2 through 16. **Load preset**
replaces the stack. Each row specifies the layer role, finished copper in µm
and the dielectric thickness in mm and relative permittivity (Dk) below it.
Changing **Geometry** converts routing, pad and hole dimensions between mm
and mil. The stack editor keeps its labeled units.

Choose a layer in the cross-section. For a centered stripline example, load
six layers and select L3. Try **Solve pair width** in **Impedance** for a
100 Ω pair. Switch to **Delay & matching** to use that width and layer.
The skew allowance assumes equal propagation speeds on both routes.

## Budget power and decoupling

Use **Power budget** to name, add or remove rails and enter regulator
efficiency. All rails draw from one input bus at the same time. Changes to
voltage and current follow the selected rail across tools.

In **Decoupling**, set the load step and AC budget explicitly. A 1 A step
with a 50 mV budget gives a 50 mΩ target. The network uses an R–L feed in
parallel with two banks of series RLC branches. Include bias derating in
capacitance and mounting inductance in ESL. Set local count to zero to
omit that bank. Narrow the frequency range around peaks. The 301 sampled
points can miss narrow resonances. The same network inputs apply when
switching rails.

## Compare, save and share

- Select a result and sweep input. Use the slider or point at the graph to
  inspect samples. **Use point** writes the sample back to the design.
- **Pin baseline** snapshots the board. The dashed curve sweeps that design
  over the same range. Each Δ compares the two operating points.
- **CSV** exports the plotted samples. **Export setup** saves the board,
  baseline and active sweep as JSON. **Import setup** restores them.
- The browser stores the current board locally when storage is available.
  Links select a tool. Use JSON to transfer values or retain comparisons
  across reloads, browser profiles and copies of the HTML file.

## Model limits and references

- Trace sizing assumes equal current sharing and neglects mutual heating.
  The [generic IPC-2152 curve fit](https://www.smps.us/mobile/pcb-calculator.html)
  uses the Figure 5-2 reference conditions, with no stack-specific corrections.
  See the [IPC-2152 scope](https://www.ipc.org/TOC/IPC-2152.pdf#page=5).
- Via thermal resistance describes axial copper conduction. Plane spreading,
  solder and convection are excluded. Check drill, annular ring and aspect
  ratio against fabrication tolerances.
- [Microstrip](https://www.ti.com/lit/ug/snla187/snla187.pdf#page=39) and
  [centered stripline](https://download.ni.com/support/manuals/374488a.pdf#page=191)
  use approximate equations and continuous reference planes. The tolerance
  calculation varies width alone. Confirm impedance with a field solver
  and fabricator data. Termination estimates assume a point-to-point line.
- The lumped decoupling network omits plane resonances, shared inductance and
  regulator dynamics. See [Analog Devices EE-253](https://www.analog.com/media/en/technical-documentation/application-notes/ee-253.pdf)
  for background on power distribution.
