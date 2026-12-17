// Reusable circuit building blocks, PCB Design handoff, and wired KiCad/SPICE/BOM/Report exports.
const StudioExport=(()=>{
  const {types,create,connect,clone}=StudioParts;
  const BLOCK_KEY='pt.studio.blocks.v1';

  const blocks={
    ldo_reg:{cat:'Power',name:'3.3 V LDO + Decoupling',desc:'Linear regulator with 10 µF input and 10 µF output bypass caps',
      parts:[['U','U1',120,0,3.3,0],['C','C1',0,72,1e-5,1],['C','C2',240,72,1e-5,1],['G','G1',0,144,0,0],['G','G2',240,144,0,0],['J','J1',-24,0,0,0,'VIN'],['J','J2',264,0,0,0,'VOUT']],
      wires:[['J1.a','U1.ctrl'],['U1.ctrl','C1.a'],['C1.b','G1.a'],['U1.a','C2.a'],['C2.b','G2.a'],['U1.a','J2.a']]},
    load_sw:{cat:'Power',name:'NMOS Load Switch',desc:'Low-side NMOS switch with 100 kΩ gate pull-down and load resistor',
      parts:[['M','M1',120,72,0.05,0],['R','R1',24,120,1e5,1],['R','R2',120,-24,100,1],['G','G1',120,156,0,0],['G','G2',24,180,0,0],['J','J1',-24,72,0,0,'EN'],['J','J2',120,-96,0,0,'VIN']],
      wires:[['J1.a','M1.ctrl'],['M1.ctrl','R1.a'],['R1.b','G2.a'],['J2.a','R2.a'],['R2.b','M1.a'],['M1.b','G1.a']]},
    buck_lc:{cat:'Power',name:'Buck LC Output Filter',desc:'22 µH power inductor + 47 µF output cap + load resistor',
      parts:[['L','L1',96,0,2.2e-5,0],['C','C1',192,72,4.7e-5,1],['R','R1',288,72,10,1],['G','G1',192,144,0,0],['G','G2',288,144,0,0],['J','J1',0,0,0,0,'SW'],['J','J2',336,0,0,0,'VOUT']],
      wires:[['J1.a','L1.a'],['L1.b','C1.a'],['L1.b','R1.a'],['L1.b','J2.a'],['C1.b','G1.a'],['R1.b','G2.a']]},
    inv_amp:{cat:'Analog',name:'Inverting Op-Amp (G = -10)',desc:'1 kΩ input + 10 kΩ feedback op-amp stage',
      parts:[['R','R1',48,24,1000,0],['R','R2',168,-48,1e4,0],['O','O1',168,24,1e5,0],['G','G1',96,72,0,0],['J','J1',-24,24,0,0,'IN'],['J','J2',252,24,0,0,'OUT']],
      wires:[['J1.a','R1.a'],['R1.b','O1.neg'],['O1.neg','R2.a'],['R2.b','O1.a'],['O1.ctrl','G1.a'],['O1.a','J2.a']]},
    noninv_amp:{cat:'Analog',name:'Non-Inverting Op-Amp (G = 2)',desc:'Unity + 10 kΩ / 10 kΩ gain divider op-amp stage',
      parts:[['O','O1',144,0,1e5,0],['R','R1',144,72,1e4,0],['R','R2',48,120,1e4,1],['G','G1',48,192,0,0],['J','J1',48,-24,0,0,'IN'],['J','J2',228,0,0,0,'OUT']],
      wires:[['J1.a','O1.ctrl'],['O1.a','R1.b'],['R1.a','O1.neg'],['O1.neg','R2.a'],['R2.b','G1.a'],['O1.a','J2.a']]},
    rc_lpf:{cat:'Analog',name:'Anti-Aliasing RC LPF',desc:'1 kΩ + 100 nF low-pass filter (~1.59 kHz cutoff)',
      parts:[['R','R1',72,0,1000,0],['C','C1',168,72,1e-7,1],['G','G1',168,144,0,0],['J','J1',0,0,0,0,'IN'],['J','J2',216,0,0,0,'OUT']],
      wires:[['J1.a','R1.a'],['R1.b','C1.a'],['R1.b','J2.a'],['C1.b','G1.a']]},
    i2c_pullup:{cat:'Digital',name:'I²C Bus Pull-Ups (4.7 kΩ)',desc:'Dual 4.7 kΩ pull-up resistors to VDD for SDA and SCL',
      parts:[['R','R1',48,72,4700,1],['R','R2',144,72,4700,1],['J','J1',96,0,0,0,'VDD'],['J','J2',48,144,0,0,'SDA'],['J','J3',144,144,0,0,'SCL']],
      wires:[['J1.a','R1.a'],['J1.a','R2.a'],['R1.b','J2.a'],['R2.b','J3.a']]},
    rc_reset:{cat:'Digital',name:'RC Power-On Reset',desc:'10 kΩ + 1 µF reset delay (~10 ms) with fast-discharge diode',
      parts:[['R','R1',72,72,1e4,1],['D','D1',144,72,1e-12,3],['C','C1',72,180,1e-6,1],['G','G1',72,252,0,0],['J','J1',72,0,0,0,'VDD'],['J','J2',192,132,0,0,'RST_N']],
      wires:[['J1.a','R1.a'],['J1.a','D1.b'],['R1.b','D1.a'],['R1.b','C1.a'],['R1.b','J2.a'],['C1.b','G1.a']]},
    can_term:{cat:'Interfaces',name:'CAN Split Termination (60+60 Ω)',desc:'Split 60 Ω + 60 Ω differential termination with 4.7 nF CM bypass',
      parts:[['R','R1',72,48,60,1],['R','R2',72,144,60,1],['C','C1',168,144,4.7e-9,1],['G','G1',168,216,0,0],['J','J1',0,0,0,0,'CANH'],['J','J2',0,192,0,0,'CANL']],
      wires:[['J1.a','R1.a'],['R1.b','R2.a'],['R1.b','C1.a'],['C1.b','G1.a'],['R2.b','J2.a']]},
    ovp_clamp:{cat:'Protection',name:'Input OVP Clamp',desc:'1 kΩ current-limiting resistor + clamping diode to VDD rail',
      parts:[['R','R1',72,48,1000,0],['D','D1',168,-24,1e-12,3],['J','J1',0,48,0,0,'IN'],['J','J2',168,-96,0,0,'VDD'],['J','J3',240,48,0,0,'CLAMP']],
      wires:[['J1.a','R1.a'],['R1.b','D1.a'],['D1.b','J2.a'],['R1.b','J3.a']]},
    adc_drv:{cat:'Data Acq',name:'SAR ADC Kickback RC',desc:'33 Ω + 1 nF charge-kickback reservoir for SAR ADC input',
      parts:[['R','R1',72,0,33,0],['C','C1',168,72,1e-9,1],['G','G1',168,144,0,0],['J','J1',0,0,0,0,'DRV'],['J','J2',228,0,0,0,'ADC_IN']],
      wires:[['J1.a','R1.a'],['R1.b','C1.a'],['R1.b','J2.a'],['C1.b','G1.a']]},
    bridge_sense:{cat:'Sensors',name:'Wheatstone Bridge (350 Ω)',desc:'Balanced 350 Ω strain/RTD bridge with EXC, OUT+, OUT- ports',
      parts:[['R','R1',48,48,350,1],['R','R2',168,48,350,1],['R','R3',48,168,350,1],['R','R4',168,168,350,1],['G','G1',108,240,0,0],['J','J1',108,-12,0,0,'EXC'],['J','J2',-12,108,0,0,'OUTP'],['J','J3',228,108,0,0,'OUTN']],
      wires:[['J1.a','R1.a'],['J1.a','R2.a'],['R1.b','R3.a'],['R1.b','J2.a'],['R2.b','R4.a'],['R2.b','J3.a'],['R3.b','G1.a'],['R4.b','G1.a']]},
    cmos_inv:{cat:'IC / CMOS',name:'CMOS Inverter (NMOS + PMOS)',desc:'Complementary PMOS/NMOS inverter with VDD, IN, OUT ports',
      parts:[['F','F1',96,48,0.01,0],['M','M1',96,192,0.01,0],['G','G1',96,264,0,0],['J','J1',96,-24,0,0,'VDD'],['J','J2',0,120,0,0,'IN'],['J','J3',180,120,0,0,'OUT']],
      wires:[['J1.a','F1.b'],['F1.a','M1.a'],['M1.b','G1.a'],['J2.a','F1.ctrl'],['J2.a','M1.ctrl'],['M1.a','J3.a']]},
    cmos_mirror:{cat:'IC / CMOS',name:'NMOS Current Mirror (2T)',desc:'Diode-connected M1 + matched output mirror M2',
      parts:[['M','M1',96,96,0.01,0],['M','M2',240,96,0.02,0],['G','G1',96,168,0,0],['G','G2',240,168,0,0],['J','J1',96,0,0,0,'IREF'],['J','J2',240,0,0,0,'IOUT']],
      wires:[['J1.a','M1.a'],['M1.a','M1.ctrl'],['M1.ctrl','M2.ctrl'],['M1.b','G1.a'],['M2.b','G2.a'],['M2.a','J2.a']]},
    cmos_cascode:{cat:'IC / CMOS',name:'Cascode Current Mirror (4T)',desc:'High-Rout 4-transistor NMOS cascode current mirror',
      parts:[['M','M1',96,192,0.01,0],['M','M2',240,192,0.01,0],['M','M3',96,72,0.01,0],['M','M4',240,72,0.01,0],['G','G1',96,264,0,0],['G','G2',240,264,0,0],['J','J1',96,-12,0,0,'IREF'],['J','J2',240,-12,0,0,'IOUT']],
      wires:[['J1.a','M3.a'],['M3.a','M3.ctrl'],['M3.ctrl','M4.ctrl'],['M3.b','M1.a'],['M1.a','M1.ctrl'],['M1.ctrl','M2.ctrl'],['M4.b','M2.a'],['M1.b','G1.a'],['M2.b','G2.a'],['M4.a','J2.a']]},
    cmos_diff:{cat:'IC / CMOS',name:'CMOS Active-Load Diff Pair (4T)',desc:'NMOS diff pair with PMOS current-mirror active load',
      parts:[['F','F1',96,48,0.01,0],['F','F2',240,48,0.01,0],['M','M1',96,192,0.01,0],['M','M2',240,192,0.01,0],['J','J1',168,-24,0,0,'VDD'],['J','J2',168,264,0,0,'TAIL'],['J','J3',0,192,0,0,'INP'],['J','J4',336,192,0,0,'INN'],['J','J5',324,120,0,0,'OUT']],
      wires:[['J1.a','F1.b'],['J1.a','F2.b'],['F1.a','F1.ctrl'],['F1.ctrl','F2.ctrl'],['F1.a','M1.a'],['F2.a','M2.a'],['M1.b','J2.a'],['M2.b','J2.a'],['J3.a','M1.ctrl'],['J4.a','M2.ctrl'],['M2.a','J5.a']]},
    cmos_ota5:{cat:'IC / CMOS',name:'5-Transistor CMOS OTA',desc:'Complete 5T OTA (NMOS diff pair, PMOS active load, tail NMOS)',
      parts:[['F','F1',96,48,0.01,0],['F','F2',240,48,0.01,0],['M','M1',96,192,0.01,0],['M','M2',240,192,0.01,0],['M','M3',168,312,0.02,0],['G','G1',168,384,0,0],['J','J1',168,-24,0,0,'VDD'],['J','J2',0,192,0,0,'INP'],['J','J3',336,192,0,0,'INN'],['J','J4',72,312,0,0,'VBIAS'],['J','J5',324,120,0,0,'OUT']],
      wires:[['J1.a','F1.b'],['J1.a','F2.b'],['F1.a','F1.ctrl'],['F1.ctrl','F2.ctrl'],['F1.a','M1.a'],['F2.a','M2.a'],['M1.b','M3.a'],['M2.b','M3.a'],['M3.b','G1.a'],['J2.a','M1.ctrl'],['J3.a','M2.ctrl'],['J4.a','M3.ctrl'],['M2.a','J5.a']]},
    cmos_miller:{cat:'IC / CMOS',name:'2-Stage Miller CMOS OTA (Cc + Rz)',desc:'7T two-stage Miller-compensated CMOS OTA with nulling resistor Rz',
      parts:[['F','F1',96,48,0.01,0],['F','F2',240,48,0.01,0],['F','F3',432,48,0.02,0],['M','M1',96,192,0.01,0],['M','M2',240,192,0.01,0],['M','M3',168,312,0.02,0],['M','M4',432,312,0.02,0],['C','C1',336,120,1e-12,0],['R','R1',336,192,1200,0],['G','G1',168,384,0,0],['G','G2',432,384,0,0],['J','J1',240,-24,0,0,'VDD'],['J','J2',0,192,0,0,'INP'],['J','J3',312,240,0,0,'INN'],['J','J4',72,312,0,0,'VBIAS'],['J','J5',516,180,0,0,'OUT']],
      wires:[['J1.a','F1.b'],['J1.a','F2.b'],['J1.a','F3.b'],['F1.a','F1.ctrl'],['F1.ctrl','F2.ctrl'],['F1.a','M1.a'],['F2.a','M2.a'],['F2.a','F3.ctrl'],['F2.a','C1.a'],['C1.b','R1.a'],['R1.b','F3.a'],['F3.a','M4.a'],['F3.a','J5.a'],['M1.b','M3.a'],['M2.b','M3.a'],['M3.b','G1.a'],['M4.b','G2.a'],['J2.a','M1.ctrl'],['J3.a','M2.ctrl'],['J4.a','M3.ctrl'],['J4.a','M4.ctrl']]},
    ac_loop_break:{cat:'IC / CMOS',name:'AC Loop-Break Stability Probe',desc:'1 GH DC-short + 1 MF AC-inject for open-loop UGBW / PM / GM',
      parts:[['L','L1',120,48,1e9,0],['C','C1',216,144,1e6,1],['J','J1',24,48,0,0,'FB_IN'],['J','J2',216,48,0,0,'FB_OUT'],['J','J3',216,216,0,0,'AC_INJ']],
      wires:[['J1.a','L1.a'],['L1.b','J2.a'],['J2.a','C1.a'],['C1.b','J3.a']]},
    sc_sh:{cat:'DSP / Mixed-Signal',name:'CMOS Sample-and-Hold',desc:'NMOS sampling switch + 2 pF hold cap + unity buffer',
      parts:[['M','M1',120,48,0.01,0],['C','C1',216,120,2e-12,1],['O','O1',336,48,1e5,0],['G','G1',216,192,0,0],['J','J1',24,48,0,0,'VIN'],['J','J2',120,-24,0,0,'CLK'],['J','J3',420,48,0,0,'VOUT']],
      wires:[['J1.a','M1.a'],['J2.a','M1.ctrl'],['M1.b','C1.a'],['C1.b','G1.a'],['M1.b','O1.ctrl'],['O1.a','O1.neg'],['O1.a','J3.a']]},
    sc_integ:{cat:'DSP / Mixed-Signal',name:'Switched-Cap Integrator',desc:'Two-phase (PHI1/PHI2) 1 pF sampling + 4 pF integrating stage',
      parts:[['M','M1',96,48,0.01,0],['C','C1',168,120,1e-12,1],['M','M2',240,48,0.01,0],['O','O1',360,48,1e5,0],['C','C2',360,-24,4e-12,0],['G','G1',168,192,0,0],['G','G2',312,120,0,0],['J','J1',0,48,0,0,'IN'],['J','J2',96,-24,0,0,'PHI1'],['J','J3',240,-24,0,0,'PHI2'],['J','J4',444,48,0,0,'OUT']],
      wires:[['J1.a','M1.a'],['J2.a','M1.ctrl'],['M1.b','C1.a'],['C1.b','G1.a'],['M1.b','M2.a'],['J3.a','M2.ctrl'],['M2.b','O1.neg'],['O1.ctrl','G2.a'],['O1.neg','C2.a'],['C2.b','O1.a'],['O1.a','J4.a']]},
    r2r_dac4:{cat:'DSP / Mixed-Signal',name:'4-Bit R-2R DAC Ladder',desc:'Matched 10 kΩ / 20 kΩ 4-bit binary-weighted R-2R DAC network',
      parts:[['R','R1',72,96,2e4,1],['R','R2',168,96,2e4,1],['R','R3',264,96,2e4,1],['R','R4',360,96,2e4,1],['R','R5',0,96,2e4,1],['R','R6',120,24,1e4,0],['R','R7',216,24,1e4,0],['R','R8',312,24,1e4,0],['G','G1',0,168,0,0],['J','J1',72,168,0,0,'B0'],['J','J2',168,168,0,0,'B1'],['J','J3',264,168,0,0,'B2'],['J','J4',360,168,0,0,'B3'],['J','J5',432,24,0,0,'VOUT']],
      wires:[['R5.b','G1.a'],['R5.a','R1.a'],['R1.a','R6.a'],['R1.b','J1.a'],['R6.b','R2.a'],['R2.a','R7.a'],['R2.b','J2.a'],['R7.b','R3.a'],['R3.a','R8.a'],['R3.b','J3.a'],['R8.b','R4.a'],['R4.b','J4.a'],['R4.a','J5.a']]},
    cmos_tgate:{cat:'DSP / Mixed-Signal',name:'CMOS Transmission Gate',desc:'Complementary NMOS + PMOS rail-to-rail analog pass switch',
      parts:[['M','M1',120,48,0.01,0],['F','F1',120,168,0.01,0],['J','J1',24,108,0,0,'IN'],['J','J2',216,108,0,0,'OUT'],['J','J3',120,-24,0,0,'CLK'],['J','J4',120,240,0,0,'CLKB']],
      wires:[['J1.a','M1.a'],['J1.a','F1.a'],['M1.b','J2.a'],['F1.b','J2.a'],['J3.a','M1.ctrl'],['J4.a','F1.ctrl']]},
    cmos_comp:{cat:'DSP / Mixed-Signal',name:'StrongARM Dynamic Comparator',desc:'Clocked diff pair + cross-coupled PMOS latch for SAR/ΔΣ quantizers',
      parts:[['F','F1',96,48,0.01,0],['F','F2',240,48,0.01,0],['M','M1',96,192,0.01,0],['M','M2',240,192,0.01,0],['M','M3',168,312,0.02,0],['G','G1',168,384,0,0],['J','J1',168,-24,0,0,'VDD'],['J','J2',0,192,0,0,'INP'],['J','J3',336,192,0,0,'INN'],['J','J4',72,312,0,0,'CLK'],['J','J5',24,120,0,0,'OUTP'],['J','J6',312,120,0,0,'OUTN']],
      wires:[['J1.a','F1.b'],['J1.a','F2.b'],['F1.a','M1.a'],['F2.a','M2.a'],['F1.a','F2.ctrl'],['F2.a','F1.ctrl'],['M1.b','M3.a'],['M2.b','M3.a'],['M3.b','G1.a'],['J2.a','M1.ctrl'],['J3.a','M2.ctrl'],['J4.a','M3.ctrl'],['F1.a','J5.a'],['F2.a','J6.a']]},
    sk_aaf:{cat:'DSP / Mixed-Signal',name:'2nd-Order Sallen-Key AAF',desc:'Unity-gain Butterworth 2nd-order anti-aliasing LPF (~10 kHz)',
      parts:[['R','R1',72,48,1000,0],['R','R2',192,48,1000,0],['C','C1',132,-24,2.2e-8,0],['C','C2',264,120,1.1e-8,1],['O','O1',348,48,1e5,0],['G','G1',264,192,0,0],['J','J1',0,48,0,0,'IN'],['J','J2',432,48,0,0,'OUT']],
      wires:[['J1.a','R1.a'],['R1.b','R2.a'],['R1.b','C1.a'],['C1.b','O1.a'],['R2.b','C2.a'],['C2.b','G1.a'],['R2.b','O1.ctrl'],['O1.a','O1.neg'],['O1.a','J2.a']]},
    cap_dac4:{cat:'DSP / Mixed-Signal',name:'4-Bit Cap SAR DAC Array',desc:'Binary-weighted 1C/2C/4C/8C + 1C dummy charge-redistribution array',
      parts:[['C','C1',72,96,1e-13,1],['C','C2',168,96,2e-13,1],['C','C3',264,96,4e-13,1],['C','C4',360,96,8e-13,1],['C','C5',0,96,1e-13,1],['G','G1',0,168,0,0],['J','J1',72,168,0,0,'B0'],['J','J2',168,168,0,0,'B1'],['J','J3',264,168,0,0,'B2'],['J','J4',360,168,0,0,'B3'],['J','J5',432,24,0,0,'VTOP']],
      wires:[['C5.b','G1.a'],['C5.a','C1.a'],['C1.a','C2.a'],['C2.a','C3.a'],['C3.a','C4.a'],['C4.a','J5.a'],['C1.b','J1.a'],['C2.b','J2.a'],['C3.b','J3.a'],['C4.b','J4.a']]},
    pll_lpf:{cat:'DSP / Mixed-Signal',name:'PLL 2nd-Order Loop Filter',desc:'Charge-pump stabilizing zero (4.7 kΩ + 100 pF) + 10 pF ripple cap',
      parts:[['R','R1',96,72,4700,1],['C','C1',96,168,1e-10,1],['C','C2',216,120,1e-11,1],['G','G1',96,240,0,0],['G','G2',216,240,0,0],['J','J1',0,24,0,0,'CP_IN'],['J','J2',288,24,0,0,'VCTRL']],
      wires:[['J1.a','R1.a'],['R1.a','C2.a'],['C2.a','J2.a'],['R1.b','C1.a'],['C1.b','G1.a'],['C2.b','G2.a']]},
    tia_stage:{cat:'DSP / Mixed-Signal',name:'Transimpedance Amp (TIA)',desc:'10 kΩ feedback + 10 pF compensation cap for current-DAC / sensor front-end',
      parts:[['O','O1',192,48,1e5,0],['R','R1',192,-24,1e4,0],['C','C1',192,-84,1e-11,0],['G','G1',120,108,0,0],['J','J1',48,48,0,0,'I_IN'],['J','J2',276,48,0,0,'VOUT']],
      wires:[['J1.a','O1.neg'],['O1.ctrl','G1.a'],['O1.neg','R1.a'],['R1.b','O1.a'],['O1.neg','C1.a'],['C1.b','O1.a'],['O1.a','J2.a']]},
    diff_amp:{cat:'DSP / Mixed-Signal',name:'Diff-to-SE ADC Driver',desc:'Matched 10 kΩ 4-resistor difference amplifier with VREF offset',
      parts:[['R','R1',72,24,1e4,0],['R','R2',192,-48,1e4,0],['R','R3',72,96,1e4,0],['R','R4',192,168,1e4,0],['O','O1',192,48,1e5,0],['J','J1',0,24,0,0,'INN'],['J','J2',0,96,0,0,'INP'],['J','J3',276,168,0,0,'VREF'],['J','J4',276,48,0,0,'OUT']],
      wires:[['J1.a','R1.a'],['R1.b','O1.neg'],['O1.neg','R2.a'],['R2.b','O1.a'],['J2.a','R3.a'],['R3.b','O1.ctrl'],['O1.ctrl','R4.a'],['R4.b','J3.a'],['O1.a','J4.a']]},
    idac_cell:{cat:'DSP / Mixed-Signal',name:'Current-Steering DAC Cell',desc:'NMOS tail current source + differential steering pair for Nyquist DACs',
      parts:[['M','M1',96,96,0.01,0],['M','M2',240,96,0.01,0],['M','M3',168,216,0.02,0],['G','G1',168,288,0,0],['J','J1',0,96,0,0,'D_P'],['J','J2',336,96,0,0,'D_N'],['J','J3',72,216,0,0,'VBIAS'],['J','J4',96,0,0,0,'IOUTP'],['J','J5',240,0,0,0,'IOUTN']],
      wires:[['J1.a','M1.ctrl'],['J2.a','M2.ctrl'],['J3.a','M3.ctrl'],['M1.a','J4.a'],['M2.a','J5.a'],['M1.b','M3.a'],['M2.b','M3.a'],['M3.b','G1.a']]},
    lc_vco:{cat:'DSP / Mixed-Signal',name:'Cross-Coupled LC VCO Core',desc:'2 nH + 2 pF LC tank with cross-coupled NMOS negative-gm pair',
      parts:[['L','L1',96,48,2e-9,1],['L','L2',240,48,2e-9,1],['C','C1',168,120,2e-12,0],['M','M1',96,216,0.01,0],['M','M2',240,216,0.01,0],['M','M3',168,336,0.02,0],['G','G1',168,408,0,0],['J','J1',168,-24,0,0,'VDD'],['J','J2',24,120,0,0,'VOUTP'],['J','J3',312,120,0,0,'VOUTN'],['J','J4',72,336,0,0,'VBIAS']],
      wires:[['J1.a','L1.a'],['J1.a','L2.a'],['L1.b','C1.a'],['L2.b','C1.b'],['L1.b','M1.a'],['L2.b','M2.a'],['L1.b','M2.ctrl'],['L2.b','M1.ctrl'],['L1.b','J2.a'],['L2.b','J3.a'],['M1.b','M3.a'],['M2.b','M3.a'],['M3.b','G1.a'],['J4.a','M3.ctrl']]}
  };

  function customBlocks(){
    try{const r=JSON.parse(localStorage.getItem(BLOCK_KEY)||'[]');return Array.isArray(r)?r:[];}catch{return [];}
  }
  function saveCustomBlock(name,s){
    const list=customBlocks().filter(b=>b.name!==name);
    const minX=Math.min(...s.parts.map(p=>p.x),0),minY=Math.min(...s.parts.map(p=>p.y),0);
    list.push({name,cat:'Custom',desc:s.parts.length+' parts · '+s.wires.length+' wires',
      parts:s.parts.map(p=>[p.t,p.id,p.x-minX,p.y-minY,p.v,p.rot,p.label||'']),
      wires:clone(s.wires)});
    try{localStorage.setItem(BLOCK_KEY,JSON.stringify(list.slice(-12)));}catch{}
  }

  function insertBlock(s,block){
    const maxX=s.parts.length?Math.max(...s.parts.map(p=>p.x))+168:144;
    const baseY=s.parts.length?Math.min(...s.parts.map(p=>p.y)):168;
    const map={};
    for(const [t,oldId,x,y,v,rot,label] of block.parts){
      let i=1;while(s.parts.some(p=>p.id===t+i)||Object.values(map).includes(t+i))i++;
      const id=t+i;map[oldId]=id;
      const p=create(t,id,Math.round((maxX+x)/12)*12,Math.round((baseY+y)/12)*12,v,rot||0);
      if(label)p.label=label;
      s.parts.push(p);
    }
    for(const [a,b] of block.wires){
      const [pa,ka]=a.split('.'),[pb,kb]=b.split('.');
      if(map[pa]&&map[pb])s.wires.push([map[pa]+'.'+ka,map[pb]+'.'+kb]);
    }
    return Object.values(map);
  }

  // Phase 7: PCB Design Integration
  function pcbSummary(s,m,run){
    const bias=run?.bias;
    const traces=[],thermal=[],decoupling=[];
    let maxI=0,totP=0,hotPart=null,hotP=0;
    for(const p of m.parts){
      const st=StudioBench.stress(s,p,bias);
      const i=Math.abs(st?.i||0),w=Math.max(0,st?.heat||0);
      if(i>maxI)maxI=i;
      totP+=w;
      if(w>hotP){hotP=w;hotPart=p.id;}
      if(i>=0.05&&!'GJ'.includes(p.t)){
        // IPC-2221 outer 1 oz (35 um) 10 C rise: A_mil2 = (I/(0.048*10^0.44))^(1/0.725), W_mm = (A_mil2/1.378)*0.0254
        const areaMil2=Math.pow(i/(0.048*Math.pow(10,0.44)),1/0.725);
        const wMm=Math.max(0.15,(areaMil2/1.378)*0.0254);
        traces.push({id:p.id,net:p.a,amps:i,wMm,loop:'ULM'.includes(p.t)?'Critical switching/power loop':'Standard'});
      }
      if(w>=0.15)thermal.push({id:p.id,watts:w,temp:st?.temp});
      if('UO'.includes(p.t)){
        const hasCap=m.parts.some(c=>c.t==='C'&&(c.a===p.a||c.b===p.a||c.a===p.ctrl||c.b===p.ctrl));
        decoupling.push({id:p.id,ok:hasCap,rec:hasCap?'Bypass cap present':'Add 100 nF X7R MLCC within 3 mm of '+p.id});
      }
    }
    return {maxI,totP,hotPart,hotP,traces:traces.sort((a,b)=>b.amps-a.amps),thermal,decoupling};
  }

  function sendToPcb(s,m,run){
    const sum=pcbSummary(s,m,run);
    if(typeof board!=='undefined'&&typeof boardGo==='function'){
      const iVal=Math.max(0.1,+(sum.maxI||0.5).toPrecision(3));
      board.values.amps=iVal;
      if(board.rails[board.rail])board.rails[board.rail].amps=iVal;
      if(sum.totP>0&&board.thermal)board.thermal.pdissW=+Math.max(0.1,sum.totP).toPrecision(3);
      boardValidate(board);boardSaveStorage();boardGo('dashboard');
      return true;
    }
    return false;
  }

  // Embedded logical symbols use the editor's exact pin coordinates. KiCad's
  // library y axis points up; schematic coordinates, like Studio's, point down.
  function kicadSch(s,m){
    const id=()=>crypto.randomUUID(),root=id(),lib=new Map(),items=[];
    const quote=x=>JSON.stringify(String(x));
    const scale=v=>Math.round(v*1.27/12*1e5)/1e5;
    const pos=([x,y])=>scale(x)+' '+scale(y);
    const font='(effects (font (size 1.27 1.27)))';
    const prop=(key,value,x,y)=>'(property "'+key+'" '+quote(value)+' (at '+x+' '+y+' 0) '+font+')';
    const stroke='(stroke (width 0) (type default))';
    for(const p of s.parts){
      if('GJ'.includes(p.t))continue;
      const suffix=p.t+p.rot+(p.flip?'M':'');
      const name='Studio:'+suffix;
      const pins=Object.entries(StudioParts.pins({...p,x:0,y:0}));
      const pinNumbers=pins.map((_,i)=>i+1);
      if(!lib.has(name)){
        const pinText=pins.map(([key,[x,y]],i)=>{
          const angle=x===48?180:x===-48?0:y===-48?270:90;
          return '(pin passive line (at '+pos([x,-y])+' '+angle+') (length 2.54) (name "'+key+'" '+font+') (number "'+(i+1)+'" '+font+'))';
        });
        lib.set(name,'(symbol "'+name+'" (pin_numbers hide) (pin_names hide) (in_bom yes) (on_board yes) '+
          prop('Reference',p.t,0,5)+prop('Value',types[p.t][0],0,-5)+
          '(symbol "'+suffix+'_0_1" (rectangle (start -2.54 2.54) (end 2.54 -2.54) '+stroke+' (fill (type none))) '+
          '(text "'+p.t+'" (at 0 0 0) '+font+')) (symbol "'+suffix+'_1_1" '+pinText.join(' ')+'))');
      }
      const uuid=id(),x=scale(p.x),y=scale(p.y);
      items.push('(symbol (lib_id "'+name+'") (at '+x+' '+y+' 0) (unit 1) (in_bom yes) (on_board yes) (uuid '+uuid+') '+
        prop('Reference',p.id,x,y-4)+prop('Value',StudioDrawing.value(p),x,y+4)+
        pinNumbers.map(i=>'(pin "'+i+'" (uuid '+id()+'))').join(' ')+
        '(instances (project "Studio" (path "/'+root+'" (reference '+quote(p.id)+') (unit 1)))))');
    }
    const endpoints=new Map(),labels=new Set(),degree=new Map(),junctions=new Set();
    function endpoint(xy,net){
      const key=pos(xy),old=endpoints.get(key);
      if(old&&old!==net)throw Error('Separate overlapping pins or wire bends on '+net+' and '+old+' before KiCad export.');
      endpoints.set(key,net);
      return key;
    }
    for(const [pin,xy] of Object.entries(m.coords))endpoint(xy,m.names[pin]);
    for(const w of s.wires){
      const points=StudioDrawing.route(s,m,w).map(xy=>endpoint(xy,m.names[w[0]]));
      for(let i=1;i<points.length;i++)if(points[i-1]!==points[i]){
        items.push('(wire (pts (xy '+points[i-1]+') (xy '+points[i]+')) '+stroke+' (uuid '+id()+'))');
        degree.set(points[i-1],(degree.get(points[i-1])||0)+1);
        degree.set(points[i],(degree.get(points[i])||0)+1);
      }
    }
    for(const [xy,deg] of degree){
      if(deg>=3&&!junctions.has(xy)){
        junctions.add(xy);
        items.push('(junction (at '+xy+') (diameter 0) (color 0 0 0 0) (uuid '+id()+'))');
      }
    }
    for(const [pin,net] of Object.entries(m.names)){
      const xy=pos(m.coords[pin]),part=s.parts.find(p=>p.id===pin.split('.')[0]);
      if(labels.has(net)&&part.t!=='G'&&!part.label)continue;
      labels.add(net);
      items.push('(label '+quote(net)+' (at '+xy+' 0) '+font+' (uuid '+id()+'))');
    }
    return '(kicad_sch (version 20231120) (generator "schematic-studio") (uuid '+root+')\n'+
      '(paper "A4") (title_block (title '+quote(s.name)+'))\n(lib_symbols '+[...lib.values()].join('\n')+')\n'+
      items.join('\n')+'\n(sheet_instances (path "/" (page "1"))))\n';
  }

  // Use finite edges for SPICE, which interprets zero rise time as the print interval.
  function stimulus(p,duration){
    const base=' DC '+p.v, a=p.amp, o=p.offset, t=1/p.hz;
    if(p.shape==='DC'||!p.shape)return base;
    if(p.shape==='Sine')return base+' SIN('+[o,a,p.hz].join(' ')+')';
    if(p.shape==='Pulse'){
      const edge=t*1e-7;
      return base+' PULSE('+[o-a,o+a,0,edge,edge,t*p.duty/100-edge,t].join(' ')+')';
    }
    let pts;
    if(p.shape==='PWL')pts=p.pwlPts||[[0,0],[.001,a||3.3]];
    else if(p.shape==='Step'||p.shape==='Ramp')pts=[[0,o],[p.shape==='Step'?duration*1e-8:t,o+a]];
    else if(['Arbitrary','Triangle'].includes(p.shape)){
      const samples=p.shape==='Triangle'?[-1,1]:p.samples||[0,1,0,-1];
      const n=Math.ceil(duration*p.hz*samples.length);
      if(n>10000)throw Error('Shorten the simulation to export at most 10,000 PWL segments.');
      pts=Array.from({length:n+1},(_,i)=>[i*t/samples.length,o+a*samples[i%samples.length]]);
    }else throw Error(p.id+': '+p.shape+' is not supported by SPICE export. Save the Studio project instead.');
    return base+' PWL('+pts.flat().join(' ')+')';
  }
  function spice(s,m){
    if(s.mode==='sweep'||s.mode==='temp')throw Error('Choose DC, transient or AC for SPICE export. Sweeps are Studio-only.');
    const lines=['* Schematic Studio — '+s.name.replace(/[\r\n]/g,' '),
      '* Simplified models. Ratings, tolerances, parasitics and device limits are not included.'];
    const models=[],refs=new Set();
    for(const p of m.parts){
      const id=(p.t==='O'?'E':p.t==='U'?'V':p.t==='Z'?'D':p.t==='P'?'Q':p.t==='F'?'M':p.t==='H'?'G':'')+p.id;
      if(!/^[a-z][\w+-]*$/i.test(id)||refs.has(id.toUpperCase()))throw Error('Invalid or duplicate SPICE reference: '+id);
      refs.add(id.toUpperCase());
      const pair=id+' '+p.a+' '+p.b;
      if('RCL'.includes(p.t))lines.push(pair+' '+p.v);
      else if('VI'.includes(p.t))lines.push(pair+stimulus(p,s.duration)+(p.id===s.drive?' AC 1':''));
      else if('DZQPMF'.includes(p.t)){
        const model='mod_'+id;
        const terminals='DZ'.includes(p.t)?pair:[id,p.a,p.ctrl,p.b,...('MF'.includes(p.t)?[p.b]:[])].join(' ');
        const wlNote='MF'.includes(p.t)&&p.w&&p.l?' ; W='+p.w+'u L='+p.l+'u m='+(p.mult||1):'';
        lines.push(terminals+' '+model+wlNote);
        const spec=p.t==='D'?'D(IS='+p.v+')':p.t==='Z'?'D(IS=1e-12 BV='+p.v+')':
          p.t==='Q'?'NPN(BF='+p.v+' IS=1e-15)':p.t==='P'?'PNP(BF='+p.v+' IS=1e-15)':
          (p.t==='M'?'NMOS':'PMOS')+'(VTO='+p.vt+' KP='+p.v+(p.lambda?' LAMBDA='+p.lambda:'')+')';
        models.push('.model '+model+' '+spec);
      }else if(p.t==='E'||p.t==='O'){
        lines.push([id,p.a,0,p.ctrl,p.neg||0,p.v].join(' ')+(p.t==='O'?' ; Studio opamp':''));
      }else if(p.t==='H'){
        lines.push([id,p.a,p.b,p.ctrl,0,p.v].join(' ')+' ; Studio vccs');
      }else if(p.t==='U')lines.push(pair+' DC '+p.v+' ; Studio ideal regulator input '+p.ctrl);
      else throw Error('Unsupported SPICE part: '+id);
    }
    const rawProbe=(s.probes||[]).find(Boolean)||'';
    const probe=(m.names&&m.names[rawProbe.replace(/^[vi]:/,'')])||Object.keys(m.nets||{}).find(n=>n&&n!=='0')||m.parts.map(p=>p.a).find(n=>n&&n!=='0')||'0';
    const sim=s.mode==='ac'?['.ac dec 40 '+s.start+' '+s.end,'.print ac vdb('+probe+') vp('+probe+')']
      :s.mode==='time'?['.tran '+s.duration/200+' '+s.duration,'.print tran v('+probe+')']
      :['.op','.print op v('+probe+')'];
    lines.push(...models,...sim,'.end');
    return lines.join('\n')+'\n';
  }

  // BOM CSV Export
  function bomCsv(s,m,run){
    const pkg={R:'0603',C:'0603',L:'1210',D:'SOD-123',Q:'SOT-23',M:'SOT-23',U:'SOT-223',O:'SOIC-8',V:'HDR-2',I:'HDR-2',E:'IC'};
    const rows=[['Ref','Type','Value','Footprint','Rating','DC_V','DC_I','Power_W']];
    for(const p of m.parts){
      const st=StudioBench.stress(s,p,run?.bias);
      const rat=[p.maxV?schFmt(p.maxV,'V'):'',p.maxA?schFmt(p.maxA,'A'):'',p.limit?schFmt(p.limit,'W'):''].filter(Boolean).join(' / ')||'—';
      rows.push([p.id,types[p.t][0],StudioDrawing.value(p),p.pkg||pkg[p.t]||'SMD',rat,
        st?st.v.toPrecision(4):'—',st?st.i.toPrecision(4):'—',st?st.heat.toPrecision(4):'—']);
    }
    return rows.map(r=>r.map(v=>csvField(String(v))).join(',')).join('\n')+'\n';
  }

  // Engineering Design Review Report (.md)
  function reportMd(s,m,run){
    const rev=StudioBench.review(s,m,run,null,null);
    const pcb=pcbSummary(s,m,run);
    const lines=['# Engineering Design Report — '+s.name,'',
      '- **Components**: '+m.parts.length+' · **Nets**: '+Object.keys(m.nets).length,
      '- **Max Branch Current**: '+schFmt(pcb.maxI,'A')+' · **Total Dissipation**: '+schFmt(pcb.totP,'W'),'',
      '## Design Review Checklist','','| Check | Status | Finding |','|---|---|---|',
      ...rev.map(r=>'| '+(r.check||'Check')+' | '+String(r.status||'Info').toUpperCase()+' | '+(r.text||'')+' |'),'',
      '## DC Operating Point & Stress','','| Ref | Type | Value | V | I | Power |','|---|---|---|---:|---:|---:|'];
    for(const p of m.parts){
      const st=StudioBench.stress(s,p,run?.bias);
      lines.push('| '+p.id+' | '+types[p.t][0]+' | '+StudioDrawing.value(p)+' | '+(st?schFmt(st.v,'V'):'—')+' | '+(st?schFmt(st.i,'A'):'—')+' | '+(st?schFmt(st.heat,'W'):'—')+' |');
    }
    return lines.join('\n')+'\n';
  }

  function projectJson(s){
    return JSON.stringify({format:'STUDIO-1',project:s},null,2);
  }

  // One-click "Simulate in Studio" circuit builders for Analog, IC and PCB Schematics
  function mkProj(name, mode, opts={}){
    const p = StudioParts.project(name);
    p.mode = mode; p.layer = 'all';
    Object.assign(p, opts);
    const add = (t,id,x,y,v,rot=0,extra={}) => { const o=create(t,id,x,y,v,rot); Object.assign(o,extra); p.parts.push(o); return o; };
    const wire = (a,b) => p.wires.push([a,b]);
    const gnd = (id,x,y,from) => { add('G',id,x,y,0,0); wire(from,id+'.a'); };
    const port = (id,x,y,lbl,from) => { add('J',id,x,y,0,0,{label:lbl}); wire(from,id+'.a'); };
    return {p, add, wire, gnd, port};
  }

  function buildFromAnalog(s, topo){
    if(topo==='tia'){
      const t = s.tia, r = anaEvaluateTia(s);
      const {p,add,wire,gnd,port} = mkProj('Analog TIA ('+t.rfKohm+'k)', 'ac', {
        start:100, end:Math.max(1e5, r.bwKhz*1000*10), drive:'I1', probes:['v:J1.a','','','']
      });
      add('I','I1',120,216,1e-6,1);
      add('C','C1',216,216,t.cinPf*1e-12,1);
      add('O','O1',360,216,1e5,0,{gbw:t.gbwMhz*1e6,sat:12});
      add('R','R1',360,120,t.rfKohm*1000,0);
      add('C','C2',360,60,r.cfOptPf*1e-12,0);
      gnd('G1',120,288,'I1.b'); gnd('G2',216,288,'C1.b'); gnd('G3',288,240,'O1.ctrl');
      wire('I1.a','C1.a'); wire('C1.a','O1.neg'); wire('O1.neg','R1.a'); wire('O1.neg','C2.a');
      wire('R1.b','O1.a'); wire('C2.b','O1.a'); port('J1',456,216,'OUT','O1.a');
      return p;
    }
    if(topo==='inamp'){
      const a = s.inamp, G = Math.max(2, a.gain);
      const {p,add,wire,gnd,port} = mkProj('Analog Gain Stage (G='+G+')', 'dc', {probes:['v:J1.a','','','']});
      add('V','V1',120,216,a.vdiffMv/1000,1);
      add('O','O1',288,216,1e5,0,{sat:Math.max(5,a.vpV)});
      add('R','R1',288,300,1000*(G-1),0);
      add('R','R2',192,348,1000,1);
      gnd('G1',120,288,'V1.b'); gnd('G2',192,420,'R2.b');
      wire('V1.a','O1.ctrl'); wire('O1.a','R1.b'); wire('R1.a','O1.neg'); wire('O1.neg','R2.a');
      port('J1',396,216,'OUT','O1.a');
      return p;
    }
    if(topo==='smps'){
      const q = s.smps, r = anaEvaluateSmps(s);
      if(!r.lUh||q.topo==='boost') return null;
      const fsw = q.fswKhz*1000;
      const {p,add,wire,gnd,port} = mkProj('Analog '+q.topo.toUpperCase()+' Stage', 'time', {
        duration:12/fsw, probes:['v:J1.a','i:L1','','']
      });
      add('V','V1',120,216,q.voutV,1,{shape:'Pulse',offset:0,amp:q.vinV,hz:fsw,duty:Math.round(r.D*100)});
      add('L','L1',240,168,r.lUh*1e-6,0,{dcr:0.05});
      add('C','C1',348,240,q.coutUf*1e-6,1,{esr:q.esrMohm/1000});
      add('R','R1',444,240,Math.max(0.5,q.voutV/q.ioutA),1);
      gnd('G1',120,288,'V1.b'); gnd('G2',348,312,'C1.b'); gnd('G3',444,312,'R1.b');
      wire('V1.a','L1.a'); wire('L1.b','C1.a'); wire('L1.b','R1.a'); port('J1',516,168,'OUT','L1.b');
      return p;
    }
    if(topo==='adc'){
      const a = s.adc, r = anaEvaluateAdc(s);
      const {p,add,wire,gnd,port} = mkProj('SAR ADC Kickback RC', 'time', {
        duration:Math.max(1e-7, a.tacqNs*1e-9*2), probes:['v:J1.a','v:V1.a','','']
      });
      add('V','V1',120,216,a.vrefV/2,1,{shape:'Step',offset:0,amp:a.vrefV/2});
      add('R','R1',240,168,r.rfltSnap,0);
      add('C','C1',348,240,r.cfltPf*1e-12,1);
      gnd('G1',120,288,'V1.b'); gnd('G2',348,312,'C1.b');
      wire('V1.a','R1.a'); wire('R1.b','C1.a'); port('J1',420,168,'OUT','R1.b');
      return p;
    }
    if(topo==='refldo'){
      const q = s.refldo;
      const {p,add,wire,gnd,port} = mkProj('LC Pi-Filter + LDO + Ref RC', 'ac', {
        start:10, end:Math.max(1e6,q.smpsFswKhz*2000), drive:'V1', probes:['v:J1.a','','','']
      });
      add('V','V1',96,216,q.vinMinV,1);
      add('L','L1',192,168,q.piLuh*1e-6,0,{dcr:0.1});
      add('C','C1',276,240,q.piCuf*1e-6,1);
      add('R','R1',360,168,q.refRohm,0);
      add('C','C2',444,240,q.refCuf*1e-6,1);
      gnd('G1',96,288,'V1.b'); gnd('G2',276,312,'C1.b'); gnd('G3',444,312,'C2.b');
      wire('V1.a','L1.a'); wire('L1.b','C1.a'); wire('L1.b','R1.a'); wire('R1.b','C2.a');
      port('J1',516,168,'OUT','R1.b');
      return p;
    }
    // Default: Active Filter (Sallen-Key Stage 1)
    const f = s.filter, r = anaEvaluateFilter(s), st = r.stages[0];
    const {p,add,wire,gnd,port} = mkProj('Analog Filter ('+icFmt(f.f0Hz)+' Hz)', 'ac', {
      start:Math.max(1,f.f0Hz*0.05), end:f.f0Hz*20, drive:'V1', probes:['v:J1.a','','','']
    });
    add('V','V1',96,216,1,1);
    add('R','R1',192,168,st.r1,0);
    add('R','R2',300,168,st.r2,0);
    add('C','C1',300,84,st.c1Nf*1e-9,0);
    add('C','C2',372,240,st.c2Nf*1e-9,1);
    add('O','O1',456,192,1e5,0,{gbw:f.gbwMhz*1e6,sat:12});
    gnd('G1',96,288,'V1.b'); gnd('G2',372,312,'C2.b');
    wire('V1.a','R1.a'); wire('R1.b','R2.a'); wire('R1.b','C1.a'); wire('R2.b','C2.a');
    wire('R2.b','O1.ctrl'); wire('C1.b','O1.a'); wire('O1.a','O1.neg');
    port('J1',540,192,'OUT','O1.a');
    return p;
  }

  function buildFromIc(s, topo){
    if(topo==='ldo'||topo==='bgr'){
      const l = s.ldo;
      const {p,add,wire,gnd,port} = mkProj('IC '+topo.toUpperCase()+' ('+l.vout+' V)', 'dc', {probes:['v:J1.a','i:R1','','']});
      add('V','V1',120,216,l.vin,1);
      add('U','U1',264,168,l.vout,0,{drop:l.rpass*l.iload/1000,iq:l.iq*1e-6});
      add('C','C1',360,240,l.cout*1e-6,1,{esr:l.esr/1000});
      add('R','R1',456,240,Math.max(1,l.vout/(l.iload/1000)),1);
      gnd('G1',120,288,'V1.b'); gnd('G2',360,312,'C1.b'); gnd('G3',456,312,'R1.b');
      wire('V1.a','U1.ctrl'); wire('U1.a','C1.a'); wire('U1.a','R1.a'); port('J1',528,168,'OUT','U1.a');
      return p;
    }
    if(topo==='ota_miller'||topo==='ota_folded'||topo==='ota_telescopic'){
      const o = s.ota, ev = icEvaluateOta(s);
      const {p,add,wire,gnd,port} = mkProj('IC OTA ('+ev.gbwMhz.toFixed(1)+' MHz)', 'ac', {
        start:100, end:Math.max(1e6,ev.gbwMhz*1e6*10), drive:'V1', probes:['v:J1.a','','','']
      });
      add('V','V1',120,216,s.values.vdd/2,1);
      add('O','O1',276,192,Math.pow(10,ev.gainDb/20),0,{gbw:ev.gbwMhz*1e6,sat:s.values.vdd});
      add('C','C1',384,252,o.cl*1e-12,1);
      gnd('G1',120,288,'V1.b'); gnd('G2',384,324,'C1.b');
      wire('V1.a','O1.ctrl'); wire('O1.a','O1.neg'); wire('O1.a','C1.a'); port('J1',456,192,'OUT','O1.a');
      return p;
    }
    if(topo==='ota_miller_mos'){
      const v=s.values, o=s.ota, kn=Math.max(1e-4,v.kn*1e-6*(o.w1/Math.max(0.05,o.l1))), kp1=Math.max(1e-4,(v.kp||90)*1e-6*(o.w1/Math.max(0.05,o.l1))), kp2=Math.max(1e-4,(v.kp||90)*1e-6*(o.w2/Math.max(0.05,o.l2)));
      const {p,add,wire,gnd,port}=mkProj('IC Two-Stage Miller OTA ('+v.vdd+' V)','dc',{probes:['v:J1.a','i:M4','',''],layer:'icop'});
      add('V','V1',72,216,v.vdd,1); add('V','V2',72,336,v.vdd*0.55,1); add('V','V3',72,444,v.vtn+0.25,1);
      add('F','F1',240,132,kp1,0,{vt:v.vtp||0.48,w:o.w1,l:o.l1,kp:v.kp||90,lambda:v.lambda||0.08});
      add('F','F2',384,132,kp1,0,{vt:v.vtp||0.48,w:o.w1,l:o.l1,kp:v.kp||90,lambda:v.lambda||0.08});
      add('M','M1',240,276,kn,0,{vt:v.vtn,w:o.w1,l:o.l1,kp:v.kn,lambda:v.lambda||0.08});
      add('M','M2',384,276,kn,0,{vt:v.vtn,w:o.w1,l:o.l1,kp:v.kn,lambda:v.lambda||0.08});
      add('M','M3',312,408,kn,0,{vt:v.vtn,w:o.w1*2,l:o.l1,kp:v.kn,lambda:v.lambda||0.08});
      add('F','F3',552,132,kp2,0,{vt:v.vtp||0.48,w:o.w2,l:o.l2,kp:v.kp||90,lambda:v.lambda||0.08});
      add('M','M4',552,324,kn,0,{vt:v.vtn,w:o.w2,l:o.l2,kp:v.kn,lambda:v.lambda||0.08});
      add('R','Rz',456,216,Math.max(10,o.rz*1000),0);
      add('C','Cc',504,216,o.cc*1e-12,0);
      add('C','Cl',636,276,o.cl*1e-12,1);
      gnd('G1',72,276,'V1.b'); gnd('G2',72,396,'V2.b'); gnd('G3',72,504,'V3.b'); gnd('G4',312,480,'M3.b'); gnd('G5',552,396,'M4.b'); gnd('G6',636,348,'Cl.b');
      wire('V1.a','F1.b'); wire('V1.a','F2.b'); wire('V1.a','F3.b');
      wire('F1.a','F1.ctrl'); wire('F1.ctrl','F2.ctrl'); wire('F1.a','M1.a'); wire('F2.a','M2.a');
      wire('M1.b','M3.a'); wire('M2.b','M3.a'); wire('V2.a','M1.ctrl'); wire('V2.a','M2.ctrl'); wire('V3.a','M3.ctrl'); wire('V3.a','M4.ctrl');
      wire('M2.a','F3.ctrl'); wire('M2.a','Rz.a'); wire('Rz.b','Cc.a'); wire('Cc.b','F3.a');
      wire('F3.a','M4.a'); wire('F3.a','Cl.a'); port('J1',696,216,'OUT','F3.a');
      return p;
    }
    if(topo==='ota_5t'){
      const v=s.values, o=s.ota, kn=Math.max(1e-4,v.kn*1e-6*(o.w1/Math.max(0.05,o.l1))), kp=Math.max(1e-4,(v.kp||90)*1e-6*(o.w2/Math.max(0.05,o.l2)));
      const {p,add,wire,gnd,port}=mkProj('IC 5T CMOS OTA ('+v.vdd+' V)','dc',{probes:['v:J1.a','i:M3','',''],layer:'icop'});
      add('V','V1',72,216,v.vdd,1); add('V','V2',72,336,v.vdd*0.55,1); add('V','V3',72,444,v.vtn+0.25,1);
      add('F','F1',252,132,kp,0,{vt:v.vtp||0.48,w:o.w2,l:o.l2,kp:v.kp||90,lambda:v.lambda||0.08}); add('F','F2',408,132,kp,0,{vt:v.vtp||0.48,w:o.w2,l:o.l2,kp:v.kp||90,lambda:v.lambda||0.08});
      add('M','M1',252,276,kn,0,{vt:v.vtn,w:o.w1,l:o.l1,kp:v.kn,lambda:v.lambda||0.08}); add('M','M2',408,276,kn,0,{vt:v.vtn,w:o.w1,l:o.l1,kp:v.kn,lambda:v.lambda||0.08});
      add('M','M3',336,408,kn,0,{vt:v.vtn,w:o.w1*2,l:o.l1,kp:v.kn,lambda:v.lambda||0.08});
      gnd('G1',72,276,'V1.b'); gnd('G2',72,396,'V2.b'); gnd('G3',72,504,'V3.b'); gnd('G4',336,480,'M3.b');
      wire('V1.a','F1.b'); wire('V1.a','F2.b'); wire('F1.a','F1.ctrl'); wire('F1.ctrl','F2.ctrl');
      wire('F1.a','M1.a'); wire('F2.a','M2.a'); wire('M1.b','M3.a'); wire('M2.b','M3.a');
      wire('V2.a','M1.ctrl'); wire('V2.a','M2.ctrl'); wire('V3.a','M3.ctrl');
      port('J1',492,204,'OUT','M2.a');
      return p;
    }
    if(topo==='mirror'){
      const v = s.values, kp = Math.max(1e-4,v.kn*1e-6*(v.w/Math.max(0.05,v.l)));
      const {p,add,wire,gnd,port} = mkProj('IC NMOS Current Mirror ('+v.w+'/'+v.l+' µm)', 'dc', {probes:['v:J1.a','i:R1','',''],layer:'icop'});
      add('V','V1',96,216,v.vdd,1);
      add('R','Rref',216,120,Math.max(100,(v.vdd-v.vtn-0.3)/Math.max(1e-5,(v.iref||100)*1e-6)),1);
      add('M','M1',216,252,kp,0,{vt:v.vtn,w:v.w,l:v.l,kp:v.kn,lambda:v.lambda||0.08});
      add('R','R1',384,120,Math.max(100,v.rd*1000),1);
      add('M','M2',384,252,kp*(v.mult||2),0,{vt:v.vtn,w:v.w,l:v.l,mult:v.mult||2,kp:v.kn,lambda:v.lambda||0.08});
      gnd('G1',96,288,'V1.b'); gnd('G2',216,336,'M1.b'); gnd('G3',384,336,'M2.b');
      wire('V1.a','Rref.a'); wire('V1.a','R1.a'); wire('Rref.b','M1.a'); wire('M1.a','M1.ctrl');
      wire('M1.ctrl','M2.ctrl'); wire('R1.b','M2.a'); port('J1',468,204,'OUT','M2.a');
      return p;
    }
    // CMOS Inverter / Active-Load Stage (NMOS + PMOS)
    const v = s.values;
    const {p,add,wire,gnd,port} = mkProj('IC CMOS Active-Load ('+topo+')', 'dc', {probes:['v:J1.a','i:M1','',''],layer:'icop'});
    add('V','V1',96,216,v.vdd,1);
    add('V','V2',96,336,Math.min(v.vdd,v.vtn+0.35),1);
    add('F','F1',276,144,Math.max(1e-4,(v.kp||90)*1e-6*(v.w*2/Math.max(0.05,v.l))),0,{vt:v.vtp||0.5,w:v.w*2,l:v.l,kp:v.kp||90,lambda:v.lambda||0.08});
    add('M','M1',276,288,Math.max(1e-4,v.kn*1e-6*(v.w/Math.max(0.05,v.l))),0,{vt:v.vtn,w:v.w,l:v.l,kp:v.kn,lambda:v.lambda||0.08});
    gnd('G1',96,276,'V1.b'); gnd('G2',96,396,'V2.b'); gnd('G3',276,360,'M1.b');
    wire('V1.a','F1.b'); wire('F1.a','M1.a'); wire('V2.a','M1.ctrl'); wire('V2.a','F1.ctrl');
    port('J1',372,216,'OUT','M1.a');
    return p;
  }

  function buildFromPcb(s, topo){
    if(topo==='pdn'){
      const v = s.values;
      const {p,add,wire,gnd,port} = mkProj('PCB PDN Decoupling', 'ac', {
        start:1000, end:1e8, drive:'V1', probes:['v:J1.a','','','']
      });
      add('V','V1',96,216,v.volts,1);
      add('R','R1',180,168,Math.max(0.001,v.feedR/1000),0);
      add('L','L1',276,168,Math.max(1e-10,v.feedL*1e-9),0);
      add('C','C1',360,240,Math.max(1e-9,v.ca*v.na*1e-6),1,{esr:v.ra/1000/Math.max(1,v.na),esl:v.la*1e-9/Math.max(1,v.na)});
      add('C','C2',444,240,Math.max(1e-10,v.cb*v.nb*1e-6),1,{esr:v.rb/1000/Math.max(1,v.nb),esl:v.lb*1e-9/Math.max(1,v.nb)});
      add('R','R2',528,240,Math.max(0.2,v.volts/Math.max(0.1,v.amps)),1);
      gnd('G1',96,288,'V1.b'); gnd('G2',360,312,'C1.b'); gnd('G3',444,312,'C2.b'); gnd('G4',528,312,'R2.b');
      wire('V1.a','R1.a'); wire('R1.b','L1.a'); wire('L1.b','C1.a'); wire('L1.b','C2.a'); wire('L1.b','R2.a');
      port('J1',588,168,'OUT','L1.b');
      return p;
    }
    if(topo==='rf_match'){
      const rf = s.rf, r = boardEvaluateRf(s);
      const f0 = rf.fMhz*1e6;
      const {p,add,wire,gnd,port} = mkProj('PCB RF L-Match ('+rf.fMhz+' MHz)', 'ac', {
        start:f0*0.2, end:f0*3, drive:'V1', probes:['v:J1.a','','','']
      });
      add('V','V1',96,216,1,1);
      add('R','R1',192,168,rf.zs,0);
      add('L','L1',288,168,r.lpL_nH*1e-9,0);
      add('C','C1',372,240,r.lpC_pF*1e-12,1);
      add('R','R2',468,240,rf.zl,1);
      gnd('G1',96,288,'V1.b'); gnd('G2',372,312,'C1.b'); gnd('G3',468,312,'R2.b');
      wire('V1.a','R1.a'); wire('R1.b','L1.a'); wire('L1.b','C1.a'); wire('L1.b','R2.a');
      port('J1',540,168,'OUT','L1.b');
      return p;
    }
    // Power Delivery Tree / Rail Drop
    const rl = s.rails[s.rail] || s.rails[0];
    const rPath = Math.max(0.005, (rl.traceR+rl.viaR+rl.connR+rl.planeR)/1000);
    const {p,add,wire,gnd,port} = mkProj('PCB Rail '+rl.name+' ('+rl.volts+' V)', 'dc', {probes:['v:J1.a','i:R1','','']});
    add('V','V1',120,216,s.values.inputV,1);
    add('U','U1',240,168,rl.volts,0,{drop:0.3});
    add('R','R1',360,168,rPath,0);
    add('R','R2',456,240,Math.max(0.2,rl.volts/Math.max(0.1,rl.amps)),1);
    gnd('G1',120,288,'V1.b'); gnd('G2',456,312,'R2.b');
    wire('V1.a','U1.ctrl'); wire('U1.a','R1.a'); wire('R1.b','R2.a'); port('J1',528,168,'OUT','R1.b');
    return p;
  }

  function parseSpiceVal(tok){
    const m=String(tok).match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(meg|[tgkmunpf])?(?:ohms?|hz|[avs])?$/i);
    const mult={t:1e12,g:1e9,meg:1e6,k:1e3,m:1e-3,u:1e-6,n:1e-9,p:1e-12,f:1e-15};
    const v=m?Number(m[1])*(mult[m[2]?.toLowerCase()]||1):NaN;
    if(!Number.isFinite(v))throw Error('Invalid value '+tok);
    return v;
  }
  function readSource(part,args){
    const wave=args.match(/\b(sin|pulse|pwl)\s*\(([^)]*)\)/i);
    args=args.replace(/\b(sin|pulse|pwl)\s*\([^)]*\)/i,'').trim();
    const ac=args.match(/(?:^|\s)ac\s+(\S+)$/i);
    if(ac){
      if(parseSpiceVal(ac[1])!==1)throw Error('Only AC 1 drive is supported');
      args=args.slice(0,ac.index).trim();
    }
    if(!args&&!wave&&!ac)throw Error('Missing source value');
    part.v=args?parseSpiceVal(args.replace(/^dc\s+/i,'')):0;
    if(wave){
      const vals=wave[2].trim().split(/[,\s]+/).map(parseSpiceVal);
      const [x,y,z,tr,tf,w,t]=vals;
      part.shape=({sin:'Sine',pulse:'Pulse',pwl:'PWL'})[wave[1].toLowerCase()];
      if(part.shape==='Sine'){
        if(vals.length!==3||z<=0)throw Error('Expected SIN(offset amplitude frequency)');
        Object.assign(part,{offset:x,amp:y,hz:z});
      }else if(part.shape==='Pulse'){
        if(vals.length!==7||z!==0||!(t>0&&w>0&&w<t)||Math.max(tr,tf)>t*1e-5||Math.min(tr,tf)<0)
          throw Error('Only periodic pulses with zero delay and negligible edges are supported');
        Object.assign(part,{offset:(x+y)/2,amp:(y-x)/2,hz:1/t,duty:100*(w+tr)/t});
      }else{
        if(vals.length<4||vals.length%2)throw Error('Expected time/value pairs');
        part.pwlPts=[];
        for(let i=0;i<vals.length;i+=2){
          if(vals[i]<0||(i&&vals[i]<=vals[i-2]))throw Error('PWL times must increase');
          part.pwlPts.push(vals.slice(i,i+2));
        }
        part.pwl=vals.join(', ');
      }
      if(!args)part.v=StudioMath.wave(part,0);
    }
    return !!ac;
  }
  function importSpice(text){
    const p=StudioParts.project('Imported SPICE');
    p.mode='dc';p.layer='all';p.drive='';
    const lines=String(text).split(/\r?\n/).map(l=>l.trim());
    const netPins=new Map(),models=new Map(),ids=new Set();
    const regPin=(net,pin)=>{
      if(!/^[\w+-]{1,24}$/.test(net)||Object.hasOwn(Object.prototype,net))throw Error('Unsupported node '+net);
      const k=net.toLowerCase()==='gnd'?'0':net.toUpperCase();
      if(!netPins.has(k))netPins.set(k,[]);
      netPins.get(k).push(pin);
    };
    const num=parseSpiceVal;
    let idx=0,acDrive='';
    for(const [i,raw] of lines.entries()){
      if(/^\.end(?:\s|;|$)/i.test(raw))break;
      const model=raw.split(';')[0].trim().match(/^\.model\s+(\S+)\s+(D|NPN|PNP|NMOS|PMOS)\s*\(([^)]*)\)$/i);
      if(!model)continue;
      try{
        const name=model[1].toUpperCase(),type=model[2].toUpperCase(),values={};
        if(models.has(name))throw Error('Duplicate model '+name);
        for(const item of model[3].trim().split(/[,\s]+/).filter(Boolean)){
          const [k,v]=item.toUpperCase().split('=');
          if(!({D:['IS','BV'],NPN:['BF','IS'],PNP:['BF','IS'],NMOS:['KP','VTO','LAMBDA'],PMOS:['KP','VTO','LAMBDA']})[type].includes(k))throw Error('Unsupported model parameter '+item);
          values[k]=num(v);
        }
        if((type==='NPN'||type==='PNP')&&values.IS!=null&&values.IS!==1e-15)throw Error('Studio BJT uses IS=1e-15');
        models.set(name,{type,values});
      }catch(e){throw Error('SPICE line '+(i+1)+': '+e.message);}
    }
    for(const [i,raw] of lines.entries()){
      const line=raw.split(';')[0].trim();
      if(!line||line.startsWith('*'))continue;
      try{
        const toks=line.split(/\s+/),head=toks[0].toLowerCase();
        const ground=n=>/^(0|gnd)$/i.test(n);
        if(head==='.end')break;
        if(head==='.print'||head==='.plot'||head==='.probe')continue;
        if(head==='.model'&&models.has(toks[1]?.toUpperCase()))continue;
        if(head==='.op'){p.mode='dc';continue;}
        if(head==='.ac'&&toks.length===5&&toks[1].toLowerCase()==='dec'){
          p.mode='ac';p.start=num(toks[3]);p.end=num(toks[4]);
          if(!(num(toks[2])>0&&p.start>0&&p.end>p.start))throw Error('Invalid AC range');
          p.points=Math.max(2,Math.min(1001,1+Math.round(num(toks[2])*Math.log10(p.end/p.start))));
          continue;
        }
        if(head==='.tran'&&toks.length===3){
          p.mode='time';p.duration=num(toks[2]);
          if(!(num(toks[1])>0&&p.duration>0))throw Error('Invalid transient interval');
          continue;
        }
        let id=head.toUpperCase(),t=id[0];
        const ldo=raw.match(/;\s*Studio ideal regulator input (\S+)$/i);
        const op=/;\s*Studio opamp$/i.test(raw);
        const vccs=/;\s*Studio vccs$/i.test(raw);
        if(!/^[A-Z][\w+-]*$/.test(id)||!'RCLVIDQMEG'.includes(t)||toks.length<4)throw Error('Unsupported or incomplete statement '+id);
        if(ldo&&t==='V'){id=id.slice(1);t='U';}
        if(op&&t==='E'){id=id.slice(1);t='O';}
        if(vccs&&t==='G'){id=id.slice(1);t='H';}
        if(t==='G'&&!vccs)t='H';
        const modSpec='DQM'.includes(t)?models.get(toks.at(-1).toUpperCase()):null;
        if(t==='D'&&modSpec?.values?.BV!=null){if(id.startsWith('DZ'))id=id.slice(1);t='Z';}
        if(t==='Q'&&modSpec?.type==='PNP'){if(id.startsWith('QP'))id=id.slice(1);t='P';}
        if(t==='M'&&modSpec?.type==='PMOS'){if(id.startsWith('MF'))id=id.slice(1);t='F';}
        if(!id.startsWith(t)||ids.has(id))throw Error('Invalid or duplicate reference '+id);
        ids.add(id);
        const part=create(t,id,120+idx%4*168,168+Math.floor(idx/4)*156);
        const pin=(k,n)=>regPin(toks[n],id+'.'+k);
        pin('a',1);
        if('RCLVI'.includes(t)){
          pin('b',2);
          part.rot=ground(toks[2])||ground(toks[1])?1:0;
          if('VI'.includes(t)){
            if(readSource(part,toks.slice(3).join(' '))){
              if(acDrive)throw Error('Multiple AC drives');
              acDrive=id;
            }
            if(!p.drive)p.drive=id;
          }else{
            part.v=num(toks[3]);
            if(toks.length!==4||part.v<=0)throw Error('Expected one positive value for '+id);
          }
        }else if(t==='U'){
          if(toks.length!==5||!ground(toks[2])||toks[3].toUpperCase()!=='DC')throw Error('Invalid regulator');
          part.v=num(toks[4]);regPin(ldo[1],id+'.ctrl');
        }else if(t==='E'||t==='O'){
          if(toks.length!==6||!ground(toks[2])||(t==='E'&&!ground(toks[4])))throw Error('Unsupported gain stage');
          pin('ctrl',3);if(t==='O')pin('neg',4);
          part.v=num(toks[5]);
        }else if(t==='H'){
          if(toks.length!==6||!ground(toks[2])||!ground(toks[4]))throw Error('Unsupported VCCS');
          pin('ctrl',3);part.v=num(toks[5]);
        }else{
          const spec=models.get(toks.at(-1).toUpperCase());
          if(!spec||spec.type!==({D:'D',Z:'D',Q:'NPN',P:'PNP',M:'NMOS',F:'PMOS'})[t]||toks.length!==({D:4,Z:4,Q:5,P:5,M:6,F:6})[t])throw Error('Missing or unsupported model for '+id);
          const v=spec.values;
          if(t==='D'){pin('b',2);part.v=v.IS??1e-14;}
          else if(t==='Z'){pin('b',2);part.v=v.BV??5.1;}
          else{
            pin('ctrl',2);pin('b',3);
            if(t==='Q'||t==='P')part.v=v.BF??100;
            else{
              if(toks[3].toUpperCase()!==toks[4].toUpperCase())throw Error('MOS bulk must connect to source');
              part.v=v.KP??2e-5;part.vt=v.VTO??0;if(v.LAMBDA!=null)part.lambda=v.LAMBDA;
            }
          }
        }
        p.parts.push(part);idx++;
      }catch(e){throw Error('SPICE line '+(i+1)+': '+e.message);}
    }
    p.drive=acDrive||p.drive;
    if(!p.parts.length)throw Error('No supported SPICE components found.');

    // Attach ground symbols to every '0' pin
    let gi=1,ji=1;
    for(const pin of (netPins.get('0')||[])){
      const pid=pin.split('.')[0],part=p.parts.find(o=>o.id===pid);
      const gid='G'+(gi++);
      p.parts.push(create('G',gid,part.x,part.y+84,0,0));
      p.wires.push([pin,gid+'.a']);
    }
    // Wire shared non-ground nets and add named ports
    let outPin='';
    for(const [net,pins] of netPins){
      if(net==='0')continue;
      for(let i=1;i<pins.length;i++)p.wires.push([pins[i-1],pins[i]]);
      if(pins.length){
        const pid=pins[0].split('.')[0],part=p.parts.find(o=>o.id===pid);
        const jid='J'+(ji++);
        const j=create('J',jid,part.x+48,part.y-48,0,0);j.label=net.slice(0,24);
        p.parts.push(j);p.wires.push([pins[0],jid+'.a']);
        if(/OUT/i.test(net))outPin=jid+'.a';
      }
      if(!outPin&&pins.length)outPin=pins[0];
    }
    if(outPin)p.probes=['v:'+outPin,'','',''];
    return p;
  }

  function simplifiedModels(m){
    const notes={
      O:'ideal single-pole op amp',U:'ideal linear regulator',E:'ideal voltage-controlled source',
      H:'ideal transconductance (VCCS)',Q:'simplified Ebers–Moll NPN',P:'simplified Ebers–Moll PNP',
      M:'square-law NMOS',F:'square-law PMOS',D:'Shockley diode',Z:'ideal Zener breakdown diode'
    };
    return (m?.parts||[]).filter(p=>notes[p.t]).map(p=>p.id+' ('+notes[p.t]+')');
  }

  function buildFromDsp(s){
    const fc=Math.max(10,s?.iir?.fc||s?.fir?.fp||6000),fs=Math.max(fc*2,s?.fs||48000),R=1000;
    const c1=Math.SQRT2/(2*Math.PI*fc*R),c2=1/(Math.SQRT2*2*Math.PI*fc*R);
    const {p,add,wire,gnd,port}=mkProj('DSP Anti-Aliasing ('+icFmt(fc)+' Hz)','ac',{
      start:Math.max(1,fc*0.05),end:fs*2,drive:'V1',probes:['v:J1.a','','','']
    });
    add('V','V1',96,216,1,1);
    add('R','R1',192,168,R,0);add('R','R2',300,168,R,0);
    add('C','C1',300,84,c1,0);add('C','C2',372,240,c2,1);
    add('O','O1',456,192,1e5,0,{gbw:Math.max(1e6,fc*200),sat:5});
    gnd('G1',96,288,'V1.b');gnd('G2',372,312,'C2.b');
    wire('V1.a','R1.a');wire('R1.b','R2.a');wire('R1.b','C1.a');wire('R2.b','C2.a');
    wire('R2.b','O1.ctrl');wire('C1.b','O1.a');wire('O1.a','O1.neg');
    port('J1',540,192,'OUT','O1.a');
    return p;
  }

  function buildFromAnt(s){
    const f0=Math.max(1e5,(s?.fMhz||2450)*1e6),z0=Math.max(1,s?.z0||50),rl=Math.max(1,s?.smith?.rl||25);
    const hi=Math.max(z0,rl),lo=Math.min(z0,rl),Q=Math.sqrt(Math.max(0.05,hi/lo-1)),w=2*Math.PI*f0;
    const L=Q*lo/w,C=Q/(w*hi);
    const {p,add,wire,gnd,port}=mkProj('RF Match ('+icFmt(f0/1e6)+' MHz)','ac',{
      start:f0*0.25,end:f0*2.5,drive:'V1',probes:['v:J1.a','','','']
    });
    add('V','V1',96,216,1,1);
    add('R','R1',192,168,z0,0);
    add('L','L1',288,168,L,0);
    add('C','C1',372,240,C,1);
    add('R','R2',468,240,rl,1);
    gnd('G1',96,288,'V1.b');gnd('G2',372,312,'C1.b');gnd('G3',468,312,'R2.b');
    wire('V1.a','R1.a');wire('R1.b','L1.a');wire('L1.b','C1.a');wire('L1.b','R2.a');
    port('J1',540,168,'LOAD','L1.b');
    return p;
  }

  function buildFromRfFilter(s){
    const ev=antEvaluateRfFilter(s), f0=Math.max(1e5,(s?.fMhz||2450)*1e6), z0=Math.max(1,s?.z0||50);
    const {p,add,wire,gnd,port}=mkProj('RF '+ev.order+'th '+ev.proto.toUpperCase()+' LPF ('+icFmt(s.fMhz)+' MHz)','ac',{
      start:f0*0.1,end:f0*4,drive:'V1',probes:['v:J1.a','','','']
    });
    add('V','V1',72,216,1,1);gnd('G1',72,288,'V1.b');
    add('R','R1',156,168,z0,0);wire('V1.a','R1.a');
    let prev='R1.b', x=240, ci=1, li=1, gi=2;
    ev.elems.forEach(el=>{
      if(el.kind==='C'){
        const id='C'+(ci++), gid='G'+(gi++);
        add('C',id,x,240,el.val,1);gnd(gid,x,312,id+'.b');wire(prev,id+'.a');
      }else{
        const id='L'+(li++);
        add('L',id,x+48,168,el.val,0);wire(prev,id+'.a');prev=id+'.b';x+=120;
      }
    });
    const gid='G'+(gi++);
    add('R','R2',x+60,240,z0,1);gnd(gid,x+60,312,'R2.b');wire(prev,'R2.a');
    port('J1',x+120,168,'OUT','R2.a');
    return p;
  }

  function buildFromDspAaf(dsp){
    const fs=Math.max(100,dsp?.fs||48000),fc=Math.max(10,Math.min(fs*0.45,dsp?.fir?.fp||Math.round(fs/6)));
    const R=1000,C1=Math.SQRT2/(2*Math.PI*fc*R),C2=1/(Math.SQRT2*2*Math.PI*fc*R);
    const {p,add,wire,gnd,port}=mkProj('DSP AAF ('+schFmt(fc,'Hz')+' · fs='+schFmt(fs,'Hz')+')','ac',{
      start:Math.max(1,fc*0.05),end:Math.max(fc*20,fs*2.5),points:81,drive:'V1',probes:['v:J1.a','v:V1.a','','']
    });
    add('V','V1',48,192,1,1);gnd('G1',48,264,'V1.b');
    add('R','R1',144,144,R,0);add('R','R2',264,144,R,0);
    add('C','C1',204,72,C1,0);add('C','C2',336,216,C2,1);gnd('G2',336,288,'C2.b');
    add('O','O1',420,144,1e5,0);
    wire('V1.a','R1.a');wire('R1.b','R2.a');wire('R1.b','C1.a');wire('C1.b','O1.a');
    wire('R2.b','C2.a');wire('R2.b','O1.ctrl');wire('O1.a','O1.neg');
    port('J1',504,144,'OUT','O1.a');
    return p;
  }

  function insertSheet(dest,src){
    const minX=Math.min(...src.parts.map(p=>p.x),0),minY=Math.min(...src.parts.map(p=>p.y),0);
    return insertBlock(dest,{
      parts:src.parts.map(p=>[p.t,p.id,p.x-minX,p.y-minY,p.v,p.rot,p.label||'']),
      wires:clone(src.wires)
    });
  }

  function xschemSch(s,m){
    const symMap={R:'devices/res.sym',C:'devices/capa.sym',L:'devices/ind.sym',V:'devices/vsource.sym',I:'devices/isource.sym',
      D:'devices/diode.sym',Z:'devices/diode.sym',Q:'devices/npn.sym',P:'devices/pnp.sym',
      M:'devices/nmos4.sym',F:'devices/pmos4.sym',G:'devices/gnd.sym',J:'devices/lab_pin.sym',O:'devices/ampli.sym',U:'devices/vsource.sym',E:'devices/vcvs.sym',H:'devices/vccs.sym'};
    const lines=['v {xschem version=3.4.5 file_version=1.2}','G {}','K {}','V {}','S {}','E {}'];
    for(const p of s.parts){
      const x=Math.round(p.x/12)*20, y=Math.round(p.y/12)*20, sym=symMap[p.t]||'devices/res.sym';
      const attr=p.t==='G'?'lab=GND':p.t==='J'?'lab='+(p.label||p.id):
        'MF'.includes(p.t)?'name='+p.id+(p.w&&p.l?' W='+p.w+'u L='+p.l+'u m='+(p.mult||1):' value='+p.v)+(p.match?' match='+p.match:''):
        'name='+p.id+' value='+p.v;
      lines.push('C {'+sym+'} '+x+' '+y+' '+(p.rot||0)+' '+(p.flip?1:0)+' {'+attr+'}');
    }
    for(const w of s.wires){
      const pts=StudioDrawing.route(s,m,w), net=m.names[w[0]];
      for(let i=1;i<pts.length;i++){
        const [x1,y1]=pts[i-1],[x2,y2]=pts[i];
        lines.push('N '+Math.round(x1/12)*20+' '+Math.round(y1/12)*20+' '+Math.round(x2/12)*20+' '+Math.round(y2/12)*20+' { lab='+net+' }');
      }
    }
    return lines.join('\n')+'\n';
  }

  function ltspiceAsc(s,m){
    const sc=v=>Math.round(v/12)*16;
    const symMap={R:'res',C:'cap',L:'ind',D:'diode',Z:'zener',Q:'npn',P:'pnp',M:'nmos',F:'pmos',V:'voltage',I:'current',O:'Opamps\\\\UniversalOpamp2',U:'voltage',E:'e',H:'g'};
    const lines=['Version 4','SHEET 1 1200 800'];
    for(const w of s.wires){
      const pts=StudioDrawing.route(s,m,w);
      for(let i=1;i<pts.length;i++) lines.push('WIRE '+sc(pts[i-1][0])+' '+sc(pts[i-1][1])+' '+sc(pts[i][0])+' '+sc(pts[i][1]));
    }
    for(const p of s.parts){
      const x=sc(p.x),y=sc(p.y);
      if(p.t==='G'){lines.push('FLAG '+x+' '+y+' 0');continue;}
      if(p.t==='J'){if(p.label)lines.push('FLAG '+x+' '+y+' '+p.label);continue;}
      lines.push('SYMBOL '+(symMap[p.t]||'res')+' '+x+' '+y+' R'+((p.rot||0)*90));
      lines.push('SYMATTR InstName '+p.id);
      const val='VI'.includes(p.t)&&p.shape==='Sine'?'SINE('+(p.offset||0)+' '+(p.amp||1)+' '+(p.hz||1000)+')':String(p.v);
      lines.push('SYMATTR Value '+val);
    }
    const cmd=s.mode==='ac'?'.ac dec 40 '+(s.start||10)+' '+(s.end||1e6):s.mode==='time'?'.tran '+(s.duration||1e-3):s.mode==='temp'?'.step temp '+(s.tLo??-40)+' '+(s.tHi??125)+' 25':'.op';
    lines.push('TEXT 32 32 Left 2 !'+cmd);
    return lines.join('\n')+'\n';
  }

  function fabBomCsv(s){
    const defPkg={R:'0603',C:'0603',L:'1210',D:'SOD-123',Z:'SOD-123',Q:'SOT-23',P:'SOT-23',M:'SOT-23',F:'SOT-23',U:'SOT-223',O:'SOIC-8',E:'IC',H:'IC'};
    const groups=new Map();
    for(const p of s.parts){
      if('GJVI'.includes(p.t))continue;
      const comment=StudioDrawing.value(p), fp=p.pkg||defPkg[p.t]||'SMD', mpn=p.mpn||'';
      const key=comment+'|'+fp+'|'+mpn;
      if(!groups.has(key))groups.set(key,{comment,fp,mpn,refs:[]});
      groups.get(key).refs.push(p.id);
    }
    const rows=[['Comment','Designator','Footprint','Quantity','MPN / LCSC']];
    for(const g of groups.values()) rows.push([g.comment,g.refs.join(', '),g.fp,String(g.refs.length),g.mpn]);
    return rows.map(r=>r.map(v=>csvField(v)).join(',')).join('\n')+'\n';
  }

  function touchstoneS2p(s,m,run){
    let acRun=s.mode==='ac'&&run?.points?.length?run:null;
    if(!acRun){
      const drv=s.parts.find(p=>'VI'.includes(p.t))?.id;
      if(drv){
        try{
          const cs=clone(s);cs.mode='ac';cs.drive=drv;cs.start=cs.start||100;cs.end=cs.end||1e7;cs.points=41;
          if(!cs.probes.some(Boolean)){const first=Object.keys(m.nets).find(n=>n!=='0');if(first)cs.probes[0]='v:'+m.groups.get(first)[0];}
          acRun=StudioMath.calculate(cs,connect(cs));
        }catch{}
      }
    }
    const lines=['! Touchstone S2P — '+(s.name||'Schematic Studio'),'# Hz S DB R 50','! Freq(Hz) S11_dB S11_deg S21_dB S21_deg S12_dB S12_deg S22_dB S22_deg'];
    const ch=acRun?.points?.[0]?.values.findIndex(Boolean)??-1;
    if(acRun&&ch>=0){
      for(const pt of acRun.points){
        const [mag,ph]=pt.values[ch];
        const s21Db=20*Math.log10(Math.max(1e-6,mag));
        const s11Db=20*Math.log10(Math.max(1e-4,Math.sqrt(Math.max(1e-8,1-Math.min(0.9999,mag*mag)))));
        lines.push([pt.x.toExponential(5),s11Db.toFixed(3),'0.000',s21Db.toFixed(3),ph.toFixed(3),'-60.000','0.000',s11Db.toFixed(3),'0.000'].join(' '));
      }
    }else lines.push('1.00000e+3 -20.000 0.000 0.000 0.000 -60.000 0.000 -20.000 0.000');
    return lines.join('\n')+'\n';
  }

  function importLtspiceAsc(text){
    const raw=String(text||'').split(/\r?\n/), un=v=>Math.round(v/16)*12;
    const mapT=s=>{const l=s.toLowerCase();if(l.includes('opamp'))return 'O';if(l.includes('nmos'))return 'M';if(l.includes('pmos'))return 'F';if(l.includes('npn'))return 'Q';if(l.includes('pnp'))return 'P';if(l.includes('zener'))return 'Z';if(l.includes('diode'))return 'D';if(l.includes('volt'))return 'V';if(l.includes('curr'))return 'I';if(l.includes('cap'))return 'C';if(l.includes('ind'))return 'L';return 'R';};
    const parts=[], segs=[], flags=[];
    let cur=null, mode='dc', dur=1e-3, fLo=10, fHi=1e6;
    for(const line of raw){
      const t=line.trim();if(!t)continue;
      const p=t.split(/\s+/);
      if(p[0]==='WIRE'&&p.length>=5){segs.push([[un(+p[1]),un(+p[2])],[un(+p[3]),un(+p[4])]]);continue;}
      if(p[0]==='FLAG'&&p.length>=4){flags.push({x:un(+p[1]),y:un(+p[2]),name:p[3]});continue;}
      if(p[0]==='SYMBOL'&&p.length>=5){
        const pt=mapT(p[1]), rot=Math.round((parseInt(p[4].replace(/\D/g,''),10)||0)/90)%4;
        cur=create(pt,pt+(parts.length+1),un(+p[2]),un(+p[3]),types[pt][2],rot);
        parts.push(cur);continue;
      }
      if(p[0]==='SYMATTR'&&cur&&p.length>=3){
        const val=t.slice(t.indexOf(p[1])+p[1].length).trim();
        if(p[1]==='InstName')cur.id=val.replace(/[^A-Za-z0-9_]/g,'')||cur.id;
        else if(p[1]==='Value'){
          const sm=/SINE\(\s*([^\s)]+)\s+([^\s)]+)\s+([^\s)]+)/i.exec(val);
          if(sm&&'VI'.includes(cur.t)){cur.shape='Sine';cur.offset=StudioDesign.parse(sm[1])||0;cur.amp=StudioDesign.parse(sm[2])||1;cur.hz=StudioDesign.parse(sm[3])||1000;cur.v=cur.offset;}
          else{const nv=StudioDesign.parse(val);if(Number.isFinite(nv))cur.v=nv;}
        }
      }
      if(p[0]==='TEXT'&&t.includes('!')){
        const cmd=t.slice(t.indexOf('!')+1).trim();
        const tm=/^\.tran\s+([^\s]+)/i.exec(cmd), am=/^\.ac\s+\S+\s+\S+\s+([^\s]+)\s+([^\s]+)/i.exec(cmd);
        if(tm){mode='time';dur=StudioDesign.parse(tm[1])||dur;}
        else if(am){mode='ac';fLo=StudioDesign.parse(am[1])||fLo;fHi=StudioDesign.parse(am[2])||fHi;}
      }
    }
    if(!parts.length)throw Error('No LTspice SYMBOL entries found in .asc text.');
    let gi=1, ji=1;
    for(const f of flags){
      if(f.name==='0')parts.push(create('G','G'+(gi++),f.x,f.y,0,0));
      else{const j=create('J','J'+(ji++),f.x,f.y,0,0);j.label=f.name;parts.push(j);}
    }
    const par=new Map(), key=([x,y])=>x+','+y;
    const find=k=>{if(!par.has(k))par.set(k,k);let r=k;while(par.get(r)!==r)r=par.get(r);while(par.get(k)!==r){const n=par.get(k);par.set(k,r);k=n;}return r;};
    const uni=(a,b)=>par.set(find(a),find(b));
    for(const [a,b] of segs)uni(key(a),key(b));
    const groups=new Map();
    for(const p of parts){
      const px=StudioParts.pins(p);
      for(const [pk,xy] of Object.entries(px)){
        let r=find(key(xy));
        if(!segs.length&&!flags.length)continue;
        if(!groups.has(r))groups.set(r,[]);
        groups.get(r).push(p.id+'.'+pk);
      }
    }
    const wires=[];
    for(const g of groups.values())for(let i=1;i<g.length;i++)wires.push([g[0],g[i]]);
    const drv=parts.find(p=>'VI'.includes(p.t))?.id||'';
    return {name:'Imported LTspice',mode,duration:dur,start:fLo,end:fHi,points:61,drive:drv,tol:1e-3,trigger:'Free',active:0,threshold:0,layer:'off',probes:['','','',''],parts,wires,targets:[]};
  }

  function pythonNgspice(s,m){
    const deck=spice(s,m).trim();
    return `#!/usr/bin/env python3
"""Batch ngspice verification script — ${s.name||'Schematic Studio'}"""
import subprocess, tempfile, pathlib, sys

NETLIST = r"""
${deck}
"""

def main():
    with tempfile.TemporaryDirectory() as td:
        cir = pathlib.Path(td) / "circuit.cir"
        cir.write_text(NETLIST + "\\n", encoding="utf-8")
        res = subprocess.run(["ngspice", "-b", str(cir)], capture_output=True, text=True)
        print(res.stdout)
        if res.returncode != 0:
            print(res.stderr, file=sys.stderr)
            sys.exit(res.returncode)

if __name__ == "__main__":
    main()
`;
  }

  function kicadNetlist(s,m){
    const defPkg={R:'0603',C:'0603',L:'1210',D:'SOD-123',Z:'SOD-123',Q:'SOT-23',P:'SOT-23',M:'SOT-23',F:'SOT-23',U:'SOT-223',O:'SOIC-8'};
    const comps=s.parts.filter(p=>!'GJ'.includes(p.t)).map(p=>'    (comp (ref "'+p.id+'") (value '+JSON.stringify(StudioDrawing.value(p))+') (footprint '+JSON.stringify(p.pkg||defPkg[p.t]||'SMD')+'))');
    let code=1;
    const nets=[];
    for(const [net,pins] of m.groups){
      const nodes=pins.map(pin=>{
        const [ref,pk]=pin.split('.'), part=s.parts.find(o=>o.id===ref);
        if(!part||'GJ'.includes(part.t))return null;
        const pnum=Object.keys(StudioParts.pins(part)).indexOf(pk)+1;
        return '      (node (ref "'+ref+'") (pin "'+(pnum||1)+'"))';
      }).filter(Boolean);
      if(nodes.length)nets.push('    (net (code "'+(code++)+'") (name '+JSON.stringify(net)+')\n'+nodes.join('\n')+')');
    }
    return '(export (version "E")\n  (design (source '+JSON.stringify(s.name||'Schematic Studio')+') (tool "Schematic Studio"))\n  (components\n'+comps.join('\n')+'\n  )\n  (nets\n'+nets.join('\n')+'\n  )\n)\n';
  }

  function importKicadSch(text){
    let src=String(text||'');
    const ls=src.indexOf('(lib_symbols');
    if(ls>=0){
      let dep=0, end=ls;
      for(let i=ls;i<src.length;i++){if(src[i]==='(')dep++;else if(src[i]===')'&&--dep===0){end=i+1;break;}}
      src=src.slice(0,ls)+src.slice(end);
    }
    const un=v=>Math.round(v*12/1.27/12)*12;
    const mapT=lib=>{
      const m=/^Studio:([A-Z])(\d)/.exec(lib);
      if(m&&types[m[1]])return [m[1],+m[2]%4];
      const l=lib.toLowerCase();
      if(l.includes('gnd'))return ['G',0];
      if(l.includes('opamp')||l.includes('amplifier'))return ['O',0];
      if(l.includes('nmos'))return ['M',0];
      if(l.includes('pmos'))return ['F',0];
      if(l.includes('npn'))return ['Q',0];
      if(l.includes('pnp'))return ['P',0];
      if(l.includes('zener'))return ['Z',0];
      if(l.includes('diode')||l.endsWith(':d'))return ['D',0];
      if(l.includes('vsource')||l.includes('vdc'))return ['V',1];
      if(l.includes('isource')||l.includes('idc'))return ['I',1];
      if(l.endsWith(':c')||l.includes('cap'))return ['C',0];
      if(l.endsWith(':l')||l.includes('ind'))return ['L',0];
      return ['R',0];
    };
    const parts=[], segs=[], labels=[];
    for(const m of src.matchAll(/\(wire\s+\(pts\s+\(xy\s+([-\d.]+)\s+([-\d.]+)\)\s+\(xy\s+([-\d.]+)\s+([-\d.]+)\)\)/g)){
      segs.push([[un(+m[1]),un(+m[2])],[un(+m[3]),un(+m[4])]]);
    }
    for(const m of src.matchAll(/\(label\s+"([^"]+)"\s+\(at\s+([-\d.]+)\s+([-\d.]+)/g)){
      labels.push({name:m[1],x:un(+m[2]),y:un(+m[3])});
    }
    let idx=0;
    while((idx=src.indexOf('(symbol ',idx))>=0){
      let dep=0, end=idx;
      for(let i=idx;i<src.length;i++){if(src[i]==='(')dep++;else if(src[i]===')'&&--dep===0){end=i+1;break;}}
      const blk=src.slice(idx,end); idx=end;
      const lib=/\(lib_id\s+"([^"]+)"\)/.exec(blk)?.[1], at=/\(at\s+([-\d.]+)\s+([-\d.]+)(?:\s+([-\d.]+))?\)/.exec(blk);
      if(!lib||!at)continue;
      const [pt,defRot]=mapT(lib);
      const ref=/\(property\s+"Reference"\s+"([^"]+)"/.exec(blk)?.[1]||pt+(parts.length+1);
      const valStr=/\(property\s+"Value"\s+"([^"]+)"/.exec(blk)?.[1]||'';
      const nv=StudioDesign.parse(valStr.replace(/[ΩFHVAs°]/g,''));
      const rot=lib.startsWith('Studio:')?defRot:Math.round((+(at[3]||0))/90)%4;
      const p=create(pt,ref.replace(/[^A-Za-z0-9_]/g,'')||pt+(parts.length+1),un(+at[1]),un(+at[2]),Number.isFinite(nv)?nv:types[pt][2],rot);
      parts.push(p);
    }
    if(!parts.length)throw Error('No KiCad (symbol ...) entries found in .kicad_sch text.');
    let gi=1, ji=1;
    for(const lb of labels){
      if(lb.name==='0'||lb.name==='GND')parts.push(create('G','G'+(gi++),lb.x,lb.y,0,0));
      else{const j=create('J','J'+(ji++),lb.x,lb.y,0,0);j.label=lb.name;parts.push(j);}
    }
    const par=new Map(), key=([x,y])=>x+','+y;
    const find=k=>{if(!par.has(k))par.set(k,k);let r=k;while(par.get(r)!==r)r=par.get(r);while(par.get(k)!==r){const n=par.get(k);par.set(k,r);k=n;}return r;};
    const uni=(a,b)=>par.set(find(a),find(b));
    for(const [a,b] of segs)uni(key(a),key(b));
    const groups=new Map();
    for(const p of parts){
      for(const [pk,xy] of Object.entries(StudioParts.pins(p))){
        const r=find(key(xy));
        if(!groups.has(r))groups.set(r,[]);
        groups.get(r).push(p.id+'.'+pk);
      }
    }
    const wires=[];
    for(const g of groups.values())for(let i=1;i<g.length;i++)wires.push([g[0],g[i]]);
    const drv=parts.find(p=>'VI'.includes(p.t))?.id||'';
    return {name:'Imported KiCad',mode:'dc',duration:1e-3,start:10,end:1e6,points:61,drive:drv,tol:1e-3,trigger:'Free',active:0,threshold:0,layer:'off',probes:['','','',''],parts,wires,targets:[]};
  }

  return {blocks,customBlocks,saveCustomBlock,insertBlock,insertSheet,pcbSummary,sendToPcb,kicadSch,importKicadSch,kicadNetlist,xschemSch,ltspiceAsc,importLtspiceAsc,spice,pythonNgspice,bomCsv,fabBomCsv,touchstoneS2p,reportMd,projectJson,
    buildFromAnalog,buildFromIc,buildFromPcb,buildFromDsp,buildFromDspAaf,buildFromAnt,buildFromRfFilter,importSpice,simplifiedModels};
})();
