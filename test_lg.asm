BITS 64
SECTION .data
; --- GDT-A ---
GDT_A:
  dq 0x000F0001
  dq 0x00000000
  dq 0x000F0003
  dq 0x00000000
GDT_B:
  dq 0x000F0001
  dq 0x00000000
  dq 0x000F0003
  dq 0x00000000
SECTION .text
_start:
  mov rcx, 0
  mov ax, 0
  mov fs, ax
  jmp _start
  mov ax, 2
  mov fs, ax
  jmp _start
