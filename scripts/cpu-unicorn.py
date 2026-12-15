"""Independent RV32 reference for completed, trap-free runs with disjoint code/data."""
import json
from pathlib import Path
from unicorn import Uc, UC_ARCH_RISCV, UC_MODE_RISCV32, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE
from unicorn.riscv_const import UC_RISCV_REG_X0, UC_RISCV_REG_PC

expected = json.loads(Path('expected.json').read_text())
code = b''.join(int(word, 16).to_bytes(4, 'little') for word in Path('program.hex').read_text().split())
cpu = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32)
cpu.mem_map(0, 16384)
cpu.mem_write(0, code)
for address, value in expected['initial'].items():
    if int(address) < len(code):
        raise ValueError('Unicorn requires disjoint code and data')
    cpu.mem_write(int(address), value.to_bytes(4, 'little'))
pcs = []


def access(machine, kind, address, size, value, context):
    if address < len(code) or address + size > 4096:
        raise ValueError('Unicorn requires disjoint code and data in 4 KiB')


cpu.hook_add(UC_HOOK_MEM_READ | UC_HOOK_MEM_WRITE, access)
cpu.hook_add(UC_HOOK_CODE, lambda machine, pc, size, data: pcs.append(pc))
cpu.emu_start(0, len(code), count=4097)
if pcs != expected['pcs'] or cpu.reg_read(UC_RISCV_REG_PC) != len(code):
    raise ValueError('Unicorn retired PC trace differs')
for i, v in enumerate(expected['regs']):
    if cpu.reg_read(UC_RISCV_REG_X0 + i) != v & 0xffffffff:
        raise ValueError(f'Unicorn x{i} differs')
for addr in range(len(code), 4096, 4):
    if int.from_bytes(cpu.mem_read(addr, 4), 'little', signed=True) != expected['memory'].get(str(addr), 0):
        raise ValueError(f'Unicorn RAM differs at {addr}')
print(f'PASS {len(pcs)} PCs, 32 registers and non-code RAM')
