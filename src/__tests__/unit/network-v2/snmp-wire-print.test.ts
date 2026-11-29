/**
 * The SNMP BER encoder and printer.
 *
 * Authority for the printer: print-snmp.c of tcpdump 4.99.4 (the compiled-in MIB tree is generated from its mib.h by scripts/tcpdump/generate_snmp_mib.py)
 * and tests/snmp-heapoverflow-2.pcap, the one real SNMP datagram of the suite: a trap whose first bytes are 0x30, which must print the empty
 * header and the truncation marker `[|snmp]`. The encoder is checked against the BER of RFC 3416 / X.690 worked by hand: the SNMPv1 GetRequest for
 * sysDescr.0 that every SNMP tutorial prints is 30 26 02 01 00 04 06 'public' a0 19 02 01 01 02 01 00 02 01 00 30 0e 30 0c 06 08 2b 06 01 02 01 01 01 00 05 00.
 * The printed forms of requests, responses, traps, errors and exceptions are those the C source produces for those bytes (no real capture of them
 * was reachable): they follow print-snmp.c function by function, so a defect of the port shows as a difference with the source, not with a recording.
 *
 * Before the change neither the encoder nor the printer existed: every case falls (the modules are absent).
 */
import { describe, expect, it } from 'vitest';
import { IPAddress } from '@/network/core/types';
import { encodeSnmpMessage } from '@/network/snmp/SnmpWire';
import type { SnmpPacket, SnmpTrapV1Packet } from '@/network/snmp/types';
import { snmpText } from '@/network/devices/linux/network/tcpdump/TcpdumpSnmp';

function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function request(over: Partial<SnmpPacket>): SnmpPacket {
  return {
    type: 'snmp', version: 'v1', community: 'public', pduType: 'get-request', requestId: 1, errorStatus: 'no-error', errorIndex: 0,
    varBindings: [{ oid: '1.3.6.1.2.1.1.1.0', value: { type: 'null', value: null } }], ...over,
  };
}

function printed(message: SnmpPacket | SnmpTrapV1Packet, verbose = 0): string {
  const bytes = Array.from(encodeSnmpMessage(message));
  return snmpText(bytes, bytes.length, verbose, false);
}

describe('SNMP wire', () => {
  it('encodes the textbook SNMPv1 GetRequest for sysDescr.0 byte for byte', () => {
    expect(hexOf(encodeSnmpMessage(request({})))).toBe('302602010004067075626c6963a019020101020100020100300e300c06082b060102010101000500');
  });

  it('prints a GetRequest of the default community without the community, with the MIB names', () => {
    expect(printed(request({}))).toBe(' GetRequest(25)  system.sysDescr.0');
  });

  it('prints the community when it is not public, and the request id and the braces with -v', () => {
    expect(printed(request({ community: 'secret' }), 1)).toBe(' { SNMPv1 C="secret" { GetRequest(25) R=1  system.sysDescr.0 } } ');
  });

  it('prints a response with its values', () => {
    const response = request({
      pduType: 'get-response', version: 'v2c',
      varBindings: [
        { oid: '1.3.6.1.2.1.1.1.0', value: { type: 'octet-string', value: 'router' } },
        { oid: '1.3.6.1.2.1.1.3.0', value: { type: 'timeticks', value: 123456 } },
        { oid: '1.3.6.1.2.1.2.1.0', value: { type: 'integer', value: 4 } },
      ],
    });
    expect(printed(response)).toBe(' GetResponse(63)  system.sysDescr.0="router" system.sysUpTime.0=123456 interfaces.ifNumber.0=4');
  });

  it('prints an error status and its index', () => {
    expect(printed(request({ pduType: 'get-response', errorStatus: 'no-such-name', errorIndex: 1 }))).toBe(' GetResponse(25)  noSuchName@1 system.sysDescr.0=');
  });

  it('prints the exceptions of SNMPv2', () => {
    const response = request({
      pduType: 'get-response', version: 'v2c',
      varBindings: [{ oid: '1.3.6.1.2.1.1.1.0', value: { type: 'end-of-mib-view', value: null } }],
    });
    expect(printed(response)).toBe(' GetResponse(25)  system.sysDescr.0=[endOfMibView]');
  });

  it('prints an enterprise OID with its abbreviation and an SNMPv1 trap', () => {
    const trap: SnmpTrapV1Packet = {
      type: 'snmp', version: 'v1', community: 'public', pduType: 'trap-v1', enterprise: '1.3.6.1.4.1.9', agentAddress: new IPAddress('10.0.0.1'),
      genericTrap: 2, specificTrap: 0, timestamp: 500,
      varBindings: [{ oid: '1.3.6.1.2.1.2.2.1.1.1', value: { type: 'integer', value: 1 } }],
    };
    expect(printed(trap)).toBe(' Trap(43)  E:cisco 10.0.0.1 linkDown 500 interfaces.ifTable.ifEntry.ifIndex.1=1');
  });

  it('witness: the real heap-overflow datagram prints the empty header and the truncation marker', () => {
    const bytes = new Array<number>(10).fill(0x30);
    expect(snmpText(bytes, 262144, 0, false)).toBe('  [|snmp]');
  });
});
