/**
 * Measured on the real FortiOS 7.6.2 box (families corpus 212-215, 271): an attribute that does not
 * apply in the current configuration takes no part in word matching, so `set password` on an LDAP
 * server of type simple is ambiguous between the two visible `password-*` attributes, while
 * `set username` stays a parse error; `diagnose test authserver ldap` has the box's usage line and
 * its invalid server wording. Before the fix 3 of 5 cases fall; the two that pass either way are
 * the witnesses (type regular accepts username and password; an unavailable word with no visible
 * extension is still a parse error).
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

describe('unavailable attributes and LDAP test command', () => {
  it('password is ambiguous on a simple LDAP server', async () => {
    const out = await lab('config user ldap', 'edit l', 'set password abc');
    expect(out[2]).toContain("ambiguous command before 'password'");
  });
  it('username stays a parse error (witness)', async () => {
    const out = await lab('config user ldap', 'edit l', 'set username x');
    expect(out[2]).toContain("command parse error before 'username'");
  });
  it('type regular accepts username and password (witness)', async () => {
    const out = await lab('config user ldap', 'edit l', 'set type regular', 'set username x', 'set password abc');
    expect(out[3]).toBe('');
    expect(out[4]).toBe('');
  });
  it('the ldap test prints the usage line without arguments', async () => {
    expect((await lab('diagnose test authserver ldap'))[0]).toBe('<server_name> <username> <password>');
  });
  it('the ldap test names an unknown server', async () => {
    expect((await lab('diagnose test authserver ldap nope u1 abc'))[0]).toBe("'nope' is not a valid ldap server name");
  });
});
