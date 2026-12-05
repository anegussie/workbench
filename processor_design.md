# Single-Cycle 32-bit RISC Processor - Design Document

Version: 0.1 (Draft - steps 1-3)
Status: In progress

## Table of Contents

1. Introduction & Architecture Overview
2. ISA Reference
3. Memory Map
4. Datapath Design
5. Control Unit
6. Instruction Examples
7. Verification

## 1. Introduction & Architecture Overview

### 1.1 Purpose

This document specifies a single-cycle 32-bit RISC processor with a MIPS-like instruction set architecture (ISA). The goal is a clear, minimal reference design that demonstrates the full instruction execution pipeline: fetch, decode, execute, and write-back stages occurring within a single clock cycle. The processor serves as a self-contained educational and engineering baseline: it is simple enough to implement, simulate, and verify, yet complete enough to run real machine code over a 32-bit register file and a simple memory bus.

### 1.2 Single-Cycle Single-Stage Design

The processor is a single-cycle design, meaning every instruction completes all of its operations within one clock cycle. No instruction register is held across cycles. During each cycle the processor performs, in sequence within the cycle, the following logical operations:

- FETCH: the instruction word is read from the instruction memory (instruction memory) based on the PC.
- DECODE: the instruction's fields (opcode, registers, immediate) are identified and control signals are generated.
- EXECUTE: the datapath performs the required arithmetic (ALU), register read, and memory access (load/store) if applicable.
- WRITE-BACK: the result is written back to the appropriate register and the PC is updated for the next instruction.

This single-stage (single-cycle) architecture prioritizes simplicity, low control logic complexity, and straightforward verifiability over throughput. The cost is that each cycle executes exactly one instruction, and the cycle time must accommodate the longest instruction path (for example, a memory load/store with PC increment). No pipelining is present.

### 1.3 32-bit Datapath Concept

All primary datapath elements operate on 32-bit values:

- 32 general-purpose registers (R0 through R31), each 32 bits wide. R0 is conventionally wired to zero so that reads from R0 always yield 0.
- A Program Counter (PC), 32 bits, which holds the address of the next instruction to fetch. The instruction memory interface is a 32-bit read data bus with a 32-bit read address.
- A 32-bit instruction word format: a MIPS-like layout with 6-bit opcode, 5-bit register fields, 5-bit register fields, and an extended immediate/field depending on instruction class.
- ALU: 32-bit wide, supporting a range of logical and arithmetic operations (e.g., add, subtract, AND, OR, XOR, shifts, branches).
- Memory bus: 32-bit wide address and 32-bit data, supporting instruction fetch and data load/store.
- Register file: 32-bit data ports, 32-bit address ports (register number), for up to two read ports and one write port per cycle.

The datapath connects instruction memory, the register file, the ALU, and data memory into a single-stage path that is controlled by control unit logic generated from the decoded instruction. The design uses a 32-bit immediate (or zero-extended) as appropriate per instruction class, maintaining uniform 32-bit widths for data, addresses, and registers throughout.

