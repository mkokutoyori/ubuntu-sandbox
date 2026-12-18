/*
 * Probe: answers of `config user fsso`, `user krb-keytab`, `system dns-database` and `system fortiguard` measured on a real FortiOS
 * 7.6.2 build3462 (app capture, entries 258-272, 305-315, 352 and 398-425; utm3 capture, entries 23-35).
 * `ldap-server` names an entry of `user ldap` ("entry not found in datasource", -3); a `source-ip` the box does not own is refused
 * ("<ip> does not match any interface ip in vdom root.", -8); `set ssl enable` on an FSSO agent moves its port to 8001 and says so;
 * `load-balance-servers` takes 1-266. A refused `end` in an entry of a NESTED table (a DNS entry without a hostname) discards that
 * entry and returns to the parent object, which stays open with its other changes, where the simulator abandoned every level.
 * Hints are off, as in the differential harness.
 * Before the change 7 of 9 cases fell (git stash). The two witnesses pass either way: a refused `end` in a top-level table still
 * returns to the top, and an FSSO agent naming a declared LDAP server is accepted.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

beforeEach(() => { setHintsEnabled(false); });
afterEach(() => { setHintsEnabled(true); });

function shell(): FortiShell {
  return new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
}

function run(sh: FortiShell, lines: string[]): string[] {
  return lines.map(line => sh.execute(line));
}

describe('config user fsso', () => {
  const agent = ['config user fsso', 'edit "fs1"', 'set server 10.0.0.1', 'set port 8000'];

  it('ldap-server names a declared LDAP server', () => {
    const answers = run(shell(), [...agent, 'set ldap-server bogus']);
    expect(answers[4]).toBe("entry not found in datasource\n\nvalue parse error before 'bogus'\nCommand fail. Return code -3");
  });

  it('witness: an LDAP server that exists is accepted', () => {
    const answers = run(shell(), [
      'config user ldap', 'edit "l1"', 'set server "10.0.0.5"', 'set dn "dc=x,dc=y"', 'next', 'end', ...agent, 'set ldap-server "l1"',
    ]);
    expect(answers[10]).toBe('');
  });

  it('source-ip must be an address of the box', () => {
    const answers = run(shell(), [...agent, 'set source-ip 10.9.9.9']);
    expect(answers[4]).toBe('10.9.9.9 does not match any interface ip in vdom root.\nnode_check_object fail! for source-ip 10.9.9.9'
      + "\n\nvalue parse error before '10.9.9.9'\nCommand fail. Return code -8");
  });

  it('ssl moves the port to 8001 and says so', () => {
    const answers = run(shell(), [...agent, 'set ssl enable', 'get']);
    expect(answers[4]).toBe('port is set to default 8001.');
    expect(answers[5]).toMatch(/^port\s+: 8001$/m);
  });
});

describe('config user krb-keytab', () => {
  it('ldap-server names a declared LDAP server', () => {
    const answers = run(shell(), ['config user krb-keytab', 'edit "kt1"', 'set ldap-server bogus']);
    expect(answers[2]).toBe("entry not found in datasource\n\nvalue parse error before 'bogus'\nCommand fail. Return code -3");
  });
});

describe('config system dns-database', () => {
  it('source-ip must be an address of the box', () => {
    const answers = run(shell(), ['config system dns-database', 'edit "zone1"', 'set source-ip 10.0.0.1']);
    expect(answers[2]).toBe('10.0.0.1 does not match any interface ip in vdom root.\nnode_check_object fail! for source-ip 10.0.0.1'
      + "\n\nvalue parse error before '10.0.0.1'\nCommand fail. Return code -8");
  });

  it('a refused end in a DNS entry returns to the zone, which keeps its other changes', () => {
    const sh = shell();
    const answers = run(sh, [
      'config system dns-database', 'edit "zone1"', 'set domain "x.lab"', 'config dns-entry', 'edit 1', 'set hostname "www"',
      'set ip 10.0.0.9', 'next', 'edit 0', 'end',
    ]);
    expect(answers[9]).toBe("node_check_object fail! for hostname is empty.\nAttribute 'hostname' MUST be set.\nCommand fail. Return code -56");
    expect(sh.getPrompt()).toBe('FGT (zone1) # ');
    expect(sh.execute('next')).toBe('');
    const shown = sh.execute('show');
    expect(shown).toContain('set domain "x.lab"');
    expect(shown).toContain('set hostname "www"');
    expect(shown).not.toContain('edit 2');
  });

  it('witness: a refused end in a top-level table returns to the top', () => {
    const sh = shell();
    const answers = run(sh, ['config system snmp community', 'edit 0', 'end']);
    expect(answers[2]).toContain("Attribute 'name' MUST be set.");
    expect(sh.getPrompt()).toBe('FGT # ');
  });
});

describe('config system fortiguard', () => {
  it('load-balance-servers takes 1 to 266', () => {
    const answers = run(shell(), ['config system fortiguard', 'set load-balance-servers 99', 'set load-balance-servers 300']);
    expect(answers[1]).toBe('');
    expect(answers[2]).toBe(
      "The load-balance-servers value 300 must be in the range of 1-266.\n\nvalue parse error before '300'\nCommand fail. Return code -61");
  });
});
