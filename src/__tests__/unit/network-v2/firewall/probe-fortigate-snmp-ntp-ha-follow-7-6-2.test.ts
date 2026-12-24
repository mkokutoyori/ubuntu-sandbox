/*
 * Probe: `config system ntp`, `snmp sysinfo`, `snmp community` and `ha` answer as a real FortiOS 7.6.2 build3462 does (sysglobal
 * capture, entries 70, 71, 94, 113, 114, 117, 120, 121, 188, 193, 194 and 197).
 * An attribute name may be abbreviated, and a bad value is then refused at the value, as for the full name; sysinfo lists its
 * attributes in the box's order; a community host takes an
 * address alone (the mask becomes 255.255.255.255) and refuses a bad one with "Invalid ip address" (-8); its interface, hidden
 * until interface-select-method is specify, is refused at the value with the quotes removed; `config hosts` is rendered before the
 * events; a community without a name is not committed; `hbdev` names interfaces of the box ("'nope' is not a valid interface",
 * -651); `show` of `system ha` omits what equals its default and always prints override, before priority.
 * Hints are off, as in the differential harness.
 * Before the change 9 of 11 cases fell (git stash). The two witnesses pass either way: an abbreviation with a good value is
 * applied, and an hbdev naming real ports is accepted and shown.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

beforeEach(() => { setHintsEnabled(false); });
afterEach(() => { setHintsEnabled(true); });

function run(lines: string[]): string[] {
  const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
  return lines.map(line => sh.execute(line));
}

describe('config system ntp', () => {
  it('an abbreviated attribute refuses a bad value at the value', () => {
    const answers = run(['config system ntp', 'set server "999.1.1.1"', 'set server "pool.ntp.org"']);
    expect(answers[1]).toBe("command parse error before '999.1.1.1'\nCommand fail. Return code -61");
    expect(answers[2]).toBe("command parse error before 'pool.ntp.org'\nCommand fail. Return code -61");
  });

  it('witness: an abbreviated attribute with a good value is applied', () => {
    const answers = run(['config system ntp', 'set server-mode disable', 'set serv enable', 'get']);
    expect(answers[2]).toBe('');
    expect(answers[3]).toMatch(/^server-mode\s+: enable$/m);
  });

});

describe('config system snmp sysinfo', () => {
  it('lists its attributes in the order of the box', () => {
    const answers = run([
      'config system snmp sysinfo', 'set description "d"', 'set contact-info "c"', 'set location "l"', 'set engine-id "e"', 'show', 'end',
      'get system snmp sysinfo',
    ]);
    expect(answers[5]).toBe(
      'config system snmp sysinfo\n    set engine-id "e"\n    set description "d"\n    set contact-info "c"\n    set location "l"\nend');
    expect(answers[7].split('\n').map(line => line.split(':')[0].trim())).toEqual([
      'status', 'engine-id-type', 'engine-id', 'description', 'contact-info', 'location', 'trap-high-cpu-threshold',
      'trap-low-memory-threshold', 'trap-log-full-threshold', 'trap-free-memory-threshold', 'trap-freeable-memory-threshold',
      'append-index', 'non-mgmt-vdom-query',
    ]);
  });
});

describe('config system snmp community', () => {
  const hosts = ['config system snmp community', 'edit 0', 'config hosts', 'edit 1'];

  it('a host refuses an address that is not one', () => {
    const answers = run([...hosts, 'set ip 999.1.1.1']);
    expect(answers[4]).toBe(
      "Invalid ip address\nnode_check_object fail! for ip 999.1.1.1\n\nvalue parse error before '999.1.1.1'\nCommand fail. Return code -8");
  });

  it('a host takes an address alone, as a /32', () => {
    const answers = run([...hosts, 'set ip 10.0.0.1', 'next', 'end', 'show']);
    expect(answers[4]).toBe('');
    expect(answers[7]).toContain('set ip 10.0.0.1 255.255.255.255');
  });

  it('the hidden interface of a host is refused at its value, unquoted', () => {
    const answers = run([...hosts, 'set interface "nope"']);
    expect(answers[4]).toBe("command parse error before 'nope'\nCommand fail. Return code -61");
  });

  it('renders config hosts before the events', () => {
    const answers = run([...hosts, 'set ip 10.0.0.1', 'next', 'end', 'set events cpu-high', 'show']);
    expect(answers[8]).toBe([
      'config system snmp community', '    edit 1', '        config hosts', '            edit 1',
      '                set ip 10.0.0.1 255.255.255.255', '            next', '        end', '        set events cpu-high',
      '    next', 'end',
    ].join('\n'));
  });

  it('does not commit a community without a name', () => {
    const answers = run(['config system snmp community', 'edit 0', 'set events cpu-high', 'next', 'show']);
    expect(answers[3]).toBe(
      "community name can not be empty\nnode_check_object fail! for name is empty.\nAttribute 'name' MUST be set.\nCommand fail. Return code 1");
    expect(answers[4]).toBe('config system snmp community\nend');
  });
});

describe('config system ha', () => {
  it('hbdev names interfaces of the box', () => {
    const answers = run(['config system ha', 'set hbdev "nope"', 'end']);
    expect(answers[1]).toBe(
      "'nope' is not a valid interface\nnode_check_object fail! for hbdev nope\n\nvalue parse error before 'nope'\nCommand fail. Return code -651");
    expect(answers[2]).toBe('');
  });

  it('witness: an hbdev naming real ports is accepted', () => {
    const answers = run(['config system ha', 'set hbdev port1 50 port2 50', 'show']);
    expect(answers[1]).toBe('');
    expect(answers[2]).toContain('set hbdev "port1" 50 "port2" 50');
  });

  it('show omits the defaults and always prints override, before priority', () => {
    const answers = run([
      'config system ha', 'set group-id 0', 'set group-id 1000', 'set group-name ""', 'set priority 0', 'show',
    ]);
    expect(answers[5]).toBe('config system ha\n    set group-id 1000\n    set override disable\n    set priority 0\nend');
  });
});
