BITS 64
section .data
GDT:
  dq 0x000F0001
  dq 0x000F0003
section .text
_start:
  mov rax, 0
  lgd rax
  jmp 0x00, ax
