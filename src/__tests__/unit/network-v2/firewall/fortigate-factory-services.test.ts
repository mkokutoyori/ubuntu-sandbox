/**
 * Probe: the factory services of FortiOS that share no port with another one exist, and a service entry decides on everything it stores (source ports,
 * SCTP, ICMP code, ICMPv6).
 *
 * References (rule 8): `show full-configuration` of a FortiGate (FortiOS 5.04) published in Azure/Azure-vpn-config-samples, table `config firewall
 * service custom`; FortiOS 7.6.7 CLI Reference, `config firewall service custom` (protocol ICMP6, `tcp-portrange` dst[-dst]:src[-src]).
 *
 * Measured before the change: 39 services, none of KERBEROS, SAMBA, IMAPS, BGP or OSPF; NTP, SNMP and L2TP had no TCP half; ALL_ICMP6 and PING6 showed no
 * setting at all and `set protocol ICMP6` was refused; `514:512-1023` accepted any source port, and an ICMP code or an SCTP range was stored and ignored.
 *
 * Discrimination: 13 of 15 cases fall. Pass either way: the witness (HTTPS) and the non-regression case (ports shared by services left out keep their
 * name).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import type { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { serviceObjectMatches, type ServiceProbe } from '@/network/devices/firewall/model/ServiceObject';
import { serviceLabel } from '@/network/devices/firewall/vendors/fortios/log/trafficLog';

const TCP = 6;
const UDP = 17;

function machine() {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const shell = fw.getShell() as FortiShell;
  const type = (...lines: string[]) => lines.map((line) => shell.execute(line)).join('\n');
  const matches = (name: string, probe: ServiceProbe) => serviceObjectMatches(fw.getObjectStore().getService(name)!, probe);
  const custom = (name: string, ...settings: string[]) =>
    type('config firewall service custom', `edit "${name}"`, ...settings, 'next', 'end');
  return { type, matches, custom };
}

describe('factory services', () => {
  it('witness: HTTPS is TCP 443', () => {
    const { type, matches } = machine();
    expect(type('show firewall service custom HTTPS')).toContain('set tcp-portrange 443');
    expect(matches('HTTPS', { protocol: TCP, destPort: 443 })).toBe(true);
    expect(matches('HTTPS', { protocol: TCP, destPort: 80 })).toBe(false);
  });

  it.each([
    ['KERBEROS', 'set tcp-portrange 88\n        set udp-portrange 88'],
    ['SAMBA', 'set tcp-portrange 139'],
    ['IMAPS', 'set tcp-portrange 993'],
    ['OSPF', 'set protocol IP\n        set protocol-number 89'],
    ['MS-SQL', 'set tcp-portrange 1433 1434'],
    ['RTSP', 'set tcp-portrange 554 7070 8554\n        set udp-portrange 554'],
    ['RSH', 'set tcp-portrange 514:512-1023'],
    ['NTP', 'set tcp-portrange 123\n        set udp-portrange 123'],
    ['PING6', 'set protocol ICMP6\n        set icmptype 128'],
  ])('%s is shown with its factory settings', (name, settings) => {
    expect(machine().type(`show firewall service custom ${name}`)).toContain(settings);
  });

  it('a policy accepts them and the traffic log names their ports', () => {
    const { type } = machine();
    expect(type('config firewall policy', 'edit 1', 'set service "KERBEROS" "SAMBA" "DCE-RPC" "SMB"', 'show', 'end')).toContain('set service "KERBEROS" "SAMBA" "DCE-RPC" "SMB"');
    expect([[TCP, 88], [UDP, 88], [TCP, 139], [TCP, 993], [TCP, 1433]].map(([protocol, port]) => serviceLabel(protocol, port)))
      .toEqual(['KERBEROS', 'KERBEROS', 'SAMBA', 'IMAPS', 'MS-SQL']);
  });

  it('a port that several factory services share keeps the name it had', () => {
    expect([[TCP, 21], [TCP, 389], [TCP, 80]].map(([protocol, port]) => serviceLabel(protocol, port))).toEqual(['FTP', 'LDAP', 'HTTP']);
  });
});

describe('a service entry decides on what it stores', () => {
  it('a source range is part of the match', () => {
    const { custom, matches } = machine();
    custom('FROM-LOW', 'set tcp-portrange 514:512-1023 8080');
    expect(matches('FROM-LOW', { protocol: TCP, sourcePort: 700, destPort: 514 })).toBe(true);
    expect(matches('FROM-LOW', { protocol: TCP, sourcePort: 40000, destPort: 514 })).toBe(false);
    expect(matches('FROM-LOW', { protocol: TCP, sourcePort: 40000, destPort: 8080 })).toBe(true);
  });

  it('an SCTP range is part of the match', () => {
    const { custom, matches } = machine();
    custom('SIGNALLING', 'set tcp-portrange 2905', 'set sctp-portrange 2906');
    expect(matches('SIGNALLING', { protocol: 132, sourcePort: 1, destPort: 2906 })).toBe(true);
    expect(matches('SIGNALLING', { protocol: 132, sourcePort: 1, destPort: 2905 })).toBe(false);
  });

  it('an ICMP code is part of the match, and ICMP6 is a protocol', () => {
    const { custom, matches } = machine();
    custom('ADMIN-PROHIBITED', 'set protocol ICMP', 'set icmptype 3', 'set icmpcode 13');
    expect(matches('ADMIN-PROHIBITED', { protocol: 1, icmpType: 3, icmpCode: 13 })).toBe(true);
    expect(matches('ADMIN-PROHIBITED', { protocol: 1, icmpType: 3, icmpCode: 1 })).toBe(false);
    custom('ECHO6', 'set protocol ICMP6', 'set icmptype 128');
    expect(matches('ECHO6', { protocol: 58, icmpType: 128 })).toBe(true);
    expect(matches('ECHO6', { protocol: 58, icmpType: 129 })).toBe(false);
  });
});
