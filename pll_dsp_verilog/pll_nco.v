`timescale 1ns / 1ps
// ============================================================================
// Numerically Controlled Oscillator (NCO) / Digital Oscillator
// ============================================================================
// Phase accumulator with programmable frequency control word.
//
//   phase_out[k+1] = phase_out[k] + (FCW + ctrl_in)
//
// FCW (Frequency Control Word) = (F_target / F_clk) * 2^N
//
// Parameters:
//   N_CO           : phase accumulator width (28-32 bits typical)
//   CTRL_WIDTH     : width of loop filter control input
//   FCW_WIDTH      : width of frequency control word
// ============================================================================

module pll_nco #(
    parameter N_CO      = 32,
    parameter CTRL_WIDTH = 32,
    parameter FCW_WIDTH  = 32
)(
    input  wire                 clk,
    input  wire                 rst_n,
    input  wire                 en,
    input  wire signed [CTRL_WIDTH-1:0] ctrl_in,
    input  wire signed [FCW_WIDTH-1:0]  fcw,
    input  wire signed [FCW_WIDTH-1:0]  fcw_offset,
    output reg  signed [N_CO-1:0]       phase_out
);

    // Accumulator: add FCW + ctrl to current phase
    // FCW represents nominal rotation per cycle
    // ctrl_in is the loop filter output (frequency tuning)

    // Use wider adder to prevent overflow during accumulation
    localparam ADDER_WIDTH = N_CO + 2;

    wire signed [ADDER_WIDTH-1:0] phase_inc = $signed({{(ADDER_WIDTH-FCW_WIDTH){fcw[FCW_WIDTH-1]}}, fcw})
                                             + $signed({{(ADDER_WIDTH-CTRL_WIDTH){ctrl_in[CTRL_WIDTH-1]}}, ctrl_in})
                                             + $signed({{(ADDER_WIDTH-FCW_WIDTH){fcw_offset[FCW_WIDTH-1]}}, fcw_offset});

    always_ff @(posedge clk) begin
        if (!rst_n) begin
            phase_out <= 0;
        end else if (en) begin
            phase_out <= phase_inc[N_CO+1:N_CO-2];  // take top N_CO bits
        end
    end

endmodule
