/**
 * Measured on the real FortiOS 7.6.2 box (corpus vpn2 and `set ?` / `show full`): the explicit FTP proxy shows
 * incoming-port, incoming-ip, outgoing-ip, sec-default-action and server-data-mode once enabled, and ssl-cert,
 * ssl-dh-bits (768-2048) and ssl-algorithm once FTPS is on; an incoming port out of 0-65535 is a
 * node_check_object failure. Before the fix 5 of the 7 cases fall; the status switch is the witness and the disabled-proxy listing passes either way (structural).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of ['config ftp-proxy explicit', ...lines]) out.push((await fw.executeCommand(line)).trim());
  return out.slice(1);
}

describe('explicit FTP proxy', () => {
  it('WITNESS: status enables', async () => {
    expect((await lab('set status enable'))[0]).toBe('');
  });
  it('the proxy attributes appear with the status', async () => {
    const out = await lab('set incoming-port 2121', 'set status enable', 'set incoming-port 2121');
    expect(out[0]).toContain("command parse error before 'incoming-port'");
    expect(out[2]).toBe('');
  });
  it('an incoming port above 65535 fails the node check', async () => {
    const out = await lab('set status enable', 'set incoming-port 70000');
    expect(out[1]).toContain('node_check_object fail! for incoming-port 70000');
  });
  it('sec-default-action and server-data-mode take their choices', async () => {
    const out = await lab('set status enable', 'set sec-default-action bogus', 'set sec-default-action accept', 'set server-data-mode passive');
    expect(out[1]).toContain("command parse error before 'bogus'");
    expect(out[2]).toBe('');
    expect(out[3]).toBe('');
  });
  it('an invalid incoming-ip is refused', async () => {
    expect((await lab('set status enable', 'set incoming-ip 999.9.9.9'))[1]).toContain('invalid ip address');
  });
  it('FTPS exposes ssl-cert and ssl-dh-bits', async () => {
    const out = await lab('set status enable', 'set ssl-cert bogus', 'set ssl enable', 'set ssl-cert bogus', 'set ssl-dh-bits 2048', 'set ssl-dh-bits bogus');
    expect(out[1]).toContain("command parse error before 'ssl-cert'");
    expect(out[3]).toContain('entry not found in datasource');
    expect(out[4]).toBe('');
    expect(out[5]).toContain("command parse error before 'bogus'");
  });
  it('show full of a disabled proxy lists only the switches', async () => {
    const out = (await lab('show full'))[0];
    expect(out).not.toContain('incoming-port');
  });
});
