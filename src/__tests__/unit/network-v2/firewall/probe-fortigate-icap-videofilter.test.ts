/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3): an ICAP profile exposes request-server/-failure once
 * request is on (server MUST be set at next), response-server/-failure/-req-hdr once response is on and
 * preview-data-length (0-4096) once preview is on; an ICAP server refuses a bad address with
 * `invalid IP address format/value` and carries ssl-cert once secure is on; a videofilter profile checks its
 * replacemsg-group against the datasource. Before the fix 6 of the 7 cases fall; the plain `set request enable` is the witness.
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

describe('icap profile, icap server, videofilter profile', () => {
  const profile = ['config icap profile', 'edit "i1"'];
  it('WITNESS: request enables', async () => {
    expect((await lab(...profile, 'set request enable'))[2]).toBe('');
  });
  it('request-server exists with request and is mandatory at next', async () => {
    const out = await lab(...profile, 'set request-server bogus', 'set request enable', 'set request-server bogus', 'next');
    expect(out[2]).toContain("command parse error before 'request-server'");
    expect(out[4]).toContain('entry not found in datasource');
    expect(out[5]).toContain("Attribute 'request-server' MUST be set.");
  });
  it('request-failure takes error or bypass', async () => {
    const out = await lab(...profile, 'set request enable', 'set request-failure bogus', 'set request-failure bypass');
    expect(out[3]).toContain("command parse error before 'bogus'");
    expect(out[4]).toBe('');
  });
  it('preview-data-length follows preview and stops at 4096', async () => {
    const out = await lab(...profile, 'set preview-data-length 10', 'set preview enable', 'set preview-data-length 5000');
    expect(out[2]).toContain("command parse error before 'preview-data-length'");
    expect(out[4]).toContain('must be in the range of 0-4096');
  });
  it('an ICAP server names the invalid address', async () => {
    const out = await lab('config icap server', 'edit "sv1"', 'set ip-address 999.9.9.9');
    expect(out[2]).toContain('invalid IP address format/value 999.9.9.9');
  });
  it('an ICAP server checks ssl-cert once secure', async () => {
    const out = await lab('config icap server', 'edit "sv1"', 'set ssl-cert bogus', 'set secure enable', 'set ssl-cert bogus');
    expect(out[2]).toContain("command parse error before 'ssl-cert'");
    expect(out[4]).toContain('entry not found in datasource');
  });
  it('a videofilter profile checks its replacemsg-group', async () => {
    const out = await lab('config videofilter profile', 'edit "v1"', 'set replacemsg-group bogus');
    expect(out[2]).toContain('entry not found in datasource');
  });
});
