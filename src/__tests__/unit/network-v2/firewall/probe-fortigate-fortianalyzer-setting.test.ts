/**
 * Measured on a fresh FortiOS 7.6.2 box (corpus misc 6-15): `log fortianalyzer setting` shows only status and
 * vrf-select while disabled and, with `status enable`, server, alt-server, serial (a list), upload-option
 * (store-and-upload, realtime, 1-minute, 5-minute), reliable, priority, enc-algorithm, ssl-min-proto-version,
 * source-ip (owned by an interface), interface-select-method and the rest; `get` prints an empty secret as nothing.
 * Stored and rendered; no FortiAnalyzer transport exists (recorded in TODO.md). Before the fix 5 of the 8 cases fall; the
 * other three pass either way (the WITNESS, the attributes hidden while disabled, and the max-log-rate refusal).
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

const FAZ = ['config log fortianalyzer setting', 'set status enable'];

describe('log fortianalyzer setting', () => {
  it('WITNESS: vrf-select exists while the setting is disabled', async () => {
    expect((await lab('config log fortianalyzer setting', 'set vrf-select 3'))[1]).toBe('');
  });
  it('the other attributes are hidden while disabled', async () => {
    expect((await lab('config log fortianalyzer setting', 'set server 10.0.0.9'))[1]).toContain("command parse error before 'server'");
  });
  it('server, serial and upload-option are accepted once enabled', async () => {
    const out = await lab(...FAZ, 'set server 10.0.0.9', 'set serial "FL0000"', 'set upload-option realtime');
    expect(out.slice(2)).toEqual(['', '', '']);
  });
  it('upload-option and reliable are closed', async () => {
    const out = await lab(...FAZ, 'set upload-option bogus', 'set reliable maybe');
    expect(out[2]).toContain("command parse error before 'bogus'");
    expect(out[3]).toContain("command parse error before 'maybe'");
  });
  it('source-ip must belong to an interface', async () => {
    expect((await lab(...FAZ, 'set source-ip 10.9.9.9'))[2]).toContain('does not match any interface ip in vdom root.');
  });
  it('get prints serial quoted and an empty preshared-key as nothing', async () => {
    const out = (await lab(...FAZ, 'set serial "FL0000"', 'get'))[3];
    expect(out).toContain('serial              : "FL0000"');
    expect(out).toMatch(/preshared-key       :\s*\n/);
  });
  it('get shows the defaults of the box', async () => {
    const out = (await lab(...FAZ, 'get'))[2];
    expect(out).toContain('conn-timeout        : 10');
    expect(out).toContain('priority            : default');
  });
  it('max-log-rate is range checked', async () => {
    expect((await lab(...FAZ, 'set max-log-rate 999999'))[2]).toContain('Return code -61');
  });
});
