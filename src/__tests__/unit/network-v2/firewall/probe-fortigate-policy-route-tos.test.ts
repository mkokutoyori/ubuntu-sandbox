/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 231, 232 plus a follow-up capture): `router policy` has `tos` and
 * `tos-mask`, both 0x00-0xFF (`value 'x' is out of range, please enter a value between 0x00 and 0xFF`, -651). The
 * simulator evaluates them: a packet matches when (packet tos & tos-mask) equals (tos & tos-mask), a mask of 0 checking
 * nothing. Before the fix 3 of the 6 cases fall (the mismatch and the two CLI cases); the other three pass either way
 * (the WITNESS, the matching mark and the zero mask, because tos was ignored).
 */
import { describe, it, expect } from 'vitest';
import { PolicyRouteTable } from '@/network/devices/firewall/l3/PolicyRouteTable';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

const probe = (tos: number) => ({
  ingressInterface: 'port1', sourceIP: '10.0.0.5', destinationIP: '10.1.0.5', protocol: 6, sourcePort: 1000, destinationPort: 80, tos,
});

describe('policy route tos', () => {
  it('WITNESS: an entry without tos matches any tos', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2' });
    expect(table.evaluate(probe(0x10))?.outputDevice).toBe('port2');
  });
  it('a tos entry matches the marked packet', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2', tos: 0x10, tosMask: 0xf0 });
    expect(table.evaluate(probe(0x1c))?.outputDevice).toBe('port2');
  });
  it('a tos entry does not match another mark', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2', tos: 0x10, tosMask: 0xf0 });
    expect(table.evaluate(probe(0x20))).toBeUndefined();
  });
  it('a mask of zero checks nothing', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2', tos: 0x10, tosMask: 0 });
    expect(table.evaluate(probe(0x20))?.outputDevice).toBe('port2');
  });
  it('the CLI accepts tos and tos-mask', async () => {
    const out = await lab('config router policy', 'edit 1', 'set tos 0x10', 'set tos-mask 0xf0');
    expect(out.slice(2)).toEqual(['', '']);
  });
  it('the CLI refuses a value out of range', async () => {
    const out = (await lab('config router policy', 'edit 1', 'set tos 0x1ff'))[2];
    expect(out).toContain("value '0x1ff' is out of range, please enter a value between 0x00 and 0xFF");
    expect(out).toContain('Return code -651');
  });
});
