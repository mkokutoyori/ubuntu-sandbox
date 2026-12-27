/*
 * FortiGate VPN event log. Measured before the fix: a tunnel that came up, fell, or was refused left nothing in
 * `execute log display`, category event, subtype vpn; and `config log eventfilter / set vpn disable` was accepted without any effect.
 *
 * Authority: FortiOS 7.6.4 Log Message Reference (docs.fortinet.com), messages 37124, 37125, 37127, 37129, 37133 to 37136, 37138, 37139 for
 * the identifiers, the severities, the descriptions and the field names; the sample of 37127 in the 7.6.4 Administration Guide for the order
 * of the fields. The two `reason` texts and the `action` words of 37138 and 37139 come from published logs, not from that reference.
 *
 * Discriminated on the previous commit: 6 of 6 cases fall (each log case first requires a record the previous
 * commit never wrote; the last one counted every selector as up as soon as the tunnel was, and printed a DH group with PFS disabled).
 * The case about the dial-up tunnel was measured later: a peer declared by `remote-gw` had its refused phase 2 accepted by the dial-up one.
 *
 * "a phase 2 refused for its PFS group or its selectors" (2 cases) falls on the commit before it was added: the
 * simulator printed its own words, `reason="PFS mismatch"` and `reason="TS_UNACCEPTABLE"`. Authority: Fortinet Community, "Technical
 * Tip: IPsec Not Match Local Policy": one text covers proposals, PFS group and phase 2 selectors.
 *
 * "an SPI made of digits only" falls on the same commit: in_spi and out_spi are strings in the message reference, and one SPI in
 * forty or so lost its quotes, which made the first case fail at random.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { formatLogRecord } from '@/network/devices/firewall/vendors/fortios/log/fortiLogFormat';
import type { FirewallLogRecord } from '@/network/devices/firewall/logging/FirewallLogStore';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

interface Gateway { readonly fw: FortiGate; readonly type: (...lines: string[]) => string }

function gateway(name: string, wan: string, peer: string, lan: string, remoteLan: string, options: { key?: string; proposal?: string } = {}): Gateway {
  const fw = new FortiGate('firewall-fortinet', name, 0, 0);
  const shell = new FortiShell(fw);
  const type = (...lines: string[]): string => lines.map((line) => shell.execute(line)).join('\n');
  type('config system interface',
    'edit "port1"', 'set mode static', `set ip ${lan}.1 255.255.255.0`, 'next',
    'edit "port2"', 'set mode static', `set ip ${wan} 255.255.255.0`, 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN"', 'set interface "port2"', 'set ike-version 2', `set remote-gw ${peer}`,
    `set psksecret "${options.key ?? 'Meule-Bise'}"`, `set proposal ${options.proposal ?? 'aes256-sha256'}`, 'set dhgrp 14', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-P2"', 'set phase1name "VPN"', 'set proposal aes256-sha256',
    `set src-subnet ${lan}.0 255.255.255.0`, `set dst-subnet ${remoteLan}.0 255.255.255.0`, 'next', 'end');
  return { fw, type };
}

function pair(options: { key?: string; proposal?: string } = {}): Gateway {
  const west = gateway('OUEST', '203.0.113.1', '203.0.113.2', '10.1.0', '10.2.0');
  const east = gateway('EST', '203.0.113.2', '203.0.113.1', '10.2.0', '10.1.0', options);
  new Cable('wan').connect(west.fw.getPort('port2')!, east.fw.getPort('port2')!);
  return west;
}

const vpnLog = (gate: Gateway): string => gate.type('execute log filter reset', 'execute log filter category event',
  'execute log filter field subtype vpn', 'execute log filter view-lines 100', 'execute log display');

describe('FortiGate VPN event log', () => {
  it('a tunnel that comes up writes its phase 1, its phase 2, the keys and the connection', () => {
    const west = pair();
    west.type('diagnose vpn tunnel up VPN');
    const log = vpnLog(west);
    expect(log).toMatch(/logid="0101037127" type="event" subtype="vpn" level="notice" vd="root".* logdesc="Progress IPsec phase 1" msg="progress IPsec phase 1" action="negotiate" remip=203\.0\.113\.2 locip=203\.0\.113\.1 remport=500 locport=500 outintf="port2" cookies="[0-9a-f]{16}\/[0-9a-f]{16}" .*vpntunnel="VPN" status="success" init="local"/);
    expect(log).toMatch(/logid="0101037133".* role="initiator" in_spi="[0-9a-f]{8}" out_spi="[0-9a-f]{8}"/);
    expect(log).toMatch(/logid="0101037138".* action="tunnel-up" /);
  });

  it('a tunnel brought down says how long it lived', () => {
    const west = pair();
    west.type('diagnose vpn tunnel up VPN', 'diagnose vpn ike gateway clear name VPN');
    const log = vpnLog(west);
    expect(log).toMatch(/logid="0101037138".* action="tunnel-down" .*duration=0 sentbyte=\d+ rcvdbyte=\d+/);
    expect(log).toMatch(/logid="0101037134"/);
  });

  it('a wrong key and a refused proposal are two different errors', () => {
    const wrongKey = pair({ key: 'Autre-Cle' });
    wrongKey.type('diagnose vpn tunnel up VPN');
    expect(vpnLog(wrongKey)).toMatch(/logid="0101037124" .*level="error".* status="negotiate_error" reason="probable preshared key mismatch"/);
    const refused = pair({ proposal: 'aes128-sha1' });
    refused.type('diagnose vpn tunnel up VPN');
    expect(vpnLog(refused)).toMatch(/logid="0101037124" .* reason="peer SA proposal not match local policy"/);
  });

  it('the records are ordinary events: category event, without a filter on the subtype', () => {
    const west = pair();
    west.type('diagnose vpn tunnel up VPN');
    expect(west.type('execute log filter reset', 'execute log filter category event', 'execute log display')).toContain('subtype="vpn"');
  });

  it('config log eventfilter / set vpn disable silences them, and only them', () => {
    const west = pair();
    west.type('diagnose vpn tunnel up VPN');
    const before = vpnLog(west).match(/subtype="vpn"/g)!.length;
    expect(before).toBeGreaterThan(0);
    west.type('config log eventfilter', 'set vpn disable', 'end', 'diagnose vpn ike gateway clear name VPN');
    expect(vpnLog(west).match(/subtype="vpn"/g)).toHaveLength(before);
    west.type('config log eventfilter', 'set vpn enable', 'end', 'diagnose vpn ike gateway clear name VPN');
    expect(vpnLog(west).match(/subtype="vpn"/g)!.length).toBeGreaterThan(before);
  });
});

it('an SPI made of digits only keeps its quotes', () => {
  const line = formatLogRecord({
    id: '0101037133', at: 0, type: 'event', subtype: 'vpn', level: 'notice', vdom: 'root',
    fields: [['in_spi', '73254523'], ['out_spi', '0016c557'], ['remport', '500']],
  } as unknown as FirewallLogRecord, 'default', { hostname: 'OUEST', serial: 'FGVM', version: '7.6.4', facility: 23 });
  expect(line).toContain('in_spi="73254523" out_spi="0016c557" remport=500');
});

describe('a phase 2 refused for its PFS group or its selectors', () => {
  it.each([
    ['PFS group', 'set dhgrp 5'],
    ['selectors', 'set src-subnet 10.8.0.0 255.255.255.0'],
  ])('%s: the log blames the local policy, in one and the same sentence', (_what, change) => {
    const west = gateway('OUEST', '203.0.113.1', '203.0.113.2', '10.1.0', '10.2.0');
    const east = gateway('EST', '203.0.113.2', '203.0.113.1', '10.2.0', '10.1.0');
    new Cable('wan').connect(west.fw.getPort('port2')!, east.fw.getPort('port2')!);
    for (const gate of [west, east]) gate.type('config vpn ipsec phase1-interface', 'edit "VPN"', 'set ike-version 1', 'next', 'end');
    west.type('config vpn ipsec phase2-interface', 'edit "VPN-P2"', 'set dhgrp 14', 'next', 'end');
    east.type('config vpn ipsec phase2-interface', 'edit "VPN-P2"', 'set dhgrp 14', change, 'next', 'end');
    west.type('diagnose vpn tunnel up VPN');
    expect(vpnLog(east)).toMatch(/logid="0101037125" .* status="negotiate_error" reason="peer SA proposal not match local policy"/);
  });
});

describe('FortiGate selectors are counted one by one', () => {
  it('a phase 2 the peer refuses is not up because its neighbour is', () => {
    const west = pair();
    west.type('config vpn ipsec phase2-interface', 'edit "VPN-SILO"', 'set phase1name "VPN"', 'set proposal aes256-sha256', 'set pfs disable',
      'set src-subnet 10.1.0.0 255.255.255.0', 'set dst-subnet 10.9.0.0 255.255.255.0', 'next', 'end', 'diagnose vpn tunnel up VPN');
    expect(west.type('get vpn ipsec tunnel summary')).toContain('selectors(total,up): 2/1');
    const list = west.type('diagnose vpn tunnel list');
    expect(list).toMatch(/proxyid=VPN-P2 proto=0 sa=1/);
    expect(list).toMatch(/proxyid=VPN-SILO proto=0 sa=0/);
    expect(list).toMatch(/pfs=disabled dh=0 /);
  });
});

describe('a declared peer is not served by the dial-up tunnel', () => {
  it('its refused selectors stay refused when a dial-up phase 2 would take any of them', () => {
    const west = gateway('OUEST', '203.0.113.1', '203.0.113.2', '10.1.0', '10.2.0');
    const east = gateway('EST', '203.0.113.2', '203.0.113.1', '10.2.0', '10.9.0');
    new Cable('wan').connect(west.fw.getPort('port2')!, east.fw.getPort('port2')!);
    east.type('config vpn ipsec phase1-interface', 'edit "NOMADES"', 'set type dynamic', 'set interface "port2"', 'set ike-version 2',
      'set peertype any', 'set psksecret "Biscotte-Molle"', 'set proposal aes256-sha256', 'set dhgrp 14', 'next', 'end',
      'config vpn ipsec phase2-interface', 'edit "NOMADES-P2"', 'set phase1name "NOMADES"', 'set proposal aes256-sha256', 'next', 'end');
    expect(west.type('diagnose vpn tunnel up VPN')).toContain('no matching selector');
    expect(west.type('get vpn ipsec tunnel summary')).toContain('selectors(total,up): 1/0');
  });
});
