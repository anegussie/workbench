BITS 64
SECTION .data
GDT_A:
  dq 0
  dq 0
GDT_B:
  dq 0
  dq 0
SECTION .text
_start:
  lgd GDT_A
  jmp _start
