/**
 * Measured on the real FortiOS 7.6.2 box (corpora vpn2, sysmisc): an address typed in `ntp source-ip`, in a
 * `vpn certificate crl` entry `source-ip` and in `ftp-proxy explicit incoming-ip`/`outgoing-ip` must belong to an
 * interface (`<ip> does not match any interface ip in vdom root.` -8, `No manual addressing interface has this IP
 * address` -651). Before the fix 5 of the 8 cases fall; the three WITNESSES (an owned address is accepted by ntp and by ftp-proxy, 0.0.0.0 is
 * accepted) pass either way and prove the lab is sound.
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

const OWNED = ['config system interface', 'edit port2', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'next', 'end'];

describe('an address must be owned by an interface', () => {
  it('WITNESS: an owned address is accepted by ntp', async () => {
    const out = await lab(...OWNED, 'config system ntp', 'set source-ip 10.0.0.1');
    expect(out[out.length - 1]).toBe('');
  });
  it('WITNESS: 0.0.0.0 is accepted by ntp', async () => {
    const out = await lab('config system ntp', 'set source-ip 0.0.0.0');
    expect(out[1]).toBe('');
  });
  it('ntp source-ip refuses an address no interface owns', async () => {
    const out = await lab('config system ntp', 'set source-ip 10.0.0.9');
    expect(out[1]).toContain('10.0.0.9 does not match any interface ip in vdom root.');
    expect(out[1]).toContain('Return code -8');
  });
  it('ntp source-ip refuses it after another address was configured', async () => {
    const out = await lab(...OWNED, 'config system ntp', 'set source-ip 10.0.0.9');
    expect(out[out.length - 1]).toContain('does not match any interface ip');
  });
  it('crl source-ip refuses an address no interface owns', async () => {
    const out = await lab('config vpn certificate crl', 'edit "c1"', 'set source-ip 10.0.0.9');
    expect(out[2]).toContain('10.0.0.9 does not match any interface ip in vdom root.');
  });
  it('ftp proxy incoming-ip refuses an address no interface owns', async () => {
    const out = await lab('config ftp-proxy explicit', 'set status enable', 'set incoming-ip 10.0.0.1');
    expect(out[2]).toContain('No manual addressing interface has this IP address');
    expect(out[2]).toContain('Return code -651');
  });
  it('ftp proxy outgoing-ip refuses an address no interface owns', async () => {
    const out = await lab('config ftp-proxy explicit', 'set status enable', 'set outgoing-ip 10.0.0.2');
    expect(out[2]).toContain('No manual addressing interface has this IP address');
  });
  it('ftp proxy outgoing-ip accepts an owned address', async () => {
    const out = await lab(...OWNED, 'config ftp-proxy explicit', 'set status enable', 'set outgoing-ip 10.0.0.1');
    expect(out[out.length - 1]).toBe('');
  });
});
