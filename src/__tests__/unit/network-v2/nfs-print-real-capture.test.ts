/**
 * NFS over TCP against the captures of the tcpdump 4.99.4 source tree: tests/unaligned-nfs-1.pcap (-v), tests/nfs-write-verf-cookie.pcapng (-vv)
 * and tests/nfs-seg-fault-1.pcapng, with the .out file of each. Those four TCP segments and their printed text are the authority for
 * print-nfs.c, parsenfsfh.c and the NFS branch of print-tcp.c; the vectors are extracted by scripts/tcpdump/extract_tcp_vectors.py. The
 * procedures the captures do not carry are checked against the structures of print-nfs.c and nfs.h (the case names say so). tests/nfs-cannot-pad-32-bit
 * travels over UDP, a transport the simulator's NFS does not use; it is not extracted.
 *
 * Before the change the printer did not exist: every case below falls (the module is absent). The witness is the xid map: a reply is only
 * interpreted ("write PRE: ...") when the request with the same xid, client and server addresses went by first, and the same reply read
 * with an empty map prints only "reply ok".
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-nfs-vectors-4.99.4.json';
import { NfsXidMap, nfsTcpText, type NfsContext } from '@/network/devices/linux/network/tcpdump/TcpdumpNfs';

interface Vector {
  capture: string; source: string; destination: string; sourcePort: number; destinationPort: number;
  length: number; hex: string; text: string; verbose: number;
}

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function context(vector: Vector, xids: NfsXidMap): NfsContext {
  return { verbose: vector.verbose, quiet: false, undecodedHandles: false, ipVersion: 4, source: vector.source, destination: vector.destination, xids };
}

function render(vector: Vector, xids: NfsXidMap): string | null {
  return nfsTcpText(vector.sourcePort, vector.destinationPort, bytesOf(vector.hex), vector.length, context(vector, xids));
}

describe('NFS against real captures', () => {
  const real = vectors as Vector[];

  it('prints every captured segment like tcpdump', () => {
    const maps = new Map<string, NfsXidMap>();
    for (const vector of real) {
      const xids = maps.get(vector.capture) ?? new NfsXidMap();
      maps.set(vector.capture, xids);
      expect(render(vector, xids), vector.capture).toBe(`: ${vector.text}`);
    }
  });

  it('witness: a reply read without its request is only acknowledged', () => {
    const reply = real.find((vector) => vector.text.startsWith('NFS reply xid 90477929'))!;
    expect(render(reply, new NfsXidMap())).toBe(': NFS reply xid 90477929 reply ok 160');
  });

  it('prints a file handle as hexadecimal words with -u', () => {
    const request = real.find((vector) => vector.text.startsWith('NFS request xid 90477929'))!;
    const text = nfsTcpText(request.sourcePort, request.destinationPort, bytesOf(request.hex), request.length, { ...context(request, new NfsXidMap()), undecodedHandles: true });
    expect(text).toContain('fh[f0c862c6:1000:0:14ab0200:c6dd7607:58aa7a5b:0:0]');
  });

  it('marks a request cut inside its file handle', () => {
    const request = real.find((vector) => vector.text.startsWith('NFS request xid 90477929'))!;
    const text = nfsTcpText(request.sourcePort, request.destinationPort, bytesOf(request.hex).slice(0, 70), request.length, context(request, new NfsXidMap()));
    expect(text).toBe(': NFS request xid 90477929 144 write [|nfs]');
  });
});
