BITS 64
section .text
_start:
  mov rax, 0x1234
  jmp 0x00, rax
  jmp rel 0x00
  jmp $
