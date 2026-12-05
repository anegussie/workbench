# Digital Phase-Locked Loop (PLL) Design for DSP

## Overview

A fully parameterized digital PLL for signal processing applications.

## Architecture

```
         +----------+     +---------+     +-------+
phase ---->Phase Det.----> Loop Filt.---->  NCO  ----> phase_out
error
         +----------+     +---------+     +-------+
                  ^                    |
                  |____________________|
                          phase
```

## Files

- `pll_dsp_sim.py` -- Python simulation with visualization
- `pll_dsp_verilog/` -- Verilog RTL implementation
- `pll_testbench.v` -- Verilog testbench
