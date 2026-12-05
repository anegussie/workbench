BITS 64
section .text
_start:
  ; Far jump: selector:offset, both 16-bit
  ; In NASM, this is just "jmp selector, offset"
  ; The selector can be from a register or immediate
  ; For 64-bit, we need to use a register or immediate
  ; Let's try: mov ax, 0x0001; jmp ax, 0x0000
  mov ax, 0x0001
  jmp ax, 0x0000
