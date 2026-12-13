# Periodic Table - engineering reference

Single-file interactive periodic table for chemists, chemical engineers and
physicists. Works offline from `file://`, no server, no build step required
to view - open `periodic-table.html` in any browser.

## Layout

| Path | Role |
|---|---|
| `periodic-table.html` | The whole app: markup, CSS, JS. Edit this. |
| `elements.js` | Element data (generated - do not hand-edit). |
| `gen_data.py` | Data generator: `data/*.json` -> `elements.js`. |
| `data/` | Source JSON (Wikipedia infoboxes, Bowserinator table, curated notes). |
| `build_table.sh` | Inlines `elements.js` into `dist/periodic-table-standalone.html`. |
| `test-table.cjs` | Regression suite (Playwright + Chrome). |
| `test_gen_data.py` | Offline tests for the data pipeline: redirect stubs, thermal rules. |
| `check.sh` | Build + test in one command. |
| `scripts/probe-calc.cjs` | Headless smoke probe for the calculators. |
| `archive/` | One-off audit/QA scripts and artifacts from earlier sessions. |

Other projects (GDT assembly, 8-bit adder, PLL design) share this directory
but are unrelated; their files are at the root and in `REVIEW.md` / `todo.md`.

## Commands

```sh
sh check.sh                    # build bundle + generator tests + full suite
node test-table.cjs            # regression suite only (source file)
node test-table.cjs --bundle   # ...and re-check the built bundle in a browser
bash build_table.sh            # rebuild dist/periodic-table-standalone.html
python3 test_gen_data.py       # data pipeline tests (no network needed)
node scripts/probe-calc.cjs    # calculator smoke probe
```

## Data pipeline

`data/*.json` -> `python3 gen_data.py` -> `elements.js` -> `bash build_table.sh`
-> `dist/periodic-table-standalone.html`. Never hand-edit `elements.js`; the
frozen reference values in `test-table.cjs` (`data integrity` suite) catch
accidental changes.

Infobox pages are cached in `data/` and fetched with `redirects=1`, since the
API returns only `#REDIRECT` for an alias page - those stubs carry no fields at
all, so a cached stub is refetched rather than trusted. Where the 2013 seed
table in `archive/` disagrees with the infobox (arsenic's "melting point" is
CRC's 817 C typed as kelvin; caesium's boiling point is 1643 K against the
infobox's 944 K), `SEED_CORRECTIONS` in `gen_data.py` pins the checked value,
and every thermal number still inherited from the seed table is listed at the
end of a run so it can be audited. Those numbers carry an `est` flag in the
generated data so the UI says "estimate" instead of presenting them as measured
(only astatine and francium still need it - their infoboxes give no melting or
boiling point at all).

## PCB Design

Open **PCB Design** in the sidebar to size traces and vias, solve for impedance,
check skew, budget rail power and sweep a decoupling network. The six tools
share an editable board setup. See the [PCB guide](PCB.md) for a worked
example, model limits and instructions for saving a design.

## Engineering calculators and verdicts

The tools tab carries 91 cards: 89 calculator panels that compute an answer, plus the
design sheet and a constants reference. They take 293 numeric inputs and 114 selectors,
backed by 410 keys in the `tools` state object.

Twenty of the calculators do more than print a number: each grades the result against
a named limit (PASS / marginal / FAIL), says where that limit comes from, and runs the
algebra backwards where the design has a size to solve for. Fifteen are there at load -
beam bending, column buckling, pressure vessel wall, bolt preload, wire ampacity,
conductor voltage drop, fault current and interrupting rating, fuse sizing, PCB trace,
current sense shunt, MOSFET loss, transformer core, I2C pull-up, LED series resistor and
battery discharge rate - and smoothing capacitor ripple joins them once the panel is in
check mode, since sizing mode has no verdict to register.

Any verdict can be pushed into a design sheet (`ptDesignSheet` in localStorage, alongside
the saved filters) holding title, timestamp, verdict, inputs and reasoning, then exported
as CSV or cleared row by row. Captures are explicit rather than automatic, so typing in
a field does not pile up rows, and an identical re-capture is skipped.

Limits are always sourced: a code clause, a textbook rule, or a derived physical quantity.
The fuse melting I²t, for instance, comes from the adiabatic integral for a copper
element at 600 A/mm² rather than a datasheet figure, and the panel says so in as many
words. Where the app cannot know a limit it refuses rather than guesses.

## Conventions

- US customary display is dual-unit only when `state.units === 'US'`.
- Physical-dimension inputs go through `dim()` (range guard) and every
  computed result has an `isFinite` backstop before rendering.
- Hash state (`#t=...&q=...&sel=Z`) is the share/link mechanism; writes are
  batched, `commitHash()` flushes when the URL is needed immediately.
