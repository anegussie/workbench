// Exact DMA frame count for the configured CIC phase followed by the rational output clock.
function dspBenchSchedule(plan,frame){
  if(!Number.isInteger(frame) || frame<8 || frame>4096) throw Error('Use a DMA block size from 8 to 4096 samples.');
  const cic=plan.stages.find(stage=>stage.kind==='cic');
  const resamp=plan.stages.find(stage=>stage.kind==='resamp');
  const r=cic?.r||1, P=resamp?.P||1, Q=resamp?.Q||1;
  const periodTicks=r*Q;
  let a=periodTicks,b=frame;
  while(b){ const rest=a%b; a=b; b=rest; }
  const period=periodTicks/a;
  const outputAt=n=>Math.ceil(Math.floor(n/r)*P/Q);
  let min=Infinity,max=0;
  for(let block=0,prior=0;block<period;block++){
    const out=outputAt((block+1)*frame);
    const count=out-prior;
    min=Math.min(min,count);
    max=Math.max(max,count);
    prior=out;
  }
  return {min,max,period,outputAt};
}

function dspPipelineBenchmark(s){
  const plan=dspPipelineCPlan(s), frame=s.rtos.frameN, schedule=dspBenchSchedule(plan,frame);
  if(schedule.max>131072) throw Error('Reduce the DMA block size so the benchmark output fits the sandbox limit.');
  const {fir,iir,resamp}=dspPipelineCShape(plan);
  const blockCost=frame*((fir?.fir.N||0)+5*(iir?.sos.length||0))+schedule.max*(resamp?.tapsPerPhase||0);
  const blocks=Math.max(1,Math.min(192,Math.floor(65536/frame),
    Math.floor(131072/schedule.max),Math.floor(3000000/Math.max(1,blockCost))));
  const scale=2**(s.bitsIn-1);
  let generator=1337;
  const input=Float64Array.from({length:frame*blocks},()=>{
    generator=(Math.imul(generator,1664525)+1013904223)>>>0;
    return (generator%scale-scale/2)/scale;
  });
  const output=dspStreamRun(s,plan,input,true).samples;
  const expected=Array.from({length:blocks},(_,i)=>{
    const start=schedule.outputAt(i*frame), end=schedule.outputAt((i+1)*frame);
    let check=2166136261;
    for(let j=start;j<end;j++) check=Math.imul(check^(output[j]*scale),16777619);
    return '{ '+(end-start)+', UINT32_C('+(check>>>0)+') }';
  });
  if(output.length!==schedule.outputAt(frame*blocks)) throw Error('The browser result disagrees with the DMA sample schedule.');
  const identity=dspPipelineFingerprint(s,plan);
  return `/*
 * Host build:
 * cc -std=c99 -O2 -DDSP_BENCH_FLAGS='"-O2"' dsp-pipeline.c dsp-pipeline-bench.c -o dsp-pipeline-bench
 * ./dsp-pipeline-bench > dsp-pipeline-benchmark.json
 *
 * MCU build: define DSP_BENCH_MCU, DSP_BENCH_TARGET (a C string),
 * DSP_BENCH_CPU_HZ and DSP_BENCH_FLAGS (a C string). Supply
 * uint64_t dsp_bench_now(void) as a free-running CPU cycle counter extended
 * across wraps. Initialize the clock and stdout on the board. The hook must
 * count CPU cycles, including cycles spent in interrupts.
 */
#if !defined(DSP_BENCH_MCU) && !defined(_POSIX_C_SOURCE)
#define _POSIX_C_SOURCE 200809L
#endif
#include "dsp-pipeline.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef DSP_BENCH_FLAGS
#define DSP_BENCH_FLAGS "unspecified"
#endif
#ifndef DSP_BENCH_REPEATS
#define DSP_BENCH_REPEATS 4
#endif
#if DSP_BENCH_REPEATS < 1 || DSP_BENCH_REPEATS > 32
#error DSP_BENCH_REPEATS must be between 1 and 32
#endif
#ifdef DSP_BENCH_MCU
#if !defined(DSP_BENCH_CPU_HZ) || !defined(DSP_BENCH_TARGET)
#error Define DSP_BENCH_CPU_HZ and DSP_BENCH_TARGET for the MCU
#endif
#define BENCH_KIND "mcu"
#define BENCH_UNIT "cycles"
#define BENCH_TICK_HZ DSP_BENCH_CPU_HZ
extern uint64_t dsp_bench_now(void);
#else
#include <time.h>
#ifndef DSP_BENCH_TARGET
#define DSP_BENCH_TARGET "POSIX host"
#endif
#define BENCH_KIND "host"
#define BENCH_UNIT "ns"
#define BENCH_TICK_HZ UINT64_C(1000000000)
static uint64_t dsp_bench_now(void)
{
    struct timespec value;
    if (clock_gettime(CLOCK_MONOTONIC, &value) != 0) {
        perror("clock_gettime");
        exit(EXIT_FAILURE);
    }
    return (uint64_t)value.tv_sec*BENCH_TICK_HZ+(uint64_t)value.tv_nsec;
}
#endif
#ifdef __VERSION__
#define BENCH_COMPILER __VERSION__
#else
#define BENCH_COMPILER "unspecified C99 compiler"
#endif

#define BENCH_BLOCK ${frame}
#define PATTERN_BLOCKS ${blocks}
#define TIMED_BLOCKS (PATTERN_BLOCKS*DSP_BENCH_REPEATS)
#define OUTPUT_CAPACITY ${schedule.max+1}
#define EXPECTED_CONFIG "${identity}"

static const struct { size_t count; uint32_t check; } expected[PATTERN_BLOCKS] = {
${dspCArray(expected)}
};
static int32_t input[BENCH_BLOCK], output[OUTPUT_CAPACITY];
static uint64_t durations[TIMED_BLOCKS];
static size_t observed_min = OUTPUT_CAPACITY, observed_max = 0;
static uint64_t consumed = 0, produced = 0;

static int run_pattern(unsigned timed, size_t offset)
{
    dsp_pipeline_state state;
    uint32_t generator = UINT32_C(1337);
    dsp_pipeline_reset(&state);
    for (size_t b = 0; b < PATTERN_BLOCKS; ++b) {
        for (size_t i = 0; i < BENCH_BLOCK; ++i) {
            generator = (uint32_t)((uint64_t)generator*UINT32_C(1664525) + UINT32_C(1013904223));
            input[i] = (int32_t)((int64_t)(generator%DSP_PIPELINE_SAMPLE_SCALE) -
                                (int64_t)(DSP_PIPELINE_SAMPLE_SCALE/2));
        }
        uint64_t start = timed ? dsp_bench_now() : 0;
        dsp_pipeline_result result = dsp_pipeline_process(&state, input, BENCH_BLOCK, output, OUTPUT_CAPACITY);
        if (timed) {
            uint64_t end = dsp_bench_now();
            if (end < start) { fputs("Timer moved backward or wrapped\\n", stderr); return 0; }
            durations[offset+b] = end-start;
        }
        if (result.consumed != BENCH_BLOCK || result.produced != expected[b].count) {
            fprintf(stderr, "Unexpected input or output count in block %zu\\n", b);
            return 0;
        }
        uint32_t check = UINT32_C(2166136261);
        for (size_t i = 0; i < result.produced; ++i)
            check = (uint32_t)((uint64_t)(check ^ (uint32_t)output[i])*UINT32_C(16777619));
        if (check != expected[b].check) {
            fprintf(stderr, "Output checksum differs from the Workbench reference in block %zu\\n", b);
            return 0;
        }
        if (timed) {
            consumed += result.consumed;
            produced += result.produced;
            if (result.produced < observed_min) observed_min = result.produced;
            if (result.produced > observed_max) observed_max = result.produced;
        }
    }
    return 1;
}

static int compare_duration(const void *left, const void *right)
{
    uint64_t a = *(const uint64_t *)left, b = *(const uint64_t *)right;
    return (a > b) - (a < b);
}

static void json_string(const char *value)
{
    putchar('"');
    for (const unsigned char *p = (const unsigned char *)value; *p; ++p) {
        if (*p == '"' || *p == '\\\\') putchar('\\\\');
        if (*p < 32) printf("\\\\u%04x", (unsigned)*p);
        else putchar(*p);
    }
    putchar('"');
}

int main(void)
{
    if (strcmp(EXPECTED_CONFIG, DSP_PIPELINE_FINGERPRINT) ||
        strcmp(EXPECTED_CONFIG, dsp_pipeline_fingerprint())) {
        fputs("The header, pipeline implementation and benchmark must be exported together\\n", stderr);
        return EXIT_FAILURE;
    }
    if (!run_pattern(0, 0)) return EXIT_FAILURE;
    for (size_t repeat = 0; repeat < DSP_BENCH_REPEATS; ++repeat)
        if (!run_pattern(1, repeat*PATTERN_BLOCKS)) return EXIT_FAILURE;
    qsort(durations, TIMED_BLOCKS, sizeof(durations[0]), compare_duration);
    if (!durations[TIMED_BLOCKS-1]) {
        fputs("The timer did not resolve any timed calls\\n", stderr);
        return EXIT_FAILURE;
    }
    printf("{\\n  \\"format\\":\\"DSP-C99-BENCH-1\\",\\n  \\"fingerprint\\":\\"%s\\",\\n", EXPECTED_CONFIG);
    printf("  \\"targetKind\\":\\"%s\\",\\n  \\"timerUnit\\":\\"%s\\",\\n", BENCH_KIND, BENCH_UNIT);
    fputs("  \\"target\\":", stdout); json_string(DSP_BENCH_TARGET);
    fputs(",\\n  \\"compiler\\":", stdout); json_string(BENCH_COMPILER);
    fputs(",\\n  \\"flags\\":", stdout); json_string(DSP_BENCH_FLAGS);
    printf(",\\n  \\"ticksPerSecond\\":%" PRIu64 ",\\n", (uint64_t)BENCH_TICK_HZ);
    printf("  \\"inputHz\\":%.17g,\\n  \\"outputHz\\":%.17g,\\n",
           (double)DSP_PIPELINE_INPUT_HZ, (double)DSP_PIPELINE_OUTPUT_HZ);
    printf("  \\"blockSamples\\":%u,\\n  \\"patternBlocks\\":%u,\\n  \\"repeats\\":%u,\\n",
           (unsigned)BENCH_BLOCK, (unsigned)PATTERN_BLOCKS, (unsigned)DSP_BENCH_REPEATS);
    printf("  \\"medianTicks\\":%" PRIu64 ",\\n  \\"p99Ticks\\":%" PRIu64 ",\\n  \\"maxTicks\\":%" PRIu64 ",\\n",
           durations[(TIMED_BLOCKS+1u)/2u-1u], durations[(99ull*TIMED_BLOCKS+99u)/100u-1u],
           durations[TIMED_BLOCKS-1]);
    printf("  \\"consumed\\":%" PRIu64 ",\\n  \\"produced\\":%" PRIu64 ",\\n", consumed, produced);
    printf("  \\"observedMinOutput\\":%zu,\\n  \\"observedMaxOutput\\":%zu,\\n  \\"outputCapacity\\":%u,\\n",
           observed_min, observed_max, (unsigned)OUTPUT_CAPACITY);
    printf("  \\"stateBytes\\":%zu,\\n  \\"coefficientBytes\\":%zu,\\n  \\"scratchBytes\\":%zu,\\n  \\"timingBytes\\":%zu,\\n",
           sizeof(dsp_pipeline_state), dsp_pipeline_coefficient_bytes(), sizeof input+sizeof output, sizeof durations);
    printf("  \\"verified\\":true\\n}\\n");
    return EXIT_SUCCESS;
}
`;
}

function dspBenchRead(s,data,plan=dspPipelineCPlan(s)){
  if(!data || data.format!=='DSP-C99-BENCH-1' || data.verified!==true)
    throw Error('Choose a verified DSP-C99-BENCH-1 report.');
  if(data.fingerprint!==dspPipelineFingerprint(s,plan) || data.inputHz!==s.fs || data.outputHz!==plan.fsOut)
    throw Error('The benchmark belongs to a different pipeline. Open its settings or regenerate the benchmark.');
  const clockOk = (data.targetKind==='host' && data.timerUnit==='ns' && data.ticksPerSecond===1e9) ||
    (data.targetKind==='mcu' && data.timerUnit==='cycles' && Number.isSafeInteger(data.ticksPerSecond) && data.ticksPerSecond>0);
  const names=['target','compiler','flags'];
  const fields=['patternBlocks','repeats','medianTicks','p99Ticks','maxTicks','consumed','produced',
    'observedMinOutput','observedMaxOutput','outputCapacity','stateBytes','coefficientBytes','scratchBytes','timingBytes'];
  if(!clockOk || names.some(key=>typeof data[key]!=='string' || !data[key].trim() || data[key].length>1024) ||
    fields.some(key=>!Number.isSafeInteger(data[key]) || data[key]<0) ||
    data.patternBlocks<1 || data.patternBlocks>192 || data.repeats<1 || data.repeats>32 ||
    data.stateBytes<1 || data.medianTicks>data.p99Ticks || data.p99Ticks>data.maxTicks || data.maxTicks===0)
    throw Error('The benchmark report contains invalid timing or memory data.');
  const schedule=dspBenchSchedule(plan,data.blockSamples);
  const timedBlocks=data.patternBlocks*data.repeats;
  let patternMin=Infinity,patternMax=0;
  for(let i=0,prior=0;i<data.patternBlocks;i++){
    const count=schedule.outputAt((i+1)*data.blockSamples);
    patternMin=Math.min(patternMin,count-prior); patternMax=Math.max(patternMax,count-prior);
    prior=count;
  }
  const shape=dspPipelineCShape(plan);
  const coefficients=(shape.fir?.fir.N||0)+5*(shape.iir?.sos.length||0)+(shape.resamp?.integers.length||0);
  if(data.consumed!==timedBlocks*data.blockSamples ||
    data.produced!==data.repeats*schedule.outputAt(data.patternBlocks*data.blockSamples) ||
    data.observedMinOutput!==patternMin || data.observedMaxOutput!==patternMax ||
    data.outputCapacity!==schedule.max+1 || data.coefficientBytes!==4*coefficients ||
    data.scratchBytes!==4*(data.blockSamples+data.outputCapacity) || data.timingBytes!==8*timedBlocks)
    throw Error('The benchmark sample counts or storage do not match the exported pipeline.');
  const keys=['format','verified','fingerprint','inputHz','outputHz','targetKind','timerUnit','ticksPerSecond','blockSamples',...names,...fields];
  return Object.fromEntries(keys.map(key=>[key,data[key]]));
}

function dspBenchTiming(s,report,plan=dspPipelineCPlan(s)){
  if(report.blockSamples!==s.rtos.frameN)
    throw Error('The DMA frame size changed. Restore the reported block size or run a new benchmark.');
  const schedule=dspBenchSchedule(plan,report.blockSamples);
  const maxMs=1000*report.maxTicks/report.ticksPerSecond;
  const deadlineMs=1000*report.blockSamples/s.fs;
  const totalMs=maxMs+s.rtos.isrUs/1000;
  const channelMatch=s.rtos.channels===1;
  const dmaBytes=2*4*(report.blockSamples+schedule.max)*s.rtos.channels;
  const stateAndDma=dmaBytes+report.stateBytes*s.rtos.channels;
  return {maxMs,deadlineMs,totalMs,headroomMs:channelMatch?deadlineMs-totalMs:null,
    dmaBytes,stateAndDma,memoryFits:stateAndDma<=s.rtos.sramKb*1024,schedule,channelMatch};
}
