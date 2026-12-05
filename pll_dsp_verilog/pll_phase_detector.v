`timescale 1ns / 1ps
// ============================================================================
// Digital Phase Detector (Multiplicative / XOR-equivalent)
// ============================================================================
// Computes: phase_error = ref_phase - fbk_phase
//           wraps error to [-pi, pi]
//
// Interfaces with DSP pipeline:
//   - ref_phase : N_PHASE_BIT unsigned input (fixed-point)
//   - fbk_phase : N_PHASE_BIT unsigned input (fixed-point)
//   - phase_err : SIGNED (N_PHASE_BIT+1) output
// ============================================================================

module pll_phase_detector #(
    parameter N_PHASE_BIT = 32
)(
    input  wire                     clk,
    input  wire                     rst_n,
    input  wire                     en,
    input  wire signed [N_PHASE_BIT:0] ref_phase,   // N+1 bits to hold sign
    input  wire signed [N_PHASE_BIT:0] fbk_phase,   // N+1 bits
    output reg  signed [N_PHASE_BIT:0] phase_err,
    output reg                         lock_flag
);

    // Phase error = ref - fbk
    // Wrap to [-pi, pi] => subtract multiples of 2*pi = 2^N
    wire signed [N_PHASE_BIT+1:0] diff = ref_phase - fbk_phase;

    // Normalize: wrap around 2*pi
    // Using a simple approach: if diff > pi, subtract 2*pi; if diff < -pi, add 2*pi
    wire signed [N_PHASE_BIT+1:0] pi_threshold = 1 << (N_PHASE_BIT - 1);  // = 2^(N-1)

    generate
        if (N_PHASE_BIT == 32) begin
            always_ff @(posedge clk) begin
                if (!rst_n) begin
                    phase_err <= 0;
                    lock_flag <= 0;
                end else if (en) begin
                    if (diff > pi_threshold)
                        phase_err <= diff - (32'd1 << N_PHASE_BIT);
                    else if (diff < -pi_threshold)
                        phase_err <= diff + (32'd1 << N_PHASE_BIT);
                    else
                        phase_err <= diff;
                end
            end
        end else begin
            // Generic case: use arithmetic wrapping
            always_ff @(posedge clk) begin
                if (!rst_n) begin
                    phase_err <= 0;
                    lock_flag <= 0;
                end else if (en) begin
                    phase_err <= diff - ((diff >> (N_PHASE_BIT-1)) << N_PHASE_BIT);
                    // lock when |phase_err| < LOCK_THRESHOLD
                    lock_flag <= (phase_err > -16) && (phase_err < 16);
                end
            end
        end
    endgenerate

endmodule
