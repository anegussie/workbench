#!/bin/sh
# build.sh - assemble two_gdt_flat.asm into a 64-bit object
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
echo "Assembling two_gdt_flat.asm ..."
nasm -felf64 two_gdt_flat.asm -o two_gdt_flat.o
echo "Done. Produced: $DIR/two_gdt_flat.o"
