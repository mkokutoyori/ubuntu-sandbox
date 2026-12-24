/*
 * Probe: `get hardware cpu` and `get hardware memory` exist on a real FortiOS 7.6.2 (measured on the vrnetlab image; the command-tree
 * fixture lists them under `get hardware`) and the simulator answered `command parse error`. `cpu` prints one /proc/cpuinfo block per
 * processor with tab-aligned keys (`processor\t: 0`, `model name\t: QEMU Virtual CPU version 2.5+`), the layout and the flags captured on
 * the real box; the processor count is the chassis one. `memory` is /proc/meminfo, the same text `diagnose hardware sysinfo memory`
 * prints (one source, reused, not a second renderer).
 * Discriminated with git stash on src/network: 3 of 4 fall before the change; the witness (`get hardware status` still answers) passes
 * either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import '../../new_firewall/fortigateBatteryHarness';

const boot = () => new FortiGate('firewall-fortinet', 'FGT', 0, 0);

describe('get hardware cpu and memory', () => {
  it('witness: get hardware status still answers', async () => {
    expect(await boot().executeCommand('get hardware status')).toContain('Model name:');
  });

  it('cpu prints one tab-aligned block per processor', async () => {
    const out = await boot().executeCommand('get hardware cpu');
    expect(out).toContain('processor\t: 0');
    expect(out).toContain('model name\t: QEMU Virtual CPU version 2.5+');
    expect(out.split('\n').filter((line) => line.startsWith('processor')).length).toBe(1);
  });

  it('memory is /proc/meminfo, like diagnose hardware sysinfo memory', async () => {
    const fortigate = boot();
    const memory = await fortigate.executeCommand('get hardware memory');
    expect(memory).toMatch(/^MemTotal:\s+\d+ kB/);
    expect(memory).toBe(await fortigate.executeCommand('diagnose hardware sysinfo memory'));
  });

  it('both words are offered by get hardware ?', async () => {
    const help = (await boot().executeCommand('get hardware ?'));
    expect(help).toContain('cpu');
    expect(help).toContain('memory');
  });
});
