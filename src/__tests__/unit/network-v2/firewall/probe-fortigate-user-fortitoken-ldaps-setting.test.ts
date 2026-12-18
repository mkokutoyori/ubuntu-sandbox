/*
 * Probe: three `config user` answers measured on a real FortiOS 7.6.2 build3462 (users capture, entries 15, 29, 35, 84 and 194).
 * `set fortitoken` names an entry of `user fortitoken` and refuses any other serial with "FortiToken <serial> is invalid." (-651);
 * a user whose two-factor is fortitoken cannot be committed without a token ("Invalid fortitoken id." then "object set operator
 * error, -7522 discard the setting"), and the entry is discarded, so a later `delete` answers ret=-3; `set secure ldaps` moves the
 * port to 636 and says so; `show` of `user setting` lists only what differs from the defaults, plus `auth-cert`, which the box
 * always prints.
 * Hints are off, as in the differential harness: the NOTE lines are the simulator's own teaching layer.
 * Before the change 5 of 7 cases fell (git stash). The two witnesses pass either way: a two-factor email user commits, and
 * `set secure starttls` leaves the port at 389 without a word.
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

describe('config user local: the FortiToken of a two-factor user', () => {
  it('refuses a serial that is not a FortiToken of the box', () => {
    const sh = shell();
    const answers = run(sh, ['config user local', 'edit "zzu1"', 'set two-factor fortitoken', 'set fortitoken "nope"']);
    expect(answers[3]).toBe(
      "FortiToken nope is invalid.\nnode_check_object fail! for fortitoken nope\n\nvalue parse error before 'nope'\nCommand fail. Return code -651");
  });

  it('refuses to commit a fortitoken user without a token, and discards the entry', () => {
    const sh = shell();
    const answers = run(sh, [
      'config user local', 'edit "zzu1"', 'set passwd "longenoughpass1"', 'set two-factor fortitoken', 'next', 'delete "zzu1"',
    ]);
    expect(answers[4]).toBe('Invalid fortitoken id.\nobject set operator error, -7522 discard the setting\nCommand fail. Return code 1');
    expect(answers[5]).toBe('delete table entry zzu1 unset oper error ret=-3\nCommand fail. Return code -3');
  });

  it('witness: a two-factor email user commits', () => {
    const sh = shell();
    const answers = run(sh, [
      'config user local', 'edit "zzu2"', 'set passwd "longenoughpass1"', 'set two-factor email', 'set email-to "a@b.co"', 'next', 'show',
    ]);
    expect(answers[5]).toBe('');
    expect(answers[6]).toContain('edit "zzu2"');
  });
});

describe('config user ldap: secure ldaps moves the port', () => {
  it('announces the default LDAPS port and applies it', () => {
    const sh = shell();
    const answers = run(sh, ['config user ldap', 'edit "zzl1"', 'set secure ldaps', 'get']);
    expect(answers[2]).toBe('port is set to default 636.');
    expect(answers[3]).toMatch(/^port\s+: 636$/m);
  });

  it('shows the port it set', () => {
    const sh = shell();
    const answers = run(sh, ['config user ldap', 'edit "zzl1"', 'set server "10.0.0.5"', 'set secure ldaps', 'show']);
    expect(answers[4]).toContain('set secure ldaps');
    expect(answers[4]).toContain('set port 636');
  });

  it('witness: starttls keeps port 389 and says nothing', () => {
    const sh = shell();
    const answers = run(sh, ['config user ldap', 'edit "zzl2"', 'set secure starttls', 'get']);
    expect(answers[2]).toBe('');
    expect(answers[3]).toMatch(/^port\s+: 389$/m);
  });
});

describe('config user setting: show', () => {
  it('lists auth-cert and nothing left at its default', () => {
    const sh = shell();
    const answers = run(sh, ['config user setting', 'show']);
    expect(answers[1]).toBe('config user setting\n    set auth-cert "Fortinet_Factory"\nend');
  });
});
