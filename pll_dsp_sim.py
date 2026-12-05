#!/usr/bin/env python3
"""
Digital PLL (Phase-Locked Loop) for DSP - Pure Python Simulation
=================================================================

No external dependencies. Uses only Python standard library.

Outputs:
  - pll_results.csv     : phase error, control signal, frequencies
  - pll_bandwidth.csv   : bandwidth sweep results
  - pll_summary.txt     : summary report
"""

import math
import csv
import os

# ============================================================================
# PLL Parameters
# ============================================================================
class PLLParams:
    def __init__(self,
                 sample_rate=1e6,
                 loop_bandwidth=500,
                 damping_factor=0.707,
                 nco_gain=2 * math.pi * 10,
                 phase_bits=32,
                 nco_offset=1000,
                 input_freq=1000,
                 sim_duration=0.02):
        self.sample_rate = sample_rate
        self.loop_bandwidth = loop_bandwidth
        self.damping_factor = damping_factor
        self.nco_gain = nco_gain
        self.phase_bits = phase_bits
        self.nco_offset = nco_offset
        self.input_freq = input_freq
        self.sim_duration = sim_duration


# ============================================================================
# Phase Detector
# ============================================================================
def phase_detector(phi_ref, phi_fbk, mod=2 * math.pi):
    """Multiplicative phase detector. Wraps error to (-pi, pi]."""
    error = phi_ref - phi_fbk
    error = error - math.floor(error / mod) * mod
    if error > mod / 2:
        error -= mod
    elif error <= -mod / 2:
        error += mod
    return error


# ============================================================================
# PI Loop Filter
# ============================================================================
class PI_Filter:
    """Discrete-time PI loop filter with pre-warping.
    
    Coefficients derived from 2nd-order continuous filter:
      Hc(s) = K1 + K2/s
    discretized via bilinear transform.
    
    Standard PLL design:
      K1 = (4*zeta*Bw) / Kvco   (proportional gain)
      K2 = (2*Bw)^2 / Kvco      (integral gain)
    
    Discrete-time (with pre-warping):
      alpha = tan(pi*Bw/Fs)
      beta = alpha^2 / zeta^2
      Kp = (beta - alpha) / Kvco
      Ki = (beta + alpha - 2) / Kvco
    """
    def __init__(self, kp, ki):
        self.kp = kp
        self.ki = ki
        self.integrator = 0.0

    def step(self, error):
        self.integrator += self.ki * error
        return self.kp * error + self.integrator


# ============================================================================
# NCO (Numerically Controlled Oscillator)
# ============================================================================
class NCO:
    def __init__(self, Kvco, f0, N_bits, Fs):
        self.Kvco = Kvco
        self.f0 = f0
        self.N = 2**N_bits
        self.Fs = Fs
        self.phi = 0.0

    def step(self, ctrl):
        phi_inc = 2 * math.pi * self.f0 / self.Fs + self.Kvco * ctrl / self.Fs
        self.phi = (self.phi + phi_inc) % (2 * math.pi)
        return phi_inc


# ============================================================================
# PLL Simulation
# ============================================================================
def simulate_pll(params, ref_freq_func=None):
    """
    Run PLL simulation.
    ref_freq_func(t_idx, t) can return time-varying reference frequency.
    """
    Fs = params.sample_rate
    Bw = params.loop_bandwidth
    zeta = params.damping_factor
    Kvco = params.nco_gain
    N = params.phase_bits
    f0 = params.nco_offset

    n_samples = int(params.sim_duration * Fs)
    time = [i / Fs for i in range(n_samples)]

    # Loop filter coefficients (backward Euler discretization)
    # Continuous-time:  Hc(s) = K1 + K2/s
    #   K1 = 4*zeta*Bw / Kvco     (proportional)
    #   K2 = 4*Bw^2 / Kvco        (integral)
    # Discrete-time (backward Euler, s = (1-z^-1)/Ts):
    #   integrator[k] += Ki_raw * e[k]
    #   output = Kp_raw * e[k] + integrator[k]
    # where:
    Ts = 1.0 / Fs
    Kp_raw = 4 * zeta * Bw / Kvco
    Ki_raw = 4 * Bw**2 / Kvco * Ts

    # Components
    pi_filter = PI_Filter(Kp_raw, Ki_raw)
    nco = NCO(Kvco, f0, N, Fs)

    # Storage
    phase_err = []
    ctrl = []
    nco_freq = []
    ref_freq = []

    ref_phase = 0.0
    fbk_phase = 0.0

    # Initialize NCO to track the input frequency
    # so it starts locked
    phi_init = 2 * math.pi * f0 / Fs
    nco.phi = phi_init

    for i in range(n_samples):
        t = time[i]
        # Reference frequency (may vary)
        if ref_freq_func:
            curr_freq = ref_freq_func(i, t)
        else:
            curr_freq = params.input_freq

        # Reference phase
        ref_phase += 2 * math.pi * curr_freq / Fs

        # Phase detector
        err = phase_detector(ref_phase, fbk_phase)

        # Loop filter
        out = pi_filter.step(err)

        # NCO
        phi_inc = nco.step(out)

        # Track NCO output frequency
        nco_curr_freq = (phi_inc / (2 * math.pi)) * Fs
        nco_freq.append(nco_curr_freq)
        ref_freq.append(curr_freq)
        phase_err.append(err * 180 / math.pi)  # convert to degrees
        ctrl.append(out)

        # Feedback phase
        fbk_phase = nco.phi

    return {
        'time': time,
        'phase_err_deg': phase_err,
        'ctrl': ctrl,
        'nco_freq': nco_freq,
        'ref_freq': ref_freq,
    }


# ============================================================================
# Lock Detection
# ============================================================================
def estimate_lock_time(data, threshold_deg=1.0, window=100):
    """Find when phase error stays below threshold."""
    for i in range(len(data['phase_err_deg']) - window):
        if all(abs(e) < threshold_deg for e in data['phase_err_deg'][i:i+window]):
            return data['time'][i]
    return None


# ============================================================================
# Step Frequency Function
# ============================================================================
def step_freq_func(i, t, base_freq=1000, step=500, t_half=0.01):
    """Frequency step at t = t_half."""
    return base_freq if t < t_half else base_freq + step


# ============================================================================
# Main
# ============================================================================
if __name__ == '__main__':
    print("=" * 60)
    print("Digital PLL Simulation")
    print("=" * 60)

    base_params = PLLParams(
        sample_rate=1e6,
        loop_bandwidth=500,
        damping_factor=0.707,
        nco_gain=2 * math.pi * 10,
        phase_bits=32,
        nco_offset=1000,
        input_freq=1000,
        sim_duration=0.02,
    )

    print(f"  Sample rate    : {base_params.sample_rate:.0f} Hz")
    print(f"  Loop bandwidth : {base_params.loop_bandwidth} Hz")
    print(f"  Damping factor : {base_params.damping_factor}")
    print(f"  NCO gain (Kvco): {base_params.nco_gain:.4f} rad/s")
    print(f"  Phase bits     : {base_params.phase_bits}")
    print(f"  Input freq     : {base_params.input_freq} Hz")
    print(f"  NCO offset     : {base_params.nco_offset} Hz")
    print(f"  Sim duration   : {base_params.sim_duration*1000:.1f} ms")
    print(f"  N samples      : {int(base_params.sim_duration * base_params.sample_rate)}")
    print()

    # Test 1: Steady-state lock
    print("[Test 1] Steady-state lock (input == NCO offset)")
    data1 = simulate_pll(base_params)
    lock_t = estimate_lock_time(data1, threshold_deg=0.5, window=200)
    max_err_deg = max(abs(e) for e in data1['phase_err_deg'])
    print(f"  Lock time    : {lock_t}")
    print(f"  Max phase err: {max_err_deg:.4f} deg")

    # Write CSV for external plotting
    csv1 = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pll_results.csv')
    with open(csv1, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['time_s', 'phase_err_deg', 'ctrl', 'nco_freq_hz', 'ref_freq_hz'])
        for i in range(len(data1['time'])):
            w.writerow([f"{data1['time'][i]:.9f}",
                        f"{data1['phase_err_deg'][i]:.6f}",
                        f"{data1['ctrl'][i]:.8f}",
                        f"{data1['nco_freq'][i]:.2f}",
                        f"{data1['ref_freq'][i]:.2f}"])
    print(f"  Results written to {csv1}")

    # Test 2: Frequency step response
    print()
    print("[Test 2] Frequency step response (f_in +500 Hz at t=T/2)")
    step_func = lambda i, t: step_freq_func(i, t, base_freq=1000, step=500, t_half=0.01)
    data2 = simulate_pll(base_params, ref_freq_func=step_func)
    max_err2 = max(abs(e) for e in data2['phase_err_deg'])
    print(f"  Max phase err during step: {max_err2:.4f} deg")

    csv2 = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pll_step.csv')
    with open(csv2, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['time_s', 'phase_err_deg', 'ctrl', 'nco_freq_hz', 'ref_freq_hz'])
        for i in range(len(data2['time'])):
            w.writerow([f"{data2['time'][i]:.9f}",
                        f"{data2['phase_err_deg'][i]:.6f}",
                        f"{data2['ctrl'][i]:.8f}",
                        f"{data2['nco_freq'][i]:.2f}",
                        f"{data2['ref_freq'][i]:.2f}"])
    print(f"  Results written to {csv2}")

    # Test 3: Bandwidth sweep
    print()
    print("[Test 3] Bandwidth sweep comparison")
    bws = [100, 300, 700]
    print(f"  Testing bandwidths: {bws} Hz")

    csv3 = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pll_bandwidth.csv')
    with open(csv3, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['bw_hz', 'time_s', 'phase_err_deg', 'nco_freq_hz'])
        for bw in bws:
            params_bw = PLLParams(
                sample_rate=1e6,
                loop_bandwidth=bw,
                damping_factor=0.707,
                nco_gain=2 * math.pi * 10,
                phase_bits=32,
                nco_offset=1000,
                input_freq=1000,
                sim_duration=0.02,
            )
            d = simulate_pll(params_bw)
            max_err = max(abs(e) for e in d['phase_err_deg'])
            for i in range(len(d['time'])):
                w.writerow([bw, f"{d['time'][i]:.9f}",
                            f"{d['phase_err_deg'][i]:.6f}",
                            f"{d['nco_freq'][i]:.2f}"])
    print(f"  Bandwidth sweep results written to {csv3}")

    # Summary
    summary_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pll_summary.txt')
    with open(summary_path, 'w') as f:
        f.write("Digital PLL Simulation Summary\n")
        f.write("=" * 40 + "\n\n")
        f.write(f"Loop Bandwidth: {base_params.loop_bandwidth} Hz\n")
        f.write(f"Damping Factor: {base_params.damping_factor}\n")
        f.write(f"Phase Bits:    {base_params.phase_bits}\n\n")

        for i, bw in enumerate(bws):
            params_bw = PLLParams(
                sample_rate=1e6,
                loop_bandwidth=bw,
                damping_factor=0.707,
                nco_gain=2 * math.pi * 10,
                phase_bits=32,
                nco_offset=1000,
                input_freq=1000,
                sim_duration=0.02,
            )
            d = simulate_pll(params_bw)
            max_err = max(abs(e) for e in d['phase_err_deg'])
            lock_t = estimate_lock_time(d, threshold_deg=0.5, window=200)
            f.write(f"Bw={bw}Hz: max_err={max_err:.4f} deg, lock_time={lock_t}\n")

        max_err2 = max(abs(e) for e in data2['phase_err_deg'])
        f.write(f"\nStep Response: max_err={max_err2:.4f} deg\n")

    print(f"  Summary written to {summary_path}")
    print()

    print("Done.")
