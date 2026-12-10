/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch 157): `router rip` carries a `redistribute` table with the
 * five predefined entries connected, static, ospf, bgp and isis (status disable, metric 0, routemap empty), printed by
 * `get` as `name: x   status: y   metric: n   routemap:`. The simulator hands the enabled ones to its RIP engine (a
 * metric of 0 meaning the default metric) with the route-map as the redistribution filter. isis has no engine source
 * and is stored only. Before the fix 3 of the 5 cases fall; the other two pass either way (the WITNESS, and the
 * withdrawal case, because nothing was ever handed to the engine).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<{ out: string[]; fw: FortiGate }> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return { out, fw };
}

const RIP = ['config router rip', 'config network', 'edit 1', 'set prefix 10.0.0.0 255.255.255.0', 'next', 'end'];

describe('router rip redistribute', () => {
  it('WITNESS: the RIP engine starts with a network', async () => {
    const { fw } = await lab(...RIP, 'end');
    expect(fw.getRouting().getRip()).not.toBeNull();
  });
  it('the five predefined entries are listed by get', async () => {
    const { out } = await lab('config router rip', 'get');
    expect(out[1]).toContain('name:     connected       status: disable            metric: 0           routemap:');
    expect(out[1]).toContain('== [ isis ]');
  });
  it('an enabled entry reaches the engine', async () => {
    const { fw } = await lab(...RIP, 'config redistribute', 'edit "static"', 'set status enable', 'set metric 3', 'next', 'end', 'end');
    expect(fw.getRouting().getRip()?.getConfig().redistribute.get('static')?.metric).toBe(3);
  });
  it('a metric of 0 leaves the engine default', async () => {
    const { fw } = await lab(...RIP, 'config redistribute', 'edit "connected"', 'set status enable', 'next', 'end', 'end');
    const held = fw.getRouting().getRip()?.getConfig().redistribute.get('connected');
    expect(held).toBeDefined();
    expect(held?.metric).toBeUndefined();
  });
  it('a disabled entry is withdrawn from the engine', async () => {
    const { fw } = await lab(...RIP, 'config redistribute', 'edit "static"', 'set status enable', 'next', 'end', 'end',
      'config router rip', 'config redistribute', 'edit "static"', 'set status disable', 'next', 'end', 'end');
    expect(fw.getRouting().getRip()?.getConfig().redistribute.has('static')).toBe(false);
  });
});
