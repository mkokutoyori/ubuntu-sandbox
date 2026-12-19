/**
 * `-m state --state` and `-m conntrack --ctstate` lists as iptables 1.8.7 parses and prints them, measured while writing chapter 16 of
 * the Linux security book (`--ctstate ESTABLISHED,RELATED` came back as typed in `-L` and `-S`).
 * AUTHORITY: iptables 1.8.7 extensions/libxt_conntrack.c: conntrack_ps_state / state_parse_state (each name matched with strncasecmp on
 * the length typed, so a case-insensitive prefix names the first state of the list INVALID, NEW, ESTABLISHED, RELATED, UNTRACKED, SNAT,
 * DNAT), conntrack_ps_states / state_parse_states (`Bad ctstate "%s"` and `Bad state "%s"` with the rest of the list from the bad name,
 * `"--state" requires a list of states with no spaces, e.g. ESTABLISHED,RELATED` for a trailing comma of `--state`), print_state /
 * state_print_state (always INVALID, NEW, RELATED, ESTABLISHED, UNTRACKED, SNAT, DNAT).
 * Discriminated with git stash on src/network: 4 of the 5 cases fall. Before: the list was kept and printed as typed, an abbreviation
 * never matched a packet (`e,r` was compared to ESTABLISHED), and no name was refused. Passes either way: the WITNESS, a reply gets back
 * through an ESTABLISHED,RELATED rule under a DROP policy, which proves the lab exercises the connection tracker.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

describe('state lists as libxt_conntrack.c reads and prints them', () => {
  it('WITNESS: a reply gets back through an ESTABLISHED,RELATED rule under a DROP policy', async () => {
    const { a } = linuxPair();
    await a.executeCommand('sudo iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT');
    await a.executeCommand('sudo iptables -P INPUT DROP');
    expect(await a.executeCommand('ping -c 1 10.0.0.2')).toMatch(/1 received/);
  });

  it('the list is printed in the fixed order, whatever the order typed', async () => {
    const { a } = linuxPair();
    await a.executeCommand('sudo iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED,NEW -j ACCEPT');
    await a.executeCommand('sudo iptables -A INPUT -m state --state ESTABLISHED,INVALID -j DROP');
    const rules = await a.executeCommand('sudo iptables -S INPUT');
    expect(rules).toContain('-A INPUT -m conntrack --ctstate NEW,RELATED,ESTABLISHED -j ACCEPT');
    expect(rules).toContain('-A INPUT -m state --state INVALID,ESTABLISHED -j DROP');
    expect(await a.executeCommand('sudo iptables -L INPUT -n')).toMatch(/ctstate NEW,RELATED,ESTABLISHED$/m);
  });

  it('a case-insensitive prefix names a state, and the packet is matched on it', async () => {
    const { a } = linuxPair();
    await a.executeCommand('sudo iptables -A INPUT -m conntrack --ctstate e,rel -j ACCEPT');
    await a.executeCommand('sudo iptables -P INPUT DROP');
    expect(await a.executeCommand('sudo iptables -S INPUT')).toContain('-A INPUT -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT');
    expect(await a.executeCommand('ping -c 1 10.0.0.2')).toMatch(/1 received/);
  });

  it('a name that is not a state is refused with the rest of the list', async () => {
    const { a } = linuxPair();
    expect(await a.executeCommand('sudo iptables -A INPUT -m conntrack --ctstate NEW,OPEN,ESTABLISHED -j ACCEPT; echo $?')).toBe([
      'iptables v1.8.7 (nf_tables): Bad ctstate "OPEN,ESTABLISHED"',
      "Try `iptables -h' or 'iptables --help' for more information.",
      '2',
    ].join('\n'));
    expect(await a.executeCommand('sudo iptables -A INPUT -m state --state SNAT -j ACCEPT')).toMatch(/^iptables v1\.8\.7 \(nf_tables\): Bad state "SNAT"$/m);
  });

  it('a trailing comma is refused, each module with its own words', async () => {
    const { a } = linuxPair();
    expect(await a.executeCommand('sudo iptables -A INPUT -m state --state NEW, -j ACCEPT')).toMatch(/^iptables v1\.8\.7 \(nf_tables\): "--state" requires a list of states with no spaces, e\.g\. ESTABLISHED,RELATED$/m);
    expect(await a.executeCommand('sudo iptables -A INPUT -m conntrack --ctstate NEW, -j ACCEPT')).toMatch(/^iptables v1\.8\.7 \(nf_tables\): Bad ctstate ""$/m);
  });
});
