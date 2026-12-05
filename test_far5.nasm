BITS 64
section .text
_start:
  ; Far jump in NASM 64-bit: jmp [segment] offset (both from memory)
  ; or far jump with selector from memory
  ; In NASM, far jump syntax: jmp [ds:selector] offset or jmp [mem64]
  ; Let's try: jmp [0x0000], 0x0000
  jmp [0x0000], 0x0000
