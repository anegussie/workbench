# Remaining GDT Assembly Work

- [ ] Confirm prior edits to two_gdt_flat.asm (descriptor fixes and added lgd lines)
- [ ] Apply correct NASM 64-bit lgd operand form so GDT_A and GDT_B loads are recognized as instructions
- [ ] Add far-jump/selector-load sequences for each GDT
- [ ] Verify nasm -felf64 exits 0 with no errors
