; two_gdt_flat.asm - 64-bit long-mode GDT demo with two GDTs
; Demonstrates two separate flat memory spaces using two GDTs (GDT_A, GDT_B).
; Each GDT has 4 descriptors: null, user-flat, kernel-flat, padding.
;
; Descriptor encoding for 64-bit long-mode flat 4K segments:
;   0x0010000000000040 = flat code  4K kernel (RPL=0, present=1, D=1)
;   0x0008000000000040 = flat data  4K kernel (RPL=0, present=1, D=1)
;   0x0010000000000140 = flat code  4K user   (RPL=3, present=1, D=1)
;   0x0008000000000140 = flat data  4K user   (RPL=3, present=1, D=1)
;   0x0000000000000000 = null descriptor
;
; Selector arithmetic (seg_index * 16 = descriptor offset):
;   slot 0 -> offset 0x00, selector 0x00 (null)
;   slot 1 -> offset 0x10, selector 0x40 (user-flat)
;   slot 2 -> offset 0x20, selector 0x80 (kernel-flat)
;   slot 3 -> offset 0x30, selector 0xC0 (padding)

section .text
global _start

_start:
    ; GDT_A demo: load GDT_A user-flat selector 0x40 into FS
    mov ax, 0x40
    mov fs, ax

    ; GDT_B demo: load GDT_B user-flat selector 0xC0 into FS
    mov ax, 0xC0
    mov fs, ax

    hlt

section .data align=16

; -----------------------------------------------------------------
; GDT_A: first GDT with 4 descriptors
;   slot 0: null           selector 0x00
;   slot 1: user-flat data selector 0x40
;   slot 2: kernel-flat data selector 0x80
;   slot 3: padding        selector 0xC0
; -----------------------------------------------------------------
GDT_A:
    dq 0x0000000000000000   ; descriptor 0: null
    dq 0x0008000000000140   ; descriptor 1: flat data 4K user    (selector 0x40)
    dq 0x0008000000000040   ; descriptor 2: flat data 4K kernel (selector 0x80)
    dq 0x0000000000000000   ; descriptor 3: padding             (selector 0xC0)

; -----------------------------------------------------------------
; GDT_B: second GDT with 4 descriptors
;   slot 0: null           selector 0x00
;   slot 1: user-flat data selector 0x40
;   slot 2: kernel-flat data selector 0x80
;   slot 3: padding        selector 0xC0
; -----------------------------------------------------------------
GDT_B:
    dq 0x0000000000000000   ; descriptor 0: null
    dq 0x0008000000000140   ; descriptor 1: flat data 4K user    (selector 0x40)
    dq 0x0008000000000040   ; descriptor 2: flat data 4K kernel (selector 0x80)
    dq 0x0000000000000000   ; descriptor 3: padding             (selector 0xC0)
