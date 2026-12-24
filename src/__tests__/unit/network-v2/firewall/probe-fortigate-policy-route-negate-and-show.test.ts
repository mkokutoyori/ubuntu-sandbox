/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 213, 241, 245): `router policy` has input-device-negate,
 * src-negate and dst-negate (evaluated here: a negated list matches what it does not name), refuses an entry with
 * neither gateway nor output-device (`Both gateway and output-device are null.`, -103), shows its ports only for
 * tcp/udp/sctp and orders gateway and output-device after them in `show full`, which omits the empty lists. Before the
 * fix 4 of the 8 cases fall; the other four pass either way (the two WITNESSES, a plain source prefix and an entry with a
 * gateway, the deny entry and the hidden-port case, which the old spec refused for another reason). The -103 refusal is measured for a
 * permit entry (the default) only; a deny entry without a device is kept, as the existing proute probes expect.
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

const probe = (sourceIP: string, ingressInterface = 'port1') => ({
  ingressInterface, sourceIP, destinationIP: '10.1.0.5', protocol: 6, sourcePort: 1000, destinationPort: 80,
});
const NET = [{ network: '10.0.0.0', mask: '255.255.255.0' }];

describe('policy route negation and show', () => {
  it('WITNESS: a plain source prefix matches', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2', sourcePrefixes: NET });
    expect(table.evaluate(probe('10.0.0.9'))?.outputDevice).toBe('port2');
  });
  it('a negated source prefix matches what it does not name', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2', sourcePrefixes: NET, sourceNegate: true });
    expect(table.evaluate(probe('10.0.0.9'))).toBeUndefined();
    expect(table.evaluate(probe('10.9.9.9'))?.outputDevice).toBe('port2');
  });
  it('a negated input device matches the other interfaces', () => {
    const table = new PolicyRouteTable();
    table.upsert({ id: '1', outputDevice: 'port2', inputDevices: ['port1'], inputDeviceNegate: true });
    expect(table.evaluate(probe('10.0.0.9', 'port1'))).toBeUndefined();
    expect(table.evaluate(probe('10.0.0.9', 'port3'))?.outputDevice).toBe('port2');
  });
  it('an entry with neither gateway nor output-device is refused', async () => {
    const out = (await lab('config router policy', 'edit 1', 'end'))[2];
    expect(out).toContain('Both gateway and output-device are null.');
    expect(out).toContain('Return code -103');
  });
  it('a deny entry without a device is kept', async () => {
    expect((await lab('config router policy', 'edit 1', 'set action deny', 'end'))[3]).toBe('');
  });
  it('WITNESS: an entry with a gateway is kept', async () => {
    expect((await lab('config router policy', 'edit 1', 'set gateway 10.0.0.254', 'end'))[3]).toBe('');
  });
  it('the ports are hidden until the protocol carries them', async () => {
    const out = await lab('config router policy', 'edit 1', 'set start-port 80');
    expect(out[2]).toContain("command parse error before 'start-port'");
  });
  it('show full orders the entry as the box does and omits the empty lists', async () => {
    const out = (await lab('config router policy', 'edit 1', 'show full'))[2];
    expect(out).toContain('set input-device-negate disable');
    expect(out).toContain("set output-device ''");
    expect(out).not.toContain('set src ');
    expect(out.indexOf('set gateway')).toBeLessThan(out.indexOf('set output-device'));
  });
});
