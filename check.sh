#!/bin/sh
# check.sh - one command to verify the periodic table project.
#
#   sh check.sh
#
# Builds the standalone bundle first, then runs the full regression suite so the
# bundle guard always checks the artifact that matches the current source.
# Exits non-zero on the first failure (set -e).
set -eu
cd "$(dirname "$0")"

echo "== build bundle =="
bash build_table.sh

echo
echo "== generator tests =="
python3 test_gen_data.py

echo
echo "== AI, CLI & MCP tests =="
node scripts/test-ai.cjs
node scripts/test-cpu.cjs
node scripts/test-gpu.cjs
node scripts/test-eda.cjs
node scripts/test-analysis.cjs

echo
echo "== regression suite =="
node test-table.cjs

echo
echo "check.sh: all green"
