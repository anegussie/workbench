#!/bin/sh
# check.sh - one command to verify the periodic table project.
#
#   sh check.sh                # everything
#   sh check.sh ai             # one part: ai, models or browser
#   sh check.sh browser 2/4    # the second of four parts of the browser suite, for parallel jobs; ai takes a part too
#
# Builds the standalone bundle first, then runs the tests, so the bundle guard always checks the artifact
# that matches the current source. Exits non-zero on the first failure (set -e).
set -eu
cd "$(dirname "$0")"
part="${1:-all}"
case "$part" in all|ai|models|browser) ;; *) echo "check.sh: unknown part '$part' (use ai, models or browser)" >&2; exit 2 ;; esac
runs() { [ "$part" = all ] || [ "$part" = "$1" ]; }

echo "== build bundle =="
bash build_table.sh

if runs ai; then
  echo
  echo "== AI, CLI & MCP tests =="
  if [ -n "${2:-}" ]; then node scripts/test-ai.cjs --shard "$2"; else node scripts/test-ai.cjs; fi
fi

if runs models; then
  echo
  echo "== generator and model tests =="
  python3 test_gen_data.py
  node scripts/test-ci.cjs
  node scripts/test-cpu.cjs
  node scripts/test-gpu.cjs
  node scripts/test-eda.cjs
  node scripts/test-dsp.cjs
  node scripts/test-analysis.cjs
fi

if runs browser; then
  echo
  echo "== browser regression suite =="
  if [ -n "${2:-}" ]; then node test-table.cjs --shard "$2"; else node test-table.cjs; fi
fi

echo
echo "check.sh: all green"
