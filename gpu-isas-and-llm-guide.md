# GPU Instruction Sets: Apple M5 vs AMD Strix Halo (RDNA 3.5) vs NVIDIA Blackwell
### And which is better for running LLMs locally

Sources used: AMD RDNA 3.5 and RDNA 4 ISA Reference Guides (extracted text at `/tmp/rdna35.txt`, `/tmp/rdna4.txt`), NVIDIA PTX ISA 9.5 (`/tmp/ptx.html`), architecture/spec pages for Apple M5, RDNA 4 and Nvidia Blackwell.

---

## 1. Three different levels of "instruction set"

| Platform | What you write | Virtual/intermediate ISA | Machine ISA executed | Publicly documented? |
|---|---|---|---|---|
| Apple M5 (Metal / MPS) | Metal Shading Language, MPS graphs, Metal 4 `Tensor` API, Core ML | Apple internal shader/ML IR (not exposed) | Proprietary Apple GPU ISA; CPU side is ARMv9.2-A AArch64 | **No** for the GPU; yes for the CPU |
| AMD Ryzen AI Max 300 "Strix Halo" (Vulkan / HIP) | GLSL/SPIR-V, HIP C++ | LLVM IR -> AMDGPU backend | RDNA 3.5 ISA, target `gfx1103` | **Yes**, full ISA Reference Guide |
| AMD RX 9000 (Vulkan / HIP) | same | same | RDNA 4 ISA, target `gfx1200` | **Yes** |
| NVIDIA Blackwell (Vulkan / CUDA) | CUDA C++, GLSL | PTX (public virtual ISA) | SASS (private) | PTX yes, SASS no |

Key point: an API (Metal, Vulkan, HIP) is not an ISA. It compiles down to a machine ISA that may or may not be published.

---

## 2. Apple M5 - what Metal and MPS actually hit

- **CPU:** ARMv9.2-A AArch64 ("super core" + efficiency cores, big.LITTLE), TSMC N3P. M5 Pro/Max use a two-die "Fusion" package. This ISA is public because it is ARM's.
- **GPU:** new-generation Apple GPU, 8/10 (base), 16/20 (Pro), 32/40 (Max) shader cores. Each shader core contains a **dedicated Neural Accelerator**. Third-generation ray tracing engine, hardware mesh shading, second-generation dynamic caching.
- **Memory:** LPDDR5X-9600 unified. Up to 153.6 GB/s (base M5), 307 GB/s (M5 Pro, 64 GB), up to 460 GB/s (32-core M5 Max) and 614 GB/s (40-core M5 Max, 128 GB).
- **Neural Engine:** separate 16-core NPU, 42 TOPS, reachable mainly via Core ML rather than general Metal compute.
- **Machine ISA:** Apple has never published a GPU instruction set. Metal shaders are compiled by the closed Metal compiler into Apple's own binary encoding. No assembler, no register docs, no opcode-level tuning possible.
- **MPS (Metal Performance Shaders):** not a JIT. It is a set of Apple-precompiled kernels (convolutions, matmul, BLAS-like ops) dispatched through an API. You never see instructions.
- **Metal 4 Tensor API:** first time Apple exposes matrix/tensor semantics directly to developers; lowers onto the per-core neural accelerators, still opaque underneath.
- **Consequence:** no ISA-level portability from AMD/Nvidia. Performance comes from Apple's compiled kernels (MPS, Metal 4 Tensor, Core ML) or hand-written Metal compute kernels (llama.cpp, MLX).

---

## 3. AMD Strix Halo - RDNA 3.5 (`gfx1103`)

Vulkan (RADv) and HIP both feed the LLVM-based AMDGPU compiler, which emits real RDNA ISA object code. AMD documents this ISA fully, so you can read encodings, assemble by hand (`radasm`), and disassemble binaries.

Structure per the official RDNA 3.5 ISA Reference Guide:

- RISC-style variable-length encodings (mostly 32-bit, some 64-bit) with modifier fields (`OPSEL`, `NEG`, `MOD`, `IMM`).
- Two register banks: **SGPR** (scalar, 32-bit, per wavefront) and **VGPR** (vector, per lane).
- Instruction classes: `SOP1/SOP2/SOPP` (scalar), `VOP1/VOP2/VOP3/VOPD` (vector, dual-issue), `MOV`, `DMA/FLAT`, `DS` (LDS/shared memory), `NSA/TEX` (texture), `IMG` (ray tracing), buffer atomics, plus rasterization pipe ops.
- **Wavefront = 64 lanes**, executed across a pair of SIMD32 units in a CU; CU-pair (WGP) scheduling appears explicitly in the scheduling tables.
- Matrix math: **dense WMMA only**:
  - `V_WMMA_F32_16X16X16_F16`
  - `V_WMMA_F32_16X16X16_BF16`
  - `V_WMMA_F16_16X16X16_F16`
  - `V_WMMA_BF16_16X16X16_BF16`
  - `V_WMMA_I32_16X16X16_IU8`
  - `V_WMMA_I32_16X16X16_IU4`
  - No FP8/BF8 operands, and no sparse multiply-accumulate opcodes in the opcode listing (the scheduling notes mention SWMMAC but no such instruction is defined).
- Ray tracing: `IMAGE_BVH_INTERSECT_RAY` (BVH4 nodes, 4-way box test) and `IMAGE_BVH64_INTERSECT_RAY`, plus LDS stack ops for BVH traversal.
- Rough size: about 1,200 detailed opcode entries.

---

## 4. RDNA 4 (`gfx1200`, RX 9000 series) deltas

Opcode numbering is reshuffled relative to 3.5, so binaries are not interchangeable (~1,264 listed opcodes vs ~1,201).

Concrete ISA-level additions:

- **FP8 / BF8 arithmetic:** `F8` type (sign + exp4 + mantissa3), `CVT*_F32_{FP8,BF8}`, `DOT4` with FP8/BF8, packed conversions.
- **Sparse WMMA:** `V_SWMMAC_F32_16X16X32_FP8_FP8`, `..._FP8_BF8`, `..._BF8_BF8`, `V_SWMMAC_I32_16X16X32_IU4`. Structured sparsity: a packed MxK/2 A-matrix represents an MxK matrix where 2 of every 4 K elements are zero, using index VGPRs. Dense WMMA also gains FP8 operand pairs.
- **Ray tracing:** adds `IMAGE_BVH8_INTERSECT_RAY` and `IMAGE_BVH_DUAL_INTERSECT_RAY` (two rays per op).
- **Sync model split:** `S_BARRIER_SIGNAL` / `S_BARRIER_WAIT` replace the single monolithic `S_BARRIER`, plus explicit counter waits: `S_WAIT_LOADCNT`, `S_WAIT_STORECNT`, `S_WAIT_EXPCNT`, `S_WAIT_DSCNT`, `S_WAIT_KMCNT`, `S_WAIT_BVHCNT`. Enables warp-specialized producer/consumer pipelines, similar in spirit to Hopper/Blackwell.
- **Dynamic VGPR allocation:** `S_ALLOC_VGPR` (absent in 3.5) lets a wavefront grow/shrink its vector register footprint at runtime.
- Legacy `CMPSWAP`-style atomic swap patterns are removed; atomic coverage is cleaner and broader.

---

## 5. NVIDIA Blackwell, for contrast

- Programming-visible ISA is **PTX**; actual machine code (SASS) is unpublished. PTX ISA 9.5 publicly describes all of Blackwell's tensor features.
- **5th-generation Tensor Cores use Tensor Memory (TMEM):** a dedicated per-SM 2-D array of 512 columns x 128 lanes x 32 bits (~256 KB), dynamically allocated by one warp in units of 32 columns (power-of-two column count). Accumulators live there instead of in thread registers.
- **New instruction family `tcgen05.*`:**
  - `tcgen05.mma`: M up to 128 (256 with `cta_group::2`, spanning two SMs), N up to 256.
  - `.kind::f16`, `.kind::tf32`, `.kind::f8f6f4` accepting `.e4m3`, `.e5m2`, `.e2m3`, `.e3m2`, `.e2m1` (MXFP4/MXFP6 microscaling formats).
  - `.block_scale` modifier for per-block exponent scaling, `.sp` sparse variants, zero-column mask descriptor.
  - Asynchronous completion via `mbarrier` or `tcgen05.wait`.
- Data movement: `tcgen05.ld/st` between registers and TMEM, `tcgen05.cp` from shared memory with optional decompression (4-bit to 8-bit, 6-bit to 8-bit).
- **Important asymmetry:** TMEM/tcgen05 is gated to the datacenter family (`sm_100a`/`sm_101a`, renamed to `sm_110a`, and the `*f` family targets). Consumer Blackwell (`sm_120a`/`sm_121a`, RTX 50 series) gets FP4/FP8 types and MMA with `.e2m1/.e2m3/.e3m2`, but keeps register-file MMA - no TMEM, no `tcgen05`. This explains most of the AI-throughput gap between an RTX 5090 and a B200-class part despite being the same generation.
- Packaging: GB100 is reticle-limit, 104 billion transistors; B200 joins two dies over NV-HBI at 10 TB/s with full cache coherence, appearing as one device to the ISA.

---

## 6. Which is better for LLMs

Short answer, for local inference today:

1. **NVIDIA Blackwell** (datacenter B200/B300; RTX 5090 if 32 GB is enough) - fastest, best software stack
2. **AMD Strix Halo** (Ryzen AI Max 300, 64-CU RDNA 3.5 iGPU, up to 128 GB unified) - best tokens-per-dollar for very large models
3. **Apple M5 Max** (40-core GPU, up to 128 GB, 614 GB/s) - best efficiency and most polished local stack, weakest raw tensor throughput
4. **M5 Pro / base M5**, and **RX 9070-class RDNA 4** - fine for 7B-14B models, not for 70B+

### Why: inference has two different bottlenecks

- **Decode (token generation)** is memory-bandwidth bound: the whole weight matrix is re-read per token. VRAM capacity and bandwidth decide everything here, not "TOPS".
- **Prefill / training / fine-tuning** is compute bound: this is where tensor-core ISA features (FP8/FP4 MMA, TMEM, sparse MMA) matter. Attention prefill scales quadratically with prompt length, so long-context workloads reward compute far more than decode does.

| Hardware | Memory | Decode behavior | ISA-level AI features | Ecosystem |
|---|---|---|---|---|
| RTX 5090 (Blackwell `sm_120`) | 32 GB GDDR7, ~1.8 TB/s | Very fast until the model exceeds 32 GB | FP8/FP4 MMA formats, but **no TMEM/tcgen05** on consumer parts | CUDA, vLLM, ExLlama, TensorRT, llama.cpp |
| B200 / datacenter Blackwell (`sm_100/110`) | 192 GB HBM3E, ~8 TB/s | Fastest available anywhere | Full `tcgen05` tensor cores, 256 KB TMEM per SM, native MXFP4/MXFP6, 2-SM paired MMA | Reference platform for all new kernels |
| Strix Halo (Ryzen AI Max+ 395) | 32/64/128 GB unified LPDDR5X, effective bandwidth in the several-hundred GB/s class | Fits 70B Q4 comfortably; respectable, not spectacular throughput | RDNA 3.5: dense WMMA F16/BF16/INT8/INT4 only - **no FP8, no sparse WMMA** | HIP/Vulkan, llama.cpp Vulkan/ROCm, Ollama, vLLM ROCm (patchier) |
| M5 Max | 128 GB unified, up to 614 GB/s | Good for 30B-70B Q4/Q5 at practical speeds; much better than M4 | Undocumented ISA; per-core Neural Accelerators via Metal 4 Tensor API / Core ML; 16-core NPU at 42 TOPS | MLX, llama.cpp Metal, Core ML - excellent and low friction, but closed |
| M5 Pro | 64 GB, 307 GB/s | Good up to roughly 30B | same | same |

### By use case

- **Largest model on one quiet machine, lowest price:** Strix Halo 128 GB. 128 GB of usable VRAM in a single $2k-class device is unmatched. Decode is bandwidth-limited, so expect roughly 10-20 tok/s on 70B Q4 rather than 50+, but you can run it at all.
- **Maximum speed, fine-tuning, batch serving, agent workloads:** NVIDIA. The advantage is not just FLOPs - FP8 KV cache, flash-attention kernels, vLLM, ExLlama, bitsandbytes and DeepSpeed all assume CUDA.
- **Silent, power-efficient, works-out-of-the-box Mac for coding assistants and medium models:** M5 Max. Per-core neural accelerators plus Metal 4 Tensor APIs close much of the gap versus AMD/Nvidia for inference, and MLX/llama.cpp Metal paths are well optimized. You cannot tune at the ISA level, but nobody does that for LLMs anyway.
- **Long context:** favors big compute plus big memory together (B200 or multi-GPU NVIDIA).

### Technical caveat: quantization speed depends on native ISA support

- **RDNA 4** added FP8/BF8 conversions, FP8/BF8 WMMA operands and structured-sparse `SWMMAC` (16x16x32, 2-of-4 sparsity): a real hardware win for low-precision inference.
- **RDNA 3.5** (Strix Halo) has none of these. GGUF Q4/Q5 kernels unpack nibbles into dense half-precision WMMA/VALU work, so quantized inference costs more ALU than it should.
- **Datacenter Blackwell** executes FP4/FP6/FP8 directly in tensor cores with block scaling. Consumer Blackwell accepts those types in `mma` but accumulates in registers rather than TMEM.
- **Apple** publishes nothing; you get whatever Apple's kernels and the Metal Tensor API decide internally.

Net: for specifically low-precision quantized inference at scale, RDNA 4 or Blackwell beats RDNA 3.5 per watt, even though Strix Halo's capacity lets you run models the others cannot fit.
