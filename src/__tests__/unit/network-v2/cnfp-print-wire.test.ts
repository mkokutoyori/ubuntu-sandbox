/**
 * NetFlow (print-cnfp.c, tcpdump 4.99.4) and the wire of the simulator's exporter. The tree of tcpdump 4.99.4 has no NetFlow capture, so the printer is checked
 * against the structures and the format strings of print-cnfp.c itself (the case names say so), including its reading of the record count: the C reads 32 bits at the
 * 16-bit count field (`GET_BE_U_4(nh->count)`), so the count is the 16-bit field shifted left by 16 plus the high half of the uptime; a count of 0 with an uptime of
 * 65536 ms reads as one record, which these cases use. That reading is taken from the source, not confirmed against a binary (TODO.md). The encoder is checked for the layout of
 * Cisco's v5 format (24-byte header, 48-byte records) and for the NetFlow v9 header, template flow set and data flow set padded to four bytes.
 *
 * Before the change the printer and the encoder did not exist: every case falls (the modules are absent). The `-T` option cases fall too (`-T cnfp` was refused);
 * the one that passes either way is the unknown-type refusal, which is the witness that the option parser is intact.
 */
import { describe, expect, it } from 'vitest';
import { netflowV5Bytes, netflowV9Bytes } from '@/network/netflow/NetFlowWire';
import type { NetFlowV5Packet, NetFlowV5Record, NetFlowV9Packet } from '@/network/netflow/types';
import { cnfpText } from '@/network/devices/linux/network/tcpdump/TcpdumpCnfp';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

const record: NetFlowV5Record = {
  sourceIp: '10.0.0.10', destinationIp: '10.0.1.10', nextHopIp: '10.0.1.10', inputIfIndex: 1, outputIfIndex: 2, packets: 5, octets: 420,
  firstSwitchedMs: 1500, lastSwitchedMs: 2750, sourcePort: 1234, destinationPort: 80, tcpFlags: 0x12, protocol: 6, tos: 0, sourceAs: 65001, destinationAs: 65002,
  sourceMask: 24, destinationMask: 24,
};

function v5(records: NetFlowV5Record[], uptime: number): NetFlowV5Packet {
  return {
    type: 'netflow-v5',
    header: { version: 5, count: records.length, sysUptimeMs: uptime, unixSecs: 1_700_000_000, unixNsecs: 5_000_000, flowSequence: 7, engineType: 1, engineId: 0, samplingInterval: 0 },
    records,
  };
}

const protocols = (protocol: number): string | null => ({ 1: 'icmp', 6: 'tcp', 17: 'udp' } as Record<number, string>)[protocol] ?? null;

describe('NetFlow exporter wire', () => {
  it('writes the v5 header and 48-byte records', () => {
    const bytes = netflowV5Bytes(v5([record, record], 65536));
    expect(bytes).toHaveLength(24 + 2 * 48);
    expect(bytes.slice(0, 4)).toEqual([0, 5, 0, 2]);
    expect(bytes.slice(4, 8)).toEqual([0, 1, 0, 0]);
    expect(bytes.slice(24, 28)).toEqual([10, 0, 0, 10]);
    expect(bytes.slice(24 + 36, 24 + 40)).toEqual([0, 0x12, 6, 0]);
  });

  it('writes a v9 packet whose data flow set is padded to four bytes', () => {
    const packet: NetFlowV9Packet = {
      type: 'netflow-v9',
      header: { version: 9, count: 2, sysUptimeMs: 100, unixSecs: 1, packetSequence: 0, sourceId: 0 },
      flowSets: [
        { flowSetId: 0, templates: [{ templateId: 256, fields: [{ type: 8, length: 4 }, { type: 4, length: 1 }] }] },
        { flowSetId: 256, records: [record] },
      ],
    };
    const bytes = netflowV9Bytes(packet);
    expect(bytes.slice(0, 4)).toEqual([0, 9, 0, 2]);
    expect(bytes.slice(20, 24)).toEqual([0, 0, 0, 16]);
    const dataAt = 20 + 16;
    expect([bytes[dataAt], bytes[dataAt + 1]]).toEqual([1, 0]);
    expect((bytes[dataAt + 2] << 8) | bytes[dataAt + 3]).toBe((bytes.length - dataAt));
    expect((bytes.length - dataAt) % 4).toBe(0);
  });
});

describe('print-cnfp.c', () => {
  it('prints a v5 packet from the structures of print-cnfp.c', () => {
    const text = cnfpText(netflowV5Bytes(v5([record], 65536)).map((byte, index) => (index === 2 || index === 3 ? 0 : byte)), protocols);
    expect(text).toBe(
      'NetFlow v5, 65.536 uptime, 1700000000.005000000, #7,  1 recs\n  started 1.500, last 2.750\n    10.0.0.10/24:65001:1234 > 10.0.1.10/24:65002:80 >> 10.0.1.10\n    tcp SA tos 0, 5 (420 octets) ',
    );
  });

  it('prints the protocol number with -n and reads the record count as the C reads it', () => {
    const text = cnfpText(netflowV5Bytes(v5([record], 100)), () => null);
    expect(text).toContain('#7, 65536 recs');
    expect(text).toContain('\n    6 SA tos 0, 5 (420 octets) ');
    expect(text.endsWith(' [|cnfp]')).toBe(true);
  });

  it('prints only the version of a v9 packet and of an unknown version, like print-cnfp.c', () => {
    expect(cnfpText([0, 9, 0, 1, 0, 0], protocols)).toBe('NetFlow v9');
    expect(cnfpText([0, 7, 0, 1, 0, 0], protocols)).toBe('NetFlow v7');
  });

  it('marks a header cut short', () => {
    expect(cnfpText([0, 5, 0, 0, 0, 1], protocols)).toBe(' [|cnfp]');
  });

  it('prints a v6 record with its encapsulation pair, from the structures of print-cnfp.c', () => {
    const bytes = [0, 6, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, ...new Array<number>(52).fill(0)];
    bytes[24 + 46] = 2;
    bytes[24 + 47] = 3;
    expect(cnfpText(bytes, protocols)).toContain('(2<>3 encaps)');
  });
});

describe('tcpdump -T', () => {
  it('accepts the types the simulator has a printer for', () => {
    for (const type of ['cnfp', 'vxlan', 'snmp', 'tftp', 'radius', 'domain']) expect(parseInvocation(['-T', type]).kind, type).toBe('capture');
  });

  it('accepts every type the C knows and still refuses an unknown one', () => {
    expect(parseInvocation(['-T', 'vat']).kind).not.toBe('error');
    expect(parseInvocation(['-T', 'zorglub']).kind).toBe('error');
  });
});
