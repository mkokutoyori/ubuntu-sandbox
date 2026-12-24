/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 28, 162, 285): `show full` of an application list orders
 * replacemsg-group and extended-log before other-application-action and prints `unset p2p-block-list` while empty;
 * ips settings prints `ips-packet-quota` as a plain integer; tacacs+ accepts `authorization`. Before the fix 4 of the
 * 4 cases fall.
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

describe('application list order, ips quota, tacacs+ authorization', () => {
  it('replacemsg-group and extended-log come before other-application-action', async () => {
    const out = (await lab('config application list', 'edit "al1"', 'show full'))[2];
    expect(out.indexOf('replacemsg-group')).toBeLessThan(out.indexOf('other-application-action'));
    expect(out.indexOf('extended-log')).toBeLessThan(out.indexOf('other-application-action'));
  });
  it('the empty p2p-block-list prints as unset', async () => {
    expect((await lab('config application list', 'edit "al1"', 'show full'))[2]).toContain('unset p2p-block-list');
  });
  it('ips-packet-quota is an unquoted integer', async () => {
    const out = (await lab('config ips settings', 'show full'))[1];
    expect(out).toContain('set ips-packet-quota 0');
  });
  it('tacacs+ accepts authorization', async () => {
    expect((await lab('config user tacacs+', 'edit "t1"', 'set authorization enable'))[2]).toBe('');
  });
});
