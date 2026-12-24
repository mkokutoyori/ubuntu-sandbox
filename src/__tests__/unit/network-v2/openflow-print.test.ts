/**
 * print-openflow.c, print-openflow-1.0.c and print-openflow-1.3.c at tcpdump 4.99.4 (OpenFlow over TCP 6633 and 6653), and the 802.3 length-field path of print-ether.c that the
 * -vvvv decoding of a PACKET_OUT payload reaches. Six real captures of the tests tree: of10_p3295 (-vv), of10_s4810 (-vvvv), of10_pf5240 (-vv), of10_7050q (-v), of10_7050sx_bsn (-vv)
 * and of10_7050sx_bsn-oobr (-v), 305 records; each capture keeps its own render state, like one tcpdump run. OpenFlow 1.3 has no capture in the tree: its messages are built from the
 * structures and format strings of print-openflow-1.3.c and say so in their names. Kept from the C: the 1.3 PORT_STATUS reason fallback is the literal "invalid (0x02x)", a message
 * of length 0xffff on the wire is not required to fit its segment, and text printed before a truncation stays. Measured with git stash on TcpdumpFormat.ts, TcpdumpTextProtocols.ts and
 * TcpdumpCli.ts: the 305 real records and the wiring cases fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-openflow-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { hexAndAsciiLines } from '@/network/devices/linux/network/tcpdump/TcpdumpHex';
import { openflowText } from '@/network/devices/linux/network/tcpdump/TcpdumpOpenflow';

const context = (verbose: number) => ({ verbose, host: (value: string) => value, ether: (value: string) => value, frame: () => '' });

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function message(version: number, type: number, body: number[], declared = 8 + body.length, xid = 1): number[] {
  return [version, type, declared >> 8, declared & 255, ...word(xid), ...body];
}

function print(bytes: number[], verbose = 1, length = bytes.length): string {
  return openflowText(bytes, length, context(verbose));
}

function tcpFrame(payload: number[], ports = [40000, 6653]): number[] {
  const total = 40 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const tcp = [ports[0] >> 8, ports[0] & 255, ports[1] >> 8, ports[1] & 255, 0, 0, 0, 1, 0, 0, 0, 1, 0x50, 0x18, 0xff, 0xff, 0, 0, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...tcp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('OpenFlow 1.0 real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has 305 records', () => {
    expect(real.length).toBe(305);
  });

  it('prints every record like the real tool', () => {
    const states: Record<string, TcpdumpRenderState> = {};
    const mismatches: string[] = [];
    for (const [index, vector] of real.entries()) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      states[vector.capture] ??= new TcpdumpRenderState();
      const actual = formatFrame(decoded, invocation.options, states[vector.capture]).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(`${vector.capture} #${index + 1}`);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('OpenFlow headers, built from print-openflow.c', () => {
  it('hand-built: a header names its version, type, length and transaction', () => {
    expect(print(message(1, 3, []), 0)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REPLY, length 8, xid 0x00000001');
  });

  it('hand-built: an unknown version or type is flagged with its number', () => {
    expect(print(message(6, 3, []), 0)).toBe(': OpenFlow\n\tversion 1.5, type unknown (0x03), length 8, xid 0x00000001');
    expect(print(message(9, 3, []), 0)).toContain('version unknown (0x09), type unknown (0x03)');
    expect(print(message(1, 99, []), 0)).toContain('type unknown (0x63)');
  });

  it('hand-built: a length below the header is too short and invalid', () => {
    expect(print(message(1, 3, [], 4), 0)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REPLY, length 4 (too short!), xid 0x00000001 (invalid)');
  });

  it('hand-built: a payload cut inside the header ends with the TCP payload', () => {
    expect(print([1], 0)).toBe(': OpenFlow\n\tversion 1.0 (end of TCP payload)');
    expect(print([1, 3], 0)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REPLY (end of TCP payload)');
    expect(print([1, 3, 0, 8], 0)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REPLY, length 8 (end of TCP payload)');
  });

  it('hand-built: several messages of one segment are listed one after the other', () => {
    expect(print([...message(1, 18, [], 8, 1), ...message(1, 19, [], 8, 2)], 0)).toBe(
      ': OpenFlow\n\tversion 1.0, type BARRIER_REQUEST, length 8, xid 0x00000001\n\tversion 1.0, type BARRIER_REPLY, length 8, xid 0x00000002',
    );
  });

  it('hand-built: a fixed-length message of the wrong length is invalid', () => {
    expect(print(message(1, 5, [1], 9), 1)).toBe(': OpenFlow\n\tversion 1.0, type FEATURES_REQUEST, length 9, xid 0x00000001 (invalid)');
  });

  it('hand-built: a body longer than the capture is truncated after the header text', () => {
    expect(print(message(1, 2, [1, 2, 3]).slice(0, 10), 1, 11)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REQUEST, length 11, xid 0x00000001\n\t data (3 octets) [|openflow]');
  });

  it('hand-built: without -v only the headers are printed', () => {
    expect(print(message(1, 2, [1, 2, 3]), 0)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REQUEST, length 11, xid 0x00000001');
  });
});

describe('OpenFlow 1.0 messages, built from print-openflow-1.0.c', () => {
  it('hand-built: echo data is counted, and dumped from -vv', () => {
    expect(print(message(1, 2, [0x61, 0x62]), 1)).toBe(': OpenFlow\n\tversion 1.0, type ECHO_REQUEST, length 10, xid 0x00000001\n\t data (2 octets)');
    expect(print(message(1, 2, [0x61, 0x62]), 2)).toContain(`\n\t data (2 octets)${hexAndAsciiLines([0x61, 0x62], '\n\t  ')}`);
  });

  it('hand-built: an error names its type and code', () => {
    expect(print(message(1, 1, [0, 1, 0, 3]), 1)).toContain('\n\t type BAD_REQUEST, code BAD_VENDOR');
    expect(print(message(1, 1, [0, 9, 0, 3]), 1)).toContain('\n\t type invalid (0x0009), code invalid (0x0003)');
  });

  it('hand-built: a vendor message names its vendor', () => {
    expect(print(message(1, 4, [...word(0x0c), 1, 2]), 1)).toContain('xid 0x00000001, vendor 0x0000000c (Cisco)\n\t data (2 octets)');
    expect(print(message(1, 4, [...word(0x4f4e4600)]), 1)).toContain('vendor 0x4f4e4600 (ONF Extensions)');
  });

  it('hand-built: a switch configuration prints its fragment handling and miss length', () => {
    expect(print(message(1, 8, [0, 1, 0, 128]), 1)).toContain('\n\t flags FRAG_DROP, miss_send_len 128');
    expect(print(message(1, 9, [0, 7, 0, 0]), 1)).toContain('\n\t flags invalid (0x0007), miss_send_len 0');
  });

  it('hand-built: a Big Switch IP mask request names its index and mask', () => {
    expect(print(message(1, 4, [...word(0x5c16c7), ...word(0), 3, 0, 0, 0, 255, 0, 14, 0]), 1)).toContain('\n\t subtype SET_IP_MASK, index 3, mask 255.0.14.0');
    expect(print(message(1, 4, [...word(0x5c16c7), ...word(1), 3, 0, 0, 0, 0, 0, 0, 0]), 1)).toContain('\n\t subtype GET_IP_MASK_REQUEST, index 3');
  });

  it('hand-built: a Big Switch shell command prints its text and keeps what is cut', () => {
    const text = Array.from('show').map((character) => character.charCodeAt(0));
    expect(print(message(1, 4, [...word(0x5c16c7), ...word(6), ...word(7), ...text]), 1)).toContain(", service 7, data 'show'");
    expect(print(message(1, 4, [...word(0x5c16c7), ...word(6), ...word(7), ...text]).slice(0, 22), 1, 24)).toContain(", data 'sh [|openflow]");
  });

  it('hand-built: a flow modification prints its actions', () => {
    const matchBody = [...word(0x003ffffe), ...Array(36).fill(0)];
    const actions = [0, 0, 0, 8, 0xff, 0xfd, 0, 128];
    const body = [...matchBody, ...Array(8).fill(0), 0, 0, 0, 5, 0, 10, 0, 20, ...word(0xffffffff), 0xff, 0xff, 0, 1, ...actions];
    const output = print(message(1, 14, body), 1);
    expect(output).toContain('\n\t cookie 0x0000000000000000, command ADD, idle_timeout 5, hard_timeout 10, priority 20, buffer_id NONE, flags 0x0001 (SEND_FLOW_REM)');
    expect(output).toContain('\n\t action type OUTPUT, len 8, port CONTROLLER, max_len 128');
  });

  it('hand-built: an action of the wrong size is bogus and skipped', () => {
    const matchBody = [...word(0x003fffff), ...Array(36).fill(0)];
    const body = [...matchBody, ...Array(8).fill(0), 0, 3, 0, 0, 0, 0, 0, 0, ...word(0xffffffff), 0xff, 0xff, 0, 0, 0, 0, 0, 16, ...Array(12).fill(0)];
    expect(print(message(1, 14, body), 1)).toContain('\n\t action type OUTPUT, len 16 (bogus)');
  });
});

describe('OpenFlow 1.3 messages, built from print-openflow-1.3.c', () => {
  it('hand-built: a hello announces its version bitmap', () => {
    expect(print(message(4, 0, [0, 1, 0, 8, ...word(0x12)]), 1)).toBe(
      ': OpenFlow\n\tversion 1.3, type HELLO, length 16, xid 0x00000001\n\t type VERSIONBITMAP, length 8, bitmap 0x00000012 (1.1, 1.4)',
    );
  });

  it('hand-built: a hello element of the wrong size is bogus', () => {
    expect(print(message(4, 0, [0, 1, 0, 4]), 1)).toContain('\n\t type VERSIONBITMAP, length 4 (bogus)');
    expect(print(message(4, 0, [0, 9, 0, 4]), 1)).toContain('\n\t type unknown (0x0009), length 4');
  });

  it('hand-built: a role request names the role and the generation', () => {
    expect(print(message(4, 24, [...word(2), ...word(0), ...word(0), ...word(5)]), 1)).toContain('\n\t role MASTER, generation_id 0x0000000000000005');
    expect(print(message(4, 25, [...word(9), ...word(0), ...word(0), ...word(5)]), 1)).toContain('\n\t role invalid (0x00000009)');
  });

  it('hand-built: an experimenter message names the experimenter and the type', () => {
    expect(print(message(4, 4, [...word(0x4f4e4600), ...word(1), 1, 2]), 1)).toContain('\n\t experimenter 0x4f4e4600 (ONF Extensions), exp_type 0x00000001\n\t data (2 octets)');
  });

  it('hand-built: an error names the 1.3 type and code', () => {
    expect(print(message(4, 1, [0, 12, 0, 10]), 1)).toContain('\n\t type METER_MOD_FAILED, code OUT_OF_METERS');
    expect(print(message(4, 1, [0xff, 0xff, 0, 1]), 1)).toContain('\n\t type EXPERIMENTER, code invalid (0x0001)');
  });

  it('hand-built: a table modification prints the table and the configuration', () => {
    expect(print(message(4, 17, [0xff, 0, 0, 0, ...word(3)]), 1)).toContain('\n\t table_id ALL, config 0x00000003');
  });

  it('hand-built: a port status keeps the C fallback text for an unknown reason', () => {
    const port = [...word(1), ...word(0), 1, 2, 3, 4, 5, 6, 0, 0, ...Array.from('eth0').map((c) => c.charCodeAt(0)), ...Array(12).fill(0), ...Array(32).fill(0)];
    const output = print(message(4, 12, [7, 0, 0, 0, 0, 0, 0, 0, ...port]), 1);
    expect(output).toContain('\n\t reason invalid (0x02x)');
    expect(output).toContain("\n\t  port_no 1, hw_addr 01:02:03:04:05:06, name 'eth0'");
  });

  it('hand-built: messages without a decoder print only their header', () => {
    expect(print(message(4, 14, [1, 2, 3]), 1)).toBe(': OpenFlow\n\tversion 1.3, type FLOW_MOD, length 11, xid 0x00000001');
  });
});

describe('OpenFlow through the TCP layer', () => {
  const body = message(1, 2, [0x61, 0x62]);

  it('wiring: ports 6653 and 6633 are read by the OpenFlow printer', () => {
    expect(render(tcpFrame(body), ['-v'])).toContain(': OpenFlow\n\tversion 1.0, type ECHO_REQUEST, length 10, xid 0x00000001');
    expect(render(tcpFrame(body, [6633, 40000]), ['-v'])).toContain(': OpenFlow\n\tversion 1.0, type ECHO_REQUEST');
  });

  it('wiring: another port is not', () => {
    expect(render(tcpFrame(body, [40000, 7000]), ['-v'])).not.toContain('OpenFlow');
  });

  it('wiring: an Ethernet frame whose type field is below 3 prints the LLC truncation, as the -vvvv payload decoding of the C does', () => {
    const frame = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 1, 2, 3, 4];
    expect(render(frame, [])).toBe(' [|llc]');
    expect(render(frame, ['-e'])).toBe('00:00:00:00:00:01 > 00:00:00:00:00:02, 802.3, length 0:  [|llc]');
  });
});
