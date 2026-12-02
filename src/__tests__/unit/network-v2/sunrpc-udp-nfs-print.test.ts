/**
 * print-sunrpc.c and the UDP branch of print-udp.c at tcpdump 4.99.4. The one real capture in the tests tree is nfs-cannot-pad-32-bit.pcap, an NFS request over UDP to port 2049; it
 * is the witness that the UDP path reaches the NFS printer (before the change the datagram printed "UDP, length 80"). sunrpc_print itself is only reachable through `-T rpc`
 * (the call to it under `#ifdef notdef` in print-udp.c is dead), and no capture of the tests tree uses that option, so those cases are built from print-sunrpc.c, rpc_msg.h and
 * print-nfs.c and say so in their names. Measured with git stash on the four wiring files: the capture case and every "-T rpc" case fall.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-sunrpc-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { sunrpcCallText } from '@/network/devices/linux/network/tcpdump/TcpdumpSunrpc';

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function udpFrame(sourcePort: number, destinationPort: number, payload: number[]): number[] {
  const total = 28 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const udp = [sourcePort >> 8, sourcePort & 255, destinationPort >> 8, destinationPort & 255, (8 + payload.length) >> 8, (8 + payload.length) & 255, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...udp, ...payload];
}

function call(xid: number, program: number, version: number, procedure: number, rpcVersion = 2): number[] {
  return [...word(xid), ...word(0), ...word(rpcVersion), ...word(program), ...word(version), ...word(procedure), ...word(0), ...word(0), ...word(0), ...word(0)];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const bytes = Uint8Array.from(frame);
  const decoded = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('Sun RPC over UDP, from the C of tcpdump 4.99.4 and its NFS capture', () => {
  it('prints the NFS request of nfs-cannot-pad-32-bit like the real tool', () => {
    const [vector] = vectors as { hex: string; texts: { default: string } }[];
    const frame = bytesOf(vector.hex);
    const invocation = parseInvocation(['-n']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
    const actual = formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
    expect(actual).toBe(vector.texts.default);
  });

  it('witness: a datagram on another port keeps the generic line', () => {
    expect(render(udpFrame(1000, 2000, call(1, 100003, 3, 4)), [])).toBe('IP 10.0.0.1.1000 > 10.0.0.2.2000: UDP, length 40');
  });

  it('hand-built from print-sunrpc.c: -T rpc prints a getport call with the program as a number under -n', () => {
    expect(render(udpFrame(1000, 111, call(0x1234, 100003, 3, 3)), ['-T', 'rpc'])).toBe('IP 10.0.0.1.0x1234 > 10.0.0.2.0x6f: 40 getport 100003.3');
  });

  it('hand-built from print-sunrpc.c: without -n the port is named sunrpc and an unknown program is #number', () => {
    const invocation = parseInvocation(['-T', 'rpc']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const frame = Uint8Array.from(udpFrame(1000, 111, call(0x1234, 100003, 3, 3)));
    const decoded = decodeCapturedBytes(frame, frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe('IP 10.0.0.1.0x1234 > 10.0.0.2.sunrpc: 40 getport #100003.3');
  });

  it('hand-built from print-sunrpc.c: an unknown procedure keeps the double space of the format', () => {
    expect(render(udpFrame(1000, 111, call(1, 0, 0, 9)), ['-T', 'rpc'])).toBe('IP 10.0.0.1.0x1 > 10.0.0.2.0x6f: 40  proc #9');
  });

  it('hand-built from print-sunrpc.c: a version other than 2 is reported', () => {
    expect(render(udpFrame(1000, 111, call(1, 0, 0, 0, 3)), ['-T', 'rpc'])).toBe('IP 10.0.0.1.0x1 > 10.0.0.2.0x6f: 40 null [rpcver 3]');
  });

  it('hand-built from print-nfs.c: -T rpc prints a reply with the NFS head, the xid as destination port', () => {
    const reply = [...word(77), ...word(1), ...word(0), ...word(0), ...word(0), ...word(0)];
    expect(render(udpFrame(2049, 1000, reply), ['-T', 'rpc'])).toBe('IP 10.0.0.1.2049 > 10.0.0.2.77: reply ok 24');
  });

  it('hand-built from print-sunrpc.c: a call shorter than struct sunrpc_msg is truncated', () => {
    expect(sunrpcCallText([0, 0, 0, 1, 0, 0, 0, 0], 8, { numeric: true, source: 'a', destination: 'b', host: (a) => a, program: () => null })).toBe(' [|sunrpc]');
  });

  it('hand-built from print-udp.c: a datagram too short to hold the direction under -T rpc is cut by the UDP layer', () => {
    expect(render(udpFrame(1000, 111, [0, 0, 0, 1]), ['-T', 'rpc'])).toBe('IP  [|udp]');
  });
});
