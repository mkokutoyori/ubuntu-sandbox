/**
 * Measured on the real FortiOS 7.6.2 box (corpus syntax2 209 and 243): `get` of a firewall address prints `tagging:`
 * (the empty child table), then `allow-routing` and `fabric-object`, both before `subnet`. Before the fix 2 of the 4
 * cases fall; the other two pass either way (the WITNESS, and the ordering case, whose indexOf is -1 before the fix).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

const ADDRESS = ['config firewall address', 'edit "a1"', 'set subnet 1.1.1.1 255.255.255.255'];

describe('get firewall address', () => {
  it('WITNESS: color comes before subnet', async () => {
    const out = (await lab(...ADDRESS, 'get'))[3];
    expect(out.indexOf('color')).toBeLessThan(out.indexOf('subnet'));
  });
  it('prints the empty tagging table after color', async () => {
    const out = (await lab(...ADDRESS, 'get'))[3];
    expect(out.indexOf('color')).toBeLessThan(out.indexOf('tagging:'));
  });
  it('prints allow-routing and fabric-object disabled', async () => {
    const out = (await lab(...ADDRESS, 'get'))[3];
    expect(out).toContain('allow-routing       : disable');
    expect(out).toContain('fabric-object       : disable');
  });
  it('puts them before subnet', async () => {
    const out = (await lab(...ADDRESS, 'get'))[3];
    expect(out.indexOf('fabric-object')).toBeLessThan(out.indexOf('subnet'));
  });
});
