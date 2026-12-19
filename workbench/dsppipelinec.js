// Emit a C99 fixed-point implementation of the selected stream plan.
function dspPipelineCPlan(s){
  const plan=dspStreamPlan(s);
  if(plan.resampleError) throw Error(plan.resampleError);
  return plan;
}

function dspPipelineCShape(plan){
  const stages=Object.fromEntries(plan.stages.map(stage=>[stage.kind,stage]));
  const {cic,fir,iir,resamp}=stages;
  const fields=[];
  if(cic){
    const word=cic.bits>64 ? 'dsp_cic_word' : 'uint64_t';
    fields.push('    '+word+' integrators['+cic.n+'], comb['+cic.n+']['+cic.delay+'];',
      '    unsigned decimation_phase, comb_position;');
  }
  if(fir) fields.push('    int32_t fir_history['+fir.fir.N+'];','    unsigned fir_head;');
  if(iir) fields.push('    int64_t iir_z1['+iir.sos.length+'], iir_z2['+iir.sos.length+'];');
  if(resamp) fields.push('    int32_t resamp_history['+resamp.tapsPerPhase+'];','    unsigned resamp_head, resamp_tick;');
  return {...stages,fields:fields.length ? fields.join('\n') : '    unsigned reserved;'};
}

function dspPipelineFingerprint(s,plan){
  const stages=plan.stages.map(stage=>{
    if(stage.kind==='cic') return [stage.kind,stage.r,stage.n,stage.delay,stage.bits];
    if(stage.kind==='fir') return [stage.kind,stage.fir.hInt];
    if(stage.kind==='iir') return [stage.kind,stage.scale,stage.sos.map(section=>section.map(Number))];
    return [stage.kind,stage.P,stage.Q,Array.from(stage.integers)];
  });
  const key=JSON.stringify(['c99-v1',s.fs,plan.fsOut,s.bitsIn,s.bitsCoef,s.bitsAcc,s.sandbox.round,s.sandbox.sat,stages]);
  // A configuration identifier for matching reports to generated code.
  let id=2166136261;
  for(let i=0;i<key.length;i++) id=Math.imul(id^key.charCodeAt(i),16777619);
  return (id>>>0).toString(16).padStart(8,'0');
}

function dspPipelineCHeader(s,plan=dspPipelineCPlan(s)){
  const shape=dspPipelineCShape(plan);
  return `#ifndef DSP_PIPELINE_H
#define DSP_PIPELINE_H
#include <stddef.h>
#include <stdint.h>

#define DSP_PIPELINE_INPUT_HZ ${s.fs}
#define DSP_PIPELINE_OUTPUT_HZ ${plan.fsOut}
#define DSP_PIPELINE_SAMPLE_BITS ${s.bitsIn}
#define DSP_PIPELINE_SAMPLE_SCALE UINT64_C(${2**(s.bitsIn-1)})
#define DSP_PIPELINE_FINGERPRINT "${dspPipelineFingerprint(s,plan)}"

${shape.cic?.bits>64?'typedef struct { uint64_t lo, hi; } dsp_cic_word;\n\n':''}typedef struct {
${shape.fields}
} dsp_pipeline_state;

typedef struct { size_t consumed, produced; } dsp_pipeline_result;

/* Initialize before use or reset between records. Instances own their state. */
void dsp_pipeline_reset(dsp_pipeline_state *state);
const char *dsp_pipeline_fingerprint(void);
size_t dsp_pipeline_coefficient_bytes(void);

/*
 * Samples are signed integers scaled by DSP_PIPELINE_SAMPLE_SCALE. Buffers
 * must not overlap. NULL input or output is valid only with its count zero.
 * Advance the buffers by consumed and produced. With zero output capacity
 * this call leaves state and buffers untouched. Pending polyphase outputs
 * are returned before another input sample is consumed.
 * After the last input, call with input_count=0 until produced is zero.
 * Draining returns pending outputs for real inputs without a zero-padded tail.
 * Reset before starting a new independent record.
 */
dsp_pipeline_result dsp_pipeline_process(dsp_pipeline_state *state,
    const int32_t *input, size_t input_count, int32_t *output, size_t output_capacity);
#endif
`;
}

function dspPipelineCCic(s,cic){
  const {r,n,delay,gain,bits}=cic;
  const wide=bits>64;
  const mask=(1n<<BigInt(wide?bits-64:bits))-1n;
  const sign=1n<<BigInt((wide?bits-64:bits)-1);
  const half=(1n<<64n)-1n;
  const round=s.sandbox.round==='trunc' ? '    if (negative && (rem.hi || rem.lo)) ++q;' :
    `    dsp_cic_word other = cic_sub(divisor, rem);
    if (cic_less(other, rem) || (!cic_less(rem, other) && (q & 1u))) ++q;`;
  const wideCode=`
static dsp_cic_word cic_add(dsp_cic_word a, dsp_cic_word b)
{
    uint64_t lo = a.lo + b.lo;
    dsp_cic_word result = { lo, (a.hi + b.hi + (lo < a.lo)) & UINT64_C(${mask}) };
    return result;
}

static dsp_cic_word cic_sub(dsp_cic_word a, dsp_cic_word b)
{
    dsp_cic_word result = { a.lo - b.lo, (a.hi - b.hi - (a.lo < b.lo)) & UINT64_C(${mask}) };
    return result;
}

static int cic_less(dsp_cic_word a, dsp_cic_word b)
{
    return a.hi < b.hi || (a.hi == b.hi && a.lo < b.lo);
}

static int64_t cic_normalize(dsp_cic_word value)
{
    const dsp_cic_word zero = { 0, 0 };
    const dsp_cic_word divisor = { UINT64_C(${gain&half}), UINT64_C(${gain>>64n}) };
    const int negative = (value.hi & UINT64_C(${sign})) != 0;
    dsp_cic_word rem = zero;
    uint64_t q = 0;
    if (negative) value = cic_sub(zero, value);
    /* The CIC gain bounds the normalized result to at most sample width + 1. */
    for (int bit = ${bits-1}; bit >= 0; --bit) {
        uint64_t incoming = bit >= 64 ? (value.hi >> (bit-64)) & 1u : (value.lo >> bit) & 1u;
        rem.hi = (rem.hi << 1) | (rem.lo >> 63);
        rem.lo = (rem.lo << 1) | incoming;
        q <<= 1;
        if (!cic_less(rem, divisor)) {
            rem = cic_sub(rem, divisor);
            q |= 1u;
        }
    }
${round}
    return negative ? -(int64_t)q : (int64_t)q;
}
`;
  const add=wide ? 'cic_add(state->integrators[k], value)' : '(state->integrators[k] + value) & mask';
  const sub=wide ? 'cic_sub(value, old)' : '(value - old) & mask';
  const init=wide ? 'dsp_cic_word value = { (uint64_t)*sample, *sample < 0 ? UINT64_C('+mask+') : 0 };' :
    'const uint64_t mask = UINT64_C('+mask+');\n    uint64_t value = (uint64_t)*sample & mask;';
  const normalized=wide ? 'cic_normalize(value)' :
    'round_divide(decode_signed(value, UINT64_C('+mask+'), UINT64_C('+sign+')), INT64_C('+gain+'))';
  return (wide?wideCode:'')+`
static int cic_step(dsp_pipeline_state *state, int32_t *sample)
{
    ${init}
    for (unsigned k = 0; k < ${n}; ++k) {
        value = ${add};
        state->integrators[k] = value;
    }
    if (++state->decimation_phase < ${r}) return 0;
    state->decimation_phase = 0;
    for (unsigned k = 0; k < ${n}; ++k) {
        ${wide?'dsp_cic_word':'uint64_t'} old = state->comb[k][state->comb_position];
        state->comb[k][state->comb_position] = value;
        value = ${sub};
    }
    if (++state->comb_position == ${delay}) state->comb_position = 0;
    *sample = narrow_sample(${normalized});
    return 1;
}
`;
}

function dspCArray(values){
  const lines=[];
  for(let i=0;i<values.length;i+=12) lines.push('    '+values.slice(i,i+12).join(', '));
  return lines.join(',\n');
}

function dspPipelineCSource(s,plan=dspPipelineCPlan(s)){
  const {cic,fir,iir,resamp}=dspPipelineCShape(plan);
  const sat=s.sandbox.sat, trunc=s.sandbox.round==='trunc';
  const filters=Boolean(fir || iir || resamp);
  const needsDecode=!sat || (cic && cic.bits<=64);
  const round=filters || (cic && cic.bits<=64);
  const sampleBound=1n<<BigInt(s.bitsIn-1), accBound=1n<<BigInt(s.bitsAcc-1);
  const sampleLimit=sat ? `    if (value > INT64_C(${sampleBound-1n})) return INT32_C(${sampleBound-1n});
    if (value < -INT64_C(${sampleBound})) return (int32_t)-INT64_C(${sampleBound});
    return (int32_t)value;` :
    `    return (int32_t)decode_signed((uint64_t)value, UINT64_C(${2n*sampleBound-1n}), UINT64_C(${sampleBound}));`;
  const accumulate=sat ? `    const int64_t hi = INT64_C(${accBound-1n}), lo = -hi-1;
    if (term > 0 && acc > hi-term) return hi;
    if (term < 0 && acc < lo-term) return lo;
    return acc+term;` :
    `    return decode_signed((uint64_t)acc+(uint64_t)term, UINT64_C(${2n*accBound-1n}), UINT64_C(${accBound}));`;
  const floorRound=trunc?'':'\n    if (rem > divisor-rem || (rem == divisor-rem && q%2 != 0)) ++q;';
  const firCode=fir?`
static const int32_t fir_coefficients[${fir.fir.N}] = {
${dspCArray(fir.fir.hInt)}
};

static int32_t fir_step(dsp_pipeline_state *state, int32_t sample)
{
    int64_t acc = 0;
    if (state->fir_head == 0) state->fir_head = ${fir.fir.N};
    state->fir_history[--state->fir_head] = sample;
    unsigned h = state->fir_head;
    for (unsigned k = 0; k < ${fir.fir.N}; ++k) {
        int64_t term = (int64_t)fir_coefficients[k]*state->fir_history[h];
        acc = add_accumulator(acc, term);
        if (++h == ${fir.fir.N}) h = 0;
    }
    return narrow_sample(round_divide(acc, INT64_C(${2**(s.bitsCoef-1)})));
}
`:'';
  const iirCode=iir?`
static const int32_t sos[${iir.sos.length}][5] = {
${iir.sos.map(row=>'    { '+row.join(', ')+' }').join(',\n')}
};

static int32_t iir_step(dsp_pipeline_state *state, int32_t sample)
{
    for (unsigned k = 0; k < ${iir.sos.length}; ++k) {
        int64_t acc = add_accumulator(state->iir_z1[k], (int64_t)sample*sos[k][0]);
        int32_t y = narrow_sample(round_divide(acc, INT64_C(${iir.scale})));
        int64_t first = (int64_t)sample*sos[k][1] - (int64_t)y*sos[k][3];
        int64_t second = (int64_t)sample*sos[k][2] - (int64_t)y*sos[k][4];
        state->iir_z1[k] = add_accumulator(state->iir_z2[k], first);
        state->iir_z2[k] = add_accumulator(0, second);
        sample = y;
    }
    return sample;
}
`:'';
  const resampCode=resamp?`
static const int32_t resamp_coefficients[${resamp.integers.length}] = {
${dspCArray(resamp.integers)}
};

static void resamp_push(dsp_pipeline_state *state, int32_t sample)
{
    if (state->resamp_head == 0) state->resamp_head = ${resamp.tapsPerPhase};
    state->resamp_history[--state->resamp_head] = sample;
    /* Local tick relative to the current input, bounded by P + Q. */
    state->resamp_tick -= ${resamp.P};
}

static int32_t resamp_pop(dsp_pipeline_state *state)
{
    int64_t acc = 0;
    unsigned h = state->resamp_head;
    for (unsigned k = state->resamp_tick; k < ${resamp.integers.length}; k += ${resamp.P}) {
        int64_t term = (int64_t)resamp_coefficients[k]*state->resamp_history[h];
        acc = add_accumulator(acc, term);
        if (++h == ${resamp.tapsPerPhase}) h = 0;
    }
    state->resamp_tick += ${resamp.Q};
    return narrow_sample(round_divide(acc, INT64_C(${resamp.scale})));
}
`:'';
  return `/* Fixed-point pipeline. Compile as C99 with dsp-pipeline.h. */
#include "dsp-pipeline.h"

${needsDecode?`static int64_t decode_signed(uint64_t bits, uint64_t mask, uint64_t sign)
{
    bits &= mask;
    return bits >= sign ? -1-(int64_t)(mask-bits) : (int64_t)bits;
}

`:''}static int32_t narrow_sample(int64_t value)
{
${sampleLimit}
}
${filters?`
static int64_t add_accumulator(int64_t acc, int64_t term)
{
${accumulate}
}
`:''}${round?`
static int64_t round_divide(int64_t value, int64_t divisor)
{
    int64_t q = value/divisor, rem = value%divisor;
    if (rem < 0) { --q; rem += divisor; }${floorRound}
    return q;
}
`:''}${cic?dspPipelineCCic(s,cic):''}${firCode}${iirCode}${resampCode}
const char *dsp_pipeline_fingerprint(void)
{
    return "${dspPipelineFingerprint(s,plan)}";
}

size_t dsp_pipeline_coefficient_bytes(void)
{
    return ${[fir?'sizeof(fir_coefficients)':'',iir?'sizeof(sos)':'',resamp?'sizeof(resamp_coefficients)':'']
      .filter(Boolean).join(' + ') || '0'};
}

void dsp_pipeline_reset(dsp_pipeline_state *state)
{
    *state = (dsp_pipeline_state){0};${resamp?'\n    state->resamp_tick = '+resamp.P+';':''}
}

dsp_pipeline_result dsp_pipeline_process(dsp_pipeline_state *state,
    const int32_t *input, size_t input_count, int32_t *output, size_t output_capacity)
{
    dsp_pipeline_result result = { 0, 0 };${plan.stages.length?'':'\n    (void)state;'}
    while (result.produced < output_capacity) {${resamp?`
        if (state->resamp_tick < ${resamp.P}) {
            output[result.produced++] = resamp_pop(state);
            continue;
        }`:''}
        if (result.consumed == input_count) break;
        int32_t sample = narrow_sample(input[result.consumed++]);${cic?'\n        if (!cic_step(state, &sample)) continue;':''}${fir?'\n        sample = fir_step(state, sample);':''}${iir?'\n        sample = iir_step(state, sample);':''}
        ${resamp?'resamp_push(state, sample);':'output[result.produced++] = sample;'}
    }
    return result;
}
`;
}

function dspPipelineCTest(s,plan=dspPipelineCPlan(s)){
  const {cic,resamp}=dspPipelineCShape(plan);
  const r=cic?.r || 1, scale=2**(s.bitsIn-1);
  const outputRatio=resamp ? resamp.P/(resamp.Q*r) : 1/r;
  const n=Math.max(r*2,Math.min(8192,Math.floor(16384/outputRatio),Math.floor(s.sandbox.nSamp)||512));
  const makeVectors=(count,seed)=>{
    let random=seed;
    const input=Array.from({length:count},(_,i)=>{
      if(i===0) return scale-1;
      if(i===1) return -scale;
      if(i%73===0) return 2147483647;
      if(i%73===1) return -2147483648;
      random=(Math.imul(random,1664525)+1013904223)>>>0;
      return random%(2*scale)-scale;
    });
    const simulated=Array.from(dspStreamRun(s,plan,input.map(value=>value/scale),true).samples,value=>value*scale);
    // The independent reference explicitly zero-stuffs. Bound its work for extreme user ratios.
    const referenceLimit=resamp ? Math.max(r,Math.floor(8e7/(resamp.integers.length*outputRatio))) : count;
    const prefix=input.slice(0,referenceLimit);
    const reference=dspReferenceStream(s,plan,prefix);
    const expectedCount=resamp ? Math.ceil(Math.floor(prefix.length/r)*resamp.P/resamp.Q) : Math.floor(prefix.length/r);
    if(reference.length!==expectedCount || (prefix.length===count && simulated.length!==reference.length) ||
      reference.some((value,i)=>value!==simulated[i])) throw Error('The independent pipeline reference disagrees with the browser model.');
    return {input,gold:simulated,referenceCount:reference.length};
  };
  const a=makeVectors(n,1337), b=makeVectors(Math.min(n,2*r+47),54321);
  const array=(name,values)=>'static const int32_t '+name+'[] = {\n'+dspCArray(values)+'\n};';
  return `/* Compile with dsp-pipeline.c. Host test comparing browser and independent vectors.
 * Independent reference outputs verified: ${a.referenceCount} in A and ${b.referenceCount} in B.
 */
#include "dsp-pipeline.h"
#include <stdio.h>
#include <string.h>

${array('input_a',a.input)}
${array('gold_a',a.gold)}
${array('input_b',b.input)}
${array('gold_b',b.gold)}

#define COUNT(array) (sizeof(array)/sizeof((array)[0]))
static const size_t offers[] = { 1, 7, 64, 19, 2, 113, 3 };
static const size_t capacities[] = { 0, 1, 0, 7, 13, 0, 3, 32 };
typedef struct {
    dsp_pipeline_state state;
    const int32_t *input, *gold;
    size_t n_input, n_gold, consumed, produced;
    int done;
} trial;

static int compare_step(trial *test, size_t offer, size_t cap)
{
    int32_t output[32];
    dsp_pipeline_result result;
    if (offer > test->n_input-test->consumed) offer = test->n_input-test->consumed;
    if (cap == 0) {
        unsigned char before[sizeof(test->state)];
        memcpy(before, &test->state, sizeof before);
        result = dsp_pipeline_process(&test->state, offer ? test->input+test->consumed : NULL, offer, NULL, 0);
        return result.consumed || result.produced || memcmp(before, &test->state, sizeof before);
    }
    result = dsp_pipeline_process(&test->state, offer ? test->input+test->consumed : NULL, offer, output, cap);
    if (result.produced > cap || result.consumed > offer || result.produced > test->n_gold-test->produced) return 1;
    for (size_t i = 0; i < result.produced; ++i) {
        if (output[i] != test->gold[test->produced+i]) return 1;
    }
    test->consumed += result.consumed;
    test->produced += result.produced;
    if (!result.consumed && !result.produced) {
        if (test->consumed != test->n_input || test->produced != test->n_gold) return 1;
        test->done = 1;
    }
    return 0;
}

static int interleaved(void)
{
    trial a = { .input = input_a, .gold = gold_a, .n_input = COUNT(input_a), .n_gold = COUNT(gold_a) };
    trial b = { .input = input_b, .gold = gold_b, .n_input = COUNT(input_b), .n_gold = COUNT(gold_b) };
    int32_t scratch;
    dsp_pipeline_reset(&a.state);
    dsp_pipeline_reset(&b.state);
    /* Reset with live history and, for interpolation, a pending output. */
    (void)dsp_pipeline_process(&a.state, input_a, COUNT(input_a), &scratch, 1);
    dsp_pipeline_reset(&a.state);
    for (size_t i = 0; i < 3*(COUNT(input_a)+COUNT(input_b)+COUNT(gold_a)+COUNT(gold_b)); ++i) {
        if ((!a.done && compare_step(&a, offers[i%COUNT(offers)], i%3 ? 1 : 0)) ||
            (!b.done && compare_step(&b, offers[(i+2)%COUNT(offers)], capacities[i%COUNT(capacities)]))) return 1;
        if (a.done && b.done) return 0;
    }
    return 1;
}

int main(void)
{
    dsp_pipeline_state state;
    static int32_t output[COUNT(gold_a)+1];
    dsp_pipeline_reset(&state);
    dsp_pipeline_result result = dsp_pipeline_process(&state, input_a, COUNT(input_a), output, COUNT(output));
    if (result.consumed != COUNT(input_a) || result.produced != COUNT(gold_a) ||
        memcmp(output, gold_a, sizeof gold_a) || interleaved()) {
        fputs("FAIL: generated C pipeline differs from the expected stream\\n", stderr);
        return 1;
    }
${resamp && resamp.P>resamp.Q?`    dsp_pipeline_reset(&state);
    result = dsp_pipeline_process(&state, input_a, ${r}, output, 1);
    if (result.consumed != ${r} || result.produced != 1 || output[0] != gold_a[0]) return 1;
    result = dsp_pipeline_process(&state, NULL, 0, output, 1);
    if (result.consumed != 0 || result.produced != 1 || output[0] != gold_a[1]) return 1;
`:''}    printf("PASS: C pipeline matched %zu outputs, bounded buffers, interleaved instances and reset\\n", COUNT(gold_a));
    return 0;
}
`;
}
