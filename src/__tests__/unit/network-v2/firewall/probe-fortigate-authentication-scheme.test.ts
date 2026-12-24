/**
 * Measured on the real FortiOS 7.6.2 box (after the worker restart, one probe per method): the attributes of
 * an authentication scheme follow its methods (negotiate-ntlm and kerberos-keytab for negotiate;
 * domain-controller and fsso-agent-for-ntlm for ntlm and negotiate; require-tfa for basic and form;
 * saml-server and saml-timeout 30-1200 for saml; user-cert for cert; user-database for basic, digest, form,
 * saml and cert) with their wording (`node_check_object` for domain-controller, datasource for the
 * references); an authentication rule names `name` for a bad srcintf and `sso-auth-method` for a bad scheme.
 * Before the fix 6 of the 7 cases fall; the plain method is the witness.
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

const scheme = (method: string): string[] => ['config authentication scheme', 'edit "sc1"', `set method ${method}`];

describe('authentication scheme and rule', () => {
  it('WITNESS: a method is accepted', async () => {
    expect((await lab(...scheme('basic')))[2]).toBe('');
  });
  it('basic exposes require-tfa and not domain-controller', async () => {
    const out = await lab(...scheme('basic'), 'set require-tfa enable', 'set domain-controller x');
    expect(out[3]).toBe('');
    expect(out[4]).toContain("command parse error before 'domain-controller'");
  });
  it('ntlm exposes domain-controller (node_check_object) and fsso-agent-for-ntlm (datasource)', async () => {
    const out = await lab(...scheme('ntlm'), 'set domain-controller bogus', 'set fsso-agent-for-ntlm bogus');
    expect(out[3]).toContain('node_check_object fail! for domain-controller bogus');
    expect(out[4]).toContain('entry not found in datasource');
  });
  it('negotiate exposes negotiate-ntlm and kerberos-keytab', async () => {
    const out = await lab(...scheme('negotiate'), 'set negotiate-ntlm disable', 'set kerberos-keytab bogus');
    expect(out[3]).toBe('');
    expect(out[4]).toContain('entry not found in datasource');
  });
  it('saml exposes saml-server and a 30-1200 timeout', async () => {
    const out = await lab(...scheme('saml'), 'set saml-timeout 0');
    expect(out[3]).toContain('must be in the range of 30-1200');
  });
  it('cert exposes user-cert', async () => {
    expect((await lab(...scheme('cert'), 'set user-cert enable'))[3]).toBe('');
  });
  it('a rule names the checked field', async () => {
    const out = await lab('config authentication rule', 'edit "ru1"', 'set srcintf bogus', 'set sso-auth-method bogus');
    expect(out[2]).toContain('node_check_object fail! for name bogus');
    expect(out[3]).toContain('node_check_object fail! for sso-auth-method bogus');
  });
});
