BITS 64
section .text
_start:
  ; Far jump with both operands from registers
  mov ax, 0x0001
  mov bx, 0x0000
  jmp ax, bx
