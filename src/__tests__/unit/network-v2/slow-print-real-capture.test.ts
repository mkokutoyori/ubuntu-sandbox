/**
 * Slow Protocols (LACP, Marker, OAM) against the capture tests/LACP.pcap and tests/lacp-ev.out of the tcpdump 4.99.4 source
 * tree (two switches, an EtherChannel coming up: 20 LACPDUs, printed with -e -v). Those 20 PDUs and their text are the
 * authority; print-slow.c of the same tag is the authority for the Marker and OAM cases, for which the tree has no capture,
 * so their bytes are built by hand from the structures of the C file and say so in their names.
 *
 * Before the change the encoder (lacp/LacpWire.ts) and the printer (TcpdumpSlow.ts) did not exist: every case below falls
 * (the modules are absent). Witnesses that hold whatever the printer says: the first vector is 110 bytes (the length the
 * standard fixes for an LACPDU) and the encoder of the engine's own frame reproduces vector 1 byte for byte.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-slow-vectors-4.99.4.json';
import { lacpduBytes, markerPduBytes } from '@/network/lacp/LacpWire';
import { LACP_FLAG_ACTIVITY, type LacpFrame, type MarkerFrame } from '@/network/lacp/types';
import { slowText } from '@/network/devices/linux/network/tcpdump/TcpdumpSlow';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { hex: string; text: string; destination: string; source: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const name = (mac: string): string => mac;
const real = vectors as Vector[];

describe('slow protocols against a real capture', () => {
  it('witness: a real LACPDU is 110 bytes and the capture holds 20 of them', () => {
    expect(real).toHaveLength(20);
    expect(bytesOf(real[0].hex)).toHaveLength(110);
  });

  it('prints the 20 LACPDUs of the capture like tcpdump -e -v', () => {
    real.forEach((vector, index) => {
      const bytes = bytesOf(vector.hex);
      expect(slowText(bytes, bytes.length, 1, name), `frame ${index + 1}`).toBe(vector.text);
    });
  });

  it('reads the 20 frames of the capture back from their bytes and prints them with their link-level header', () => {
    const invocation = parseInvocation(['-n', '-e', '-v']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    real.forEach((vector, index) => {
      const frame = Uint8Array.from(bytesOf(`${vector.destination}${vector.source}8809${vector.hex}`));
      const captured = decodeCapturedBytes(frame, frame.length, 'eth0', 'in', new Date(0))!;
      const text = formatFrame(captured, invocation.options, new TcpdumpRenderState());
      expect(text.replace(/^\d\d:\d\d:\d\d\.\d+ /, '').replace(/^.*?length 124: /, ''), `frame ${index + 1}`).toBe(vector.text);
      expect(text).toContain('ethertype Slow Protocols (0x8809), length 124: LACPv1, length 110');
    });
  });

  it('prints the one line of tcpdump without -v', () => {
    const bytes = bytesOf(real[0].hex);
    expect(slowText(bytes, bytes.length, 0, name)).toBe('LACPv1, length 110');
  });

  it('writes frame 1 of the capture from the frame the engine builds, byte for byte', () => {
    const frame: LacpFrame = {
      type: 'lacp', subtype: 0x01, version: 0x01,
      actor: { systemPriority: 32768, systemId: '00:13:c4:12:0f:00', key: 13, portPriority: 32768, portNumber: 22, state: 0x85 },
      partner: { systemPriority: 32768, systemId: '00:0e:83:16:f5:00', key: 13, portPriority: 32768, portNumber: 25, state: 0x36 },
      collectorMaxDelay: 32768,
    };
    expect(lacpduBytes(frame)).toEqual(bytesOf(real[0].hex));
    expect(LACP_FLAG_ACTIVITY).toBe(0x01);
  });

  it('prints a Marker PDU from the structures of print-slow.c', () => {
    const frame: MarkerFrame = {
      type: 'lacp-marker', subtype: 0x02, version: 0x01, tlvType: 0x01, markerLength: 0x10,
      requesterPort: 7, requesterSystem: '00:11:22:33:44:55', requesterTransactionId: 0x1a2b3c4d,
    };
    const bytes = markerPduBytes(frame);
    expect(bytes).toHaveLength(110);
    expect(slowText(bytes, bytes.length, 1, name)).toBe(
      'MARKERv1, length 110\n\tMarker Information TLV (0x01), length 16\n\t  Request System 00:11:22:33:44:55, Request Port 7, Request Transaction ID 0x1a2b3c4d\n\tTerminator TLV (0x00), length 0',
    );
  });

  it('prints an unsupported LACP version, as print-slow.c does', () => {
    expect(slowText([1, 2], 2, 1, name)).toBe('LACP version 2 packet not supported');
  });

  it('prints an unknown subtype with its bytes, from print-slow.c', () => {
    expect(slowText([9, 1, 2, 3], 4, 0, name)).toBe('unknown (9), length 4\n\t0x0000:  0901 0203');
  });

  it('prints a short packet like print-slow.c', () => {
    expect(slowText([], 0, 0, name)).toBe(' (packet is too short)');
    expect(slowText([], 0, 1, name)).toBe('\n\t\t packet is too short');
  });

  it('marks a LACPDU cut inside a TLV', () => {
    const bytes = bytesOf(real[0].hex).slice(0, 30);
    expect(slowText(bytes, 110, 1, name)).toMatch(/\[\|slow\]$/);
  });

  it('prints an OAM information PDU from the structures of print-slow.c', () => {
    const info = [0x01, 16, 1, 0x00, 0x03, 0x00, 0x0b, 0x00, 0x80, 0x00, 0x00, 0x0c, 0x01, 0x02, 0x03, 0x04];
    const bytes = [3, 0x00, 0x50, 0x00, ...info, 0x00, 0x00];
    expect(slowText(bytes, bytes.length, 1, name)).toBe(
      'OAM, length 22\n\tCode Information OAM PDU, Flags [Local Stable, Remote Stable]\n'
      + '\t  Local Information Type (1), length 16\n\t    OAM-Version 1, Revision 3\n'
      + '\t    State-Parser-Action forwarding, State-MUX-Action forwarding\n'
      + '\t    OAM-Config Flags [Active, Unidirectional, Link-Events], OAM-PDU-Config max-PDU size 128\n'
      + '\t    OUI Cisco (0x00000c), Vendor-Private 0x01020304\n'
      + '\t  End of TLV marker Information Type (0), length 0',
    );
  });
});
