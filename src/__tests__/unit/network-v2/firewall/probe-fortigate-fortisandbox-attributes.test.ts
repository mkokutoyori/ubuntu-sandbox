/**
 * Measured on a fresh FortiOS 7.6.2 box (corpus misc 198-209): `system fortisandbox` (with `status enable`, as the unit hides them otherwise) has server, source-ip (owned by
 * an interface), enc-algorithm (default or low on the trial image), ssl-min-proto-version (default, SSLv3, TLSv1,
 * TLSv1-1, TLSv1-2, TLSv1-3), interface-select-method, vrf-select, forticloud, inline-scan, ca and cn. Stored and
 * rendered, no submission engine (recorded in TODO.md). Before the fix 5 of the 7 cases fall; the other two pass either
 * way (the WITNESS, the email check of the previous commit, and the vrf-select range, refused before for another reason).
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

const SB = ['config system fortisandbox', 'set status enable'];

describe('system fortisandbox attributes', () => {
  it('WITNESS: a malformed email is refused', async () => {
    expect((await lab(...SB, 'set email bogus'))[2]).toContain('not a valid email address');
  });
  it('server is accepted, with a notice when the name does not resolve', async () => {
    const out = await lab(...SB, 'set server "sandbox.example.com"', 'show');
    expect(out[2]).toBe('Unknown host: sandbox.example.com');
    expect(out[3]).toContain('set server sandbox.example.com');
  });
  it('source-ip must belong to an interface', async () => {
    expect((await lab(...SB, 'set source-ip 10.9.9.9'))[2]).toContain('does not match any interface ip in vdom root.');
  });
  it('ssl-min-proto-version is a closed list', async () => {
    const out = await lab(...SB, 'set ssl-min-proto-version TLSv1-2', 'set ssl-min-proto-version bogus');
    expect(out[2]).toBe('');
    expect(out[3]).toContain("command parse error before 'bogus'");
  });
  it('enc-algorithm takes low and refuses high', async () => {
    const out = await lab(...SB, 'set enc-algorithm low', 'set enc-algorithm high');
    expect(out[2]).toBe('');
    expect(out[3]).toContain("command parse error before 'high'");
  });
  it('get lists the defaults of the box', async () => {
    const out = (await lab(...SB, 'get'))[2];
    expect(out).toContain('interface-select-method: auto');
    expect(out).toContain('enc-algorithm       : low');
    expect(out).toContain('ssl-min-proto-version: default');
  });
  it('vrf-select is a number', async () => {
    expect((await lab(...SB, 'set vrf-select 600'))[2]).toContain('Return code -61');
  });
});
