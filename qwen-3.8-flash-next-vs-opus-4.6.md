# Qwen3.8-Flash-Next vs. Claude Opus 4.6

November 19, 2026

Qwen shows its clearest advantages in following precise instructions, interpreting charts and diagrams, and operating Android apps. Opus leads on difficult questions that span multiple disciplines. Coding is closer: Qwen leads on competitive programming and fixing existing code, while the two score almost identically on generating a whole repository from a description.

## Intelligence and capability by category

The scores below come from Qwen’s published comparison with Claude Opus 4.6 at maximum reasoning effort. Higher scores are better within each row. [Qwen benchmark results and methods](https://huggingface.co/Qwen/Qwen3.8-Flash-Next#benchmark-results)

| Capability | Benchmark | Qwen3.8-Flash-Next | Opus 4.6 Max | Interpretation |
|---|---|---:|---:|---|
| Expert reasoning across subjects | Humanity’s Last Exam | 35.9 | **40.0** | Opus leads on difficult, broad questions |
| Graduate-level science | GPQA Diamond | **91.7** | 91.3 | Effectively even |
| Following precise instructions | IFBench | **81.3** | 62.5 | Clear Qwen lead |
| Competitive programming | LiveCodeBench v6 | **91.9** | 88.8 | Modest Qwen lead |
| Fixing code across programming languages | SWE-bench Multilingual | **81.0** | 77.5 | Modest Qwen lead |
| Fixing difficult repository issues | SWE-bench Pro | **62.5** | 53.4 | Favors Qwen, with a test setup difference |
| Building a repository from a specification | NL2Repo-Bench | **48.1** | 47.6 | Effectively even |
| Multi-step office work | CoWorkBench | **73.9** | 68.2 | Qwen leads on its own office benchmark |
| Solving math problems with diagrams | MathVision, without a code interpreter | **90.6** | 65.5 | Large Qwen lead on visual math |
| Interpreting scientific charts | CharXiv reasoning, without a code interpreter | **84.6** | 66.0 | Large Qwen lead |
| Operating Android apps | AndroidWorld | **84.5** | 62.0 | Large Qwen lead |

On SWE-bench Pro, Qwen ran a corrected task set and used Opus’s previously published score. That makes the apparent 9.1-point gap harder to interpret than the 3.5-point gap on multilingual bug fixing. The MathVision result applies specifically to problems involving diagrams. [Benchmark footnotes](https://huggingface.co/Qwen/Qwen3.8-Flash-Next#benchmark-results)

## Local OpenCode use and context length

Qwen releases its weights and supports local inference with llama.cpp and MLX. Its native context window is 262,144 tokens, extensible to 1 million. Opus offers a 1-million-token window through its hosted service. For a quantized Qwen build on a Mac, the published scores are a reference point. Actual accuracy and speed depend on the build and settings. [Qwen local deployment](https://github.com/QwenLM/Qwen3.8-Flash-Next#local-use) · [Qwen context specifications](https://huggingface.co/Qwen/Qwen3.8-Flash-Next#model-overview) · [Artificial Analysis’s Opus 4.6 profile](https://artificialanalysis.ai/models/claude-opus-4-6-adaptive)

## Systems troubleshooting and reverse engineering

Kimi means Moonshot AI’s standard Kimi K3.1 Pro. DeepSeek means DeepSeek-V4.1-Flash-1017, the October 17 update. GLM means GLM-5.3-Flash and Qwen means Qwen3.8-Flash-Next. Numbers are practical preference ranks for each task, assuming comparable access to tools, source, traces, and hardware measurements. Shared ranks indicate a tie. Most rows are estimates based on related evaluations.

| Task | Opus 5 | Opus 4.6 | DeepSeek | GLM | Qwen | Kimi K3.1 Pro |
|---|---:|---:|---:|---:|---:|---:|
| Embedded board bring-up and cold-boot diagnosis | 1 | 2 | 4 | 4 | 6 | 2 |
| Linux driver crashes, teardown races, suspend/resume failures | 1 | 2 | 4 | 4 | 6 | 2 |
| Reproducible build, module-loading or device-binding failures | 2 | 3 | 3 | 3 | 6 | 1 |
| Implement a known driver or firmware fix | 1 | 4 | 2 | 6 | 2 | 4 |
| Diagnose GPU hangs, synchronization and buffer lifetime | 1 | 2 | 4 | 4 | 6 | 2 |
| Implement or optimize a GPU kernel against a reference | 1 | 3 | 2 | 6 | 3 | 3 |
| Explain an inference slowdown with several plausible causes | 1 | 3 | 4 | 4 | 6 | 1 |
| Fix an isolated inference operator or quantization mismatch | 1 | 4 | 2 | 6 | 2 | 4 |
| Recover types, structure layouts and calling conventions | 1 | 2 | 2 | 5 | 5 | 2 |
| Infer an undocumented protocol from repeatable captures | 1 | 3 | 3 | 3 | 6 | 1 |
| Compare firmware revisions and localize a behavior change | 1 | 3 | 3 | 3 | 6 | 1 |
| Reconstruct a state machine from sparse disassembly and traces | 1 | 2 | 2 | 5 | 6 | 2 |
| Write parsers, analysis scripts and regression fixtures | 1 | 4 | 2 | 6 | 2 | 4 |

### Published measurements

| Benchmark | Opus 5 | Opus 4.6 | DeepSeek 1017 | GLM | Qwen | Kimi K3.1 Pro |
|---|---:|---:|---:|---:|---:|---:|
| Terminal-Bench 4.0, Artificial Analysis | 49.0% | — | 33.8% | 32.8% | 25.3% | 67.2% |
| FrontierCode-AA 2.0 | 31.2% | — | 28.5% | 17.6% | 27.1% | 25.5% |
| Matching decompilation, RetroBench v0.4 series | 81.6% | — | 75.1% | 66.7% | — | — |

A dash means a comparable score was not verified. The Artificial Analysis results use maximum effort for DeepSeek and Opus 5. The original DeepSeek V4.1 Flash scored 26.8% on Terminal-Bench 4.0, compared with 33.8% for 1017. [DeepSeek checkpoint comparison](https://artificialanalysis.ai/de/models/comparisons/deepseek-v4-1-flash-1017-vs-deepseek-v4-1-flash) · [Opus 5 and Qwen](https://artificialanalysis.ai/zh/models/comparisons/qwen3-8-flash-next-vs-claude-opus-5) · [GLM scores](https://artificialanalysis.ai/models/comparisons/glm-5-3-flash-vs-glm-5-2) · [Opus 4.6 comparison coverage](https://artificialanalysis.ai/models/comparisons/deepseek-v4-pro-vs-claude-opus-4-6-adaptive)

RetroBench measures byte match on five N64/MIPS targets. On that task the measured order is Opus 5, DeepSeek 1017, then GLM. KernelBench also publishes DeepSeek 1017 CUDA runs, including an inference kernel that passed the original checks but failed a later attention correctness audit. This is relevant to inference-engine implementation; transfer to Metal hangs and driver races remains uncertain. [RetroBench](https://retrobench.ai/) · [DeepSeek kernel runs](https://kernelbench.com/models/deepseek-v4.1-flash-1017) · [KernelBench audit](https://github.com/Infatoshi/kernelbench.com/blob/master/benchmarks/mega/DEVLOG.md)

Opus 4.6 has separate Linux kernel source-analysis evidence, and Qwen led it 81.0 to 77.5 on SWE-bench Multilingual. [Linux kernel study](https://talzussman.com/papers/agent_hack_the_kernel.pdf) · [Qwen model card](https://huggingface.co/Qwen/Qwen3.8-Flash-Next#benchmark-results)

Kimi leads the measured models on Terminal-Bench 4.0. That supports choosing it for repeatable investigations with shell access. Its FrontierCode-AA score falls below Opus 5, DeepSeek 1017 and Qwen, so I place it lower for isolated implementation tasks. Kimi’s placements for hardware faults and binary analysis are tentative. RetroBench lists the earlier Kimi K3. [Artificial Analysis’s Kimi K3.1 Pro results](https://artificialanalysis.ai/models/comparisons/kimi-k3-1-pro-vs-kimi-k3) · [Moonshot model card](https://huggingface.co/moonshotai/Kimi-K3.1-Pro) · [RetroBench](https://retrobench.ai/)
