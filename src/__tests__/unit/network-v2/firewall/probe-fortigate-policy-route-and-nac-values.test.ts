/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 215, 217, 248, 250, 338): router policy `src` refuses an invalid
 * IPv4 prefix (-45) and `input-device` an unknown interface (datasource, -3); policy6 `dst`/`src` refuse an invalid
 * IPv6 prefix (`invalid IPv6 address`, -8), `gateway` an invalid address, `input-device` an unknown interface; a
 * nac-policy `mac` refuses a bad format (-651). Before the fix 6 of the 7 cases fall; the WITNESS (a valid prefix is
 * accepted) passes either way.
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

describe('policy route and nac policy values', () => {
  it('WITNESS: a valid IPv4 prefix is accepted', async () => {
    expect((await lab('config router policy', 'edit 1', 'set src 10.0.0.0/24'))[2]).toBe('');
  });
  it('router policy refuses an invalid prefix', async () => {
    const out = (await lab('config router policy', 'edit 1', 'set src 999.0.0.0/24'))[2];
    expect(out).toContain('node_check_object fail! for subnet 999.0.0.0/24');
    expect(out).toContain('Return code -45');
  });
  it('router policy refuses an unknown input device', async () => {
    expect((await lab('config router policy', 'edit 1', 'set input-device bogus'))[2]).toContain('entry not found in datasource');
  });
  it('policy6 refuses an invalid destination prefix', async () => {
    const out = (await lab('config router policy6', 'edit 1', 'set dst bogus'))[2];
    expect(out).toContain('invalid IPv6 address');
    expect(out).toContain('node_check_object fail! for addr6 bogus');
  });
  it('policy6 refuses an invalid gateway', async () => {
    expect((await lab('config router policy6', 'edit 1', 'set gateway bogus'))[2]).toContain('invalid ipv6 address');
  });
  it('policy6 refuses an unknown input device', async () => {
    expect((await lab('config router policy6', 'edit 1', 'set input-device bogus'))[2]).toContain('entry not found in datasource');
  });
  it('nac-policy refuses a bad mac format', async () => {
    const out = (await lab('config user nac-policy', 'edit "np1"', 'set mac bogus'))[2];
    expect(out).toContain('Invalid or Not supported MAC address format.');
    expect(out).toContain('Return code -651');
  });
});
