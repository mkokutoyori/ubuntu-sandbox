/**
 * `firewall vip6` of type server-load-balance measured on the real FortiOS 7.6.2 box (corpus nat6):
 * ldb-method, server-type (required), monitor, extport, and a realservers table whose ip cannot be
 * `::`. The settings are stored and rendered but not evaluated (no IPv6 load balancer exists: TODO.md).
 * Before the fix all 6 cases fall; there is no witness.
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

const start = ['config firewall vip6', 'edit v', 'set type server-load-balance'];

describe('vip6 server load balance', () => {
  it('server-type and ldb-method exist and refuse bad values', async () => {
    const out = await lab(...start, 'set server-type tcp', 'set ldb-method round-robin', 'set server-type bogus', 'set ldb-method bogus');
    expect(out[3]).toBe('');
    expect(out[4]).toBe('');
    expect(out[5]).toContain("command parse error before 'bogus'");
    expect(out[6]).toContain("command parse error before 'bogus'");
  });
  it('server-type is required', async () => {
    const out = await lab(...start, 'set extip 2001:db8::1', 'next');
    expect(out[4]).toContain("Attribute 'server-type' MUST be set.");
  });
  it('extport must be set before the commit', async () => {
    const out = await lab(...start, 'set server-type tcp', 'next');
    expect(out[4]).toContain('Attribute \'extport\' value \'0\' checking fail -650');
  });
  it('mappedip and portforward do not apply', async () => {
    const out = await lab(...start, 'set mappedip 2001:db8::2', 'set portforward enable');
    expect(out[3]).toContain("command parse error before 'mappedip'");
    expect(out[4]).toContain("command parse error before 'portforward'");
  });
  it('a real server needs an address', async () => {
    const out = await lab(...start, 'config realservers', 'edit 1', 'set port 80', 'next');
    expect(out[6]).toContain('Realserver IP cannot be any or multicast.');
  });
  it('a complete real server is accepted and rendered', async () => {
    const out = await lab(...start, 'set server-type tcp', 'set extport 80', 'config realservers', 'edit 1', 'set ip 2001:db8::5', 'next', 'end', 'show full');
    expect(out[8]).toBe('');
    expect(out[10]).toContain('set ip 2001:db8::5');
  });
});
