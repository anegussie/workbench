BITS 64
section .data
gdt_a:
  dq 0
section .text
_start:
  mov edi, gdt_a
  end
