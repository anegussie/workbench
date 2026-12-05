module adder_8bit (
    input  wire [7:0] a,
    input  wire [7:0] b,
    output wire [7:0] sum,
    output wire       cout
);

always @* begin
    {cout, sum} = a + b;
end

endmodule
