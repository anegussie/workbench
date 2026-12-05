BITS 64
section .data
gdt_a:
  dq 0
section .text
_start:
  lgd qword [gdt_a]
  end
