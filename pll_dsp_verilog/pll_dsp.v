`timescale 1ns / 1ps
// ============================================================================
// Digital Phase-Locked Loop (PLL) - Top Level
// ============================================================================
// A fully parameterized digital PLL for DSP applications.
//
// Features:
//   - Multiplicative phase detector
//   - 2nd-order PI loop filter
//   - Numerically Controlled Oscillator (NCO)
//   - Optional NFRAC divider support
//   - Lock detection flag
//
// Usage:
//   Instantiate with appropriate bit widths and coefficients.
//   Coefficients KP_VAL and KI_VAL are computed from:
//     Kp = 2*zeta*Bw / Kvco
//     Ki = 2*pi*Bw^2 / Kvco
//   where Bw = loop bandwidth, zeta = damping factor, Kvco = NCO gain.
// ============================================================================

module pll_dsp #(
    parameter N_DATA      = 32,   // data width
    parameter N_PHASE     = 32,   // phase accumulator width
    parameter N_CTRL      = 32,   // control word width
    parameter N_CO        = 32,   // NCO phase width
    parameter N_ERROR     = 33,   // phase error width (includes sign)
    parameter KP_VAL      = 32'd0,
    parameter KI_VAL      = 32'd0,
    parameter LOCK_THR    = 16    // lock threshold in phase units
)(
    input  wire                         clk,
    input  wire                         rst_n,
    input  wire                         en,
    input  wire signed [N_DATA-1:0]     ref_phase,  // reference phase input
    input  wire signed [N_DATA-1:0]     ctrl_ext,   // external control (optional)
    input  wire signed [N_DATA-1:0]     fcw,        // frequency control word
    output reg  signed [N_PHASE-1:0]    phase_out,  // NCO phase output
    output reg  signed [N_DATA-1:0]     fbk_phase,  // feedback phase
    output reg                          lock_flag,  // PLL locked indicator
    output reg  signed [N_DATA-1:0]     phase_err   // phase error (diagnostics)
);

    // Internal signals
    wire signed [N_PHASE:0] pd_phase_err;
    wire signed [N_CTRL-1:0] lf_ctrl;

    // Phase Detector
    pll_phase_detector #(
        .N_PHASE_BIT(N_PHASE)
    ) u_pd (
        .clk(clk),
        .rst_n(rst_n),
        .en(en),
        .ref_phase(ref_phase),
        .fbk_phase(fbk_phase),
        .phase_err(pd_phase_err),
        .lock_flag(lock_flag)
    );

    // Loop Filter
    pll_loop_filter #(
        .CTRL_WIDTH(N_CTRL),
        .ERROR_WIDTH(N_PHASE + 1),
        .ACC_WIDTH(N_PHASE + 16),
        .KP_Q(16),
        .KI_Q(24),
        .KP_VAL(KP_VAL),
        .KI_VAL(KI_VAL)
    ) u_lf (
        .clk(clk),
        .rst_n(rst_n),
        .en(en),
        .phase_err(pd_phase_err),
        .ctrl_out(lf_ctrl)
    );

    // NCO
    pll_nco #(
        .N_CO(N_CO),
        .CTRL_WIDTH(N_CTRL),
        .FCW_WIDTH(N_DATA)
    ) u_nco (
        .clk(clk),
        .rst_n(rst_n),
        .en(en),
        .ctrl_in(lf_ctrl),
        .fcw(fcw),
        .fcw_offset(ctrl_ext),
        .phase_out(phase_out)
    );

    // Feedback: route NCO output back
    assign fbk_phase = phase_out;

    // Phase error output (diagnostics)
    assign phase_err = pd_phase_err;

endmodule
