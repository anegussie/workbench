`timescale 1ns / 1ps
// ============================================================================
// Discrete-Time PI Loop Filter for Digital PLL
// ============================================================================
// Transfer function:
//   H(z) = Kp + Ki/(z-1)
//   u[k] = Kp * e[k] + Ki * sum(e[i])
//
// Coefficient quantization:
//   - Coefficients stored as Q-format fixed-point
//   - Internal accumulator uses wider width to minimize quantization noise
//
// Parameters:
//   CTRL_WIDTH   : width of control word output (bits)
//   ERROR_WIDTH  : width of phase error input (bits)
//   ACC_WIDTH    : accumulator width (should be > CTRL_WIDTH)
//   KP_Q         : Q-format of Kp (integer part . fractional part)
//   KI_Q         : Q-format of Ki
//   KP_VAL       : Kp value in fixed-point
//   KI_VAL       : Ki value in fixed-point
// ============================================================================

module pll_loop_filter #(
    parameter CTRL_WIDTH  = 32,
    parameter ERROR_WIDTH = 33,
    parameter ACC_WIDTH   = 48,
    parameter KP_Q        = 16,
    parameter KI_Q        = 24,
    parameter KP_VAL      = 32'd0,  // User sets: Kp = 2*zeta*Bw / Kvco
    parameter KI_VAL      = 32'd0   // User sets: Ki = 2*pi*Bw^2 / Kvco
)(
    input  wire                  clk,
    input  wire                  rst_n,
    input  wire                  en,
    input  wire signed [ERROR_WIDTH-1:0] phase_err,
    output reg  signed [CTRL_WIDTH-1:0]  ctrl_out
);

    // Accumulator: Ki * phase_err + accumulated state
    reg signed [ACC_WIDTH-1:0] acc_state;

    // Shift-based accumulation (Ki is pre-computed fixed-point)
    // acc_state[k+1] = acc_state[k] + (Ki * phase_err >> shift)
    localparam KI_SHIFT = 8;  // right-shift Ki*err product

    wire signed [ACC_WIDTH-1:0] ki_mult = phase_err << (KI_SHIFT - 16);  // approximate

    always_ff @(posedge clk) begin
        if (!rst_n) begin
            acc_state <= 0;
            ctrl_out  <= 0;
        end else if (en) begin
            // Integrator: acc += Ki * err
            acc_state <= acc_state + ki_mult;

            // Proportional: Kp * err + accumulated
            wire signed [ACC_WIDTH-1:0] prop = phase_err << (KP_Q - 1);
            wire signed [CTRL_WIDTH-1:0] raw_ctrl = (acc_state >> (ACC_WIDTH - CTRL_WIDTH)) + (prop >> (ACC_WIDTH - CTRL_WIDTH));

            // Clamp to prevent overflow
            if (raw_ctrl > {1'b0, {(CTRL_WIDTH-1){1'b1}}})
                ctrl_out <= {1'b0, {(CTRL_WIDTH-1){1'b1}}};
            else if (raw_ctrl[CTRL_WIDTH-1])  // negative
                ctrl_out <= raw_ctrl;
            else
                ctrl_out <= raw_ctrl;
        end
    end

endmodule
