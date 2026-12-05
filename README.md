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
| `check.sh` | Build + test in one command. |
| `scripts/probe-calc.cjs` | Headless smoke probe for the calculators. |
| `archive/` | One-off audit/QA scripts and artifacts from earlier sessions. |

Other projects (GDT assembly, 8-bit adder, PLL design) share this directory
but are unrelated; their files are at the root and in `REVIEW.md` / `todo.md`.

## Commands

```sh
sh check.sh                    # build bundle + run full suite (must be green)
node test-table.cjs            # regression suite only (source file)
node test-table.cjs --bundle   # ...and re-check the built bundle in a browser
bash build_table.sh            # rebuild dist/periodic-table-standalone.html
node scripts/probe-calc.cjs    # calculator smoke probe
```

## Data pipeline

`data/*.json` -> `python3 gen_data.py` -> `elements.js` -> `bash build_table.sh`
-> `dist/periodic-table-standalone.html`. Never hand-edit `elements.js`; the
frozen reference values in `test-table.cjs` (`data integrity` suite) catch
accidental changes.

## Conventions

- US customary display is dual-unit only when `state.units === 'US'`.
- Physical-dimension inputs go through `dim()` (range guard) and every
  computed result has an `isFinite` backstop before rendering.
- Hash state (`#t=...&q=...&sel=Z`) is the share/link mechanism; writes are
  batched, `commitHash()` flushes when the URL is needed immediately.