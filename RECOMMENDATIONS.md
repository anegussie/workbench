# Recommendations - periodic-table.html

Assessment of the next highest-value improvements, grounded in the state of the
project as of commit `85e7ba4` (180 tests passing, ~79/83 calculator outputs
value-asserted). Ordered by the risk each addresses.

Context: the project is in strong shape. These are incremental hardening steps,
not fixes for anything currently broken. They focus on the two bug classes we
just hit - a `dL*1000` unit error and two calculators left empty on load because
they were never wired into the tools init render.

---

## Priority 1 - Guard the exact bug classes we just fixed (cheap, high value)

### 1. Add a "no empty calculator output on load" test
The `renderTools` bug left `tsOut`/`trOut` empty until the user first touched an
input. The existing `no NaN / Infinity in rendered text` suite
(`test-table.cjs:160`) only scans for `NaN` / `Infinity` / `undefined` /
`[object` - an *empty* output passes it silently.

**Action:** add a test asserting every `*Out` element is non-empty after
`switchTab('tools')`. This would have caught the `renderTools` wiring bug
directly.

### 2. Add a structural wiring check
New calculators added without being wired into the tools init render are the
silent-failure mode we just hit.

**Action:** a test (or a lint step in `check.sh`) asserting every `*Report()`
function is actually invoked in the tools init render
(`periodic-table.html:5997-6006`).

---

## Priority 2 - Deepen correctness assurance (the `dL*1000` bug exposes a limit)

### 3. Cross-check high-stakes calculators against independent references
Expected values are currently hand-derived, which can encode the *same*
misconception as the code. For the safety-critical calculators (pressure vessel,
bolt torque, rebar, beam/buckling), verify against a textbook / NIST known-answer
rather than re-deriving from the same formula.

### 4. Add property / dimensional tests, not only point values
- Monotonicity: "more load -> more deflection".
- Limit behavior: "L -> 0 => stress -> ...".
- Dimensional sanity: stress in MPa, length in mm, energy in J.

These catch unit bugs like `dL*1000` without needing exact reference numbers.

### 5. Dedicated unit / temperature audit
`dL*1000` was a unit bug. Temperature handling (C/K/F/R offsets in
`convertUnit`, `periodic-table.html:3023`) and mm-vs-m are classic trap doors.
A focused test per unit path is worth it.

---

## Priority 3 - Robustness

### 6. Fuzz edge inputs, not just happy paths
The value-accuracy suite uses nominal inputs. Run each calculator through
0 / negative / extreme / empty values and assert the `BAD`
(`NaN|Infinity|undefined`) regex still holds. Edge checks are currently partial
and live in a separate `calculator edge values` suite.

---

## Priority 4 - Maintainability (within the single-file constraint)

### 7. Section-banner the 6329-line file
Group the 77 report functions by domain (chem / mech / elec / thermal) with
clear comment banners so the file is navigable.

### 8. Extract shared report boilerplate
The report functions repeat read-validate-format logic. A shared helper shrinks
the surface area for the next `dL*1000`.

---

## Priority 5 - Polish

### 9. Accessibility depth
Add `aria-live` on calculator output regions so screen readers announce results,
plus keyboard-operability tests. The a11y suite currently checks accessible
names, not announcement of dynamic updates.

### 10. Measure initial-render cost
~70 report functions fire on load. Measure it; if it janks on low-end devices,
lazy-render off-screen calculators.

---

## Suggested order of attack

1. **#1 + #2** together (~20 lines of test code) - directly protect against the
   two bugs just fixed.
2. **#5** unit/temperature audit - the highest-density remaining bug class.
3. **#3/#4** independent-reference + property tests for the safety-critical
   calculators.
4. The rest as capacity allows.