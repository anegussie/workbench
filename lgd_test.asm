BITS 64
section .data
gdt_a:
  dq 0
  dq 0x0000000000000000
section .text
_start:
  lgd gdt_a
  end
