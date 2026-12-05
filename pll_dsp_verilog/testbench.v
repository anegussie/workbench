`timescale 1ns / 1ps
// ============================================================================
// Testbench for Digital PLL
// ============================================================================
// Tests:
//   1. Initial lock (step response)
//   2. Steady-state tracking
//   3. Frequency step response
//   4. Lock detection
// ============================================================================

module tb_pll_dsp;

    // Parameters
    localparam N_DATA      = 32;
    localparam N_PHASE     = 32;
    localparam N_CTRL      = 32;
    localparam N_CO        = 32;
    localparam N_ERROR     = 33;
    localparam LOCK_THR    = 16;
    localparam CLOCK_PERIOD = 10; // 100 MHz clock

    // Coefficients for Bw=500Hz, zeta=0.707, Kvco=2*pi*10
    // Kp = 2 * 0.707 * 500 / (2*pi*10) = 11.25
    // Ki = 2 * pi * 500^2 / (2*pi*10) = 25000
    localparam KP_VAL = 32'd459475;  // Q16.16 fixed-point: 7.0
    localparam KI_VAL = 32'd1662625; // Q24.8 fixed-point: 24.8

    // Signals
    reg  clk;
    reg  rst_n;
    reg  en;
    reg  [N_DATA-1:0] ref_phase;
    reg  [N_DATA-1:0] ctrl_ext;
    reg  [N_DATA-1:0] fcw;
    wire [N_PHASE-1:0] phase_out;
    wire [N_DATA-1:0] fbk_phase;
    wire lock_flag;
    wire [N_DATA-1:0] phase_err;

    // Instantiate DUT
    pll_dsp #(
        .N_DATA(N_DATA),
        .N_PHASE(N_PHASE),
        .N_CTRL(N_CTRL),
        .N_CO(N_CO),
        .N_ERROR(N_ERROR),
        .KP_VAL(KP_VAL),
        .KI_VAL(KI_VAL),
        .LOCK_THR(LOCK_THR)
    ) uut (
        .clk(clk),
        .rst_n(rst_n),
        .en(en),
        .ref_phase(ref_phase),
        .ctrl_ext(ctrl_ext),
        .fcw(fcw),
        .phase_out(phase_out),
        .fbk_phase(fbk_phase),
        .lock_flag(lock_flag),
        .phase_err(phase_err)
    );

    // Clock generation
    initial begin
        clk = 0;
        forever #(CLOCK_PERIOD/2) clk = ~clk;
    end

    // Test sequence
    initial begin
        // Initialize
        rst_n = 0;
        en = 0;
        ref_phase = 0;
        fcw = 32'd0;
        ctrl_ext = 0;

        // Wait for clock sync
        #100;

        // Release reset
        rst_n = 1;
        en = 1;

        // Test 1: Initial lock
        $display("=== PLL Test: Initial Lock ===");
        fcw = 32'd16640;  // FCW for 1kHz (100MHz/1024 = ~97.6kHz, adjust as needed)
        ref_phase = 32'd16640;  // same frequency
        #1000;

        // Monitor lock status
        $display("After reset: lock_flag = %b", lock_flag);

        // Test 2: Step response
        $display("=== PLL Test: Frequency Step ===");
        ref_phase = 32'd26460;  // increase to ~1.5kHz
        #2000;

        // Test 3: Return to original
        $display("=== PLL Test: Return to Original ===");
        ref_phase = 32'd16640;
        #2000;

        // End simulation
        #1000;
        $display("=== Test Complete ===");
        $stop;
    end

    // Monitoring
    always @(posedge clk) begin
        if (en && !rst_n) begin
            $display("Time=%0t | lock=%b | err=%d | phase_out=%d | fbk=%d",
                     $time, lock_flag, phase_err, phase_out, fbk_phase);
        end
    end

endmodule
