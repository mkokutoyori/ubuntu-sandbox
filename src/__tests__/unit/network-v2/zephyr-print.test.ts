/**
 * print-zephyr.c at tcpdump 4.99.4 (Zephyr notification service, UDP 2103 and 2104). The tests tree has one capture, zephyr-oobr.pcap (-vvv -e): a fuzzed datagram whose version field is not
 * NUL-terminated within the packet, printed as " (invalid)". The notices it does not reach are built from the C and say so in their names, including one quirk kept on purpose: the subscribe
 * name tests the opcode against "SUBSCRIBE" for the "un" prefix, so SUBSCRIBE_NODEFS prints "unsub-nodefs". Measured with git stash on TcpdumpFormat.ts: the real capture and the wiring cases fall,
 * the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-zephyr-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { zephyrText } from '@/network/devices/linux/network/tcpdump/TcpdumpZephyr';

function notice(fields: string[]): number[] {
  return fields.flatMap((field) => [...Array.from(field).map((character) => character.charCodeAt(0)), 0]);
}

function header(kind: string, zephyrClass: string, instance: string, opcode: string, sender: string, recipient: string, version = 'ZEPH0.2'): string[] {
  return [version, '10', kind, 'uid', '0', '0', '0', '', zephyrClass, instance, opcode, sender, recipient, 'fmt', '0', '0', 'multi'];
}

function print(fields: string[]): string {
  const bytes = notice(fields);
  return zephyrText(bytes, bytes.length);
}

function udpFrame(payload: number[]): number[] {
  const total = 28 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const udp = [0x08, 0x38, 0x08, 0x37, (8 + payload.length) >> 8, (8 + payload.length) & 255, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...udp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('Zephyr real capture of tcpdump 4.99.4', () => {
  it('prints zephyr-oobr like the real tool', () => {
    const [vector] = vectors as { hex: string; wireLength?: number; texts: { default: string } }[];
    const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n', '-vvv', '-e']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });
});

describe('Zephyr, built from print-zephyr.c', () => {
  it('hand-built: a message notice prints its type, sender and class triple', () => {
    expect(print(header('2', 'MESSAGE', 'personal', '', 'joe@ATHENA', 'bob@ATHENA'))).toBe(' zephyr acked joe@ATHENA to <MESSAGE,personal,bob@ATHENA>');
  });

  it('hand-built: an empty recipient prints a star and a non-empty opcode is added', () => {
    expect(print(header('1', 'MESSAGE', 'urgent', 'PING', 'joe', ''))).toBe(' zephyr unacked joe to <MESSAGE,urgent,*> op PING');
  });

  it('hand-built: a kind without a name is printed as a number', () => {
    expect(print(header('c', 'MESSAGE', 'x', '', '', ''))).toBe(' zephyr type 12 to <MESSAGE,x,*>');
  });

  it('hand-built: a server acknowledgement other than SENT is printed in lower case after the type', () => {
    const fields = [...header('5', 'MESSAGE', 'x', '', 'srv', ''), 'NOT_FOUND'];
    expect(print(fields)).toBe(' zephyr serv-ack/not_found srv to <MESSAGE,x,*>');
  });

  it('hand-built: a SENT acknowledgement is not repeated', () => {
    expect(print([...header('5', 'ZEPHYR_CTL', 'CLIENT', 'SUBSCRIBE', 'srv', ''), 'SENT'])).toBe(' zephyr serv-ack srv sub');
  });

  it('hand-built: user location opcodes are named', () => {
    expect(print(header('2', 'USER_LOCATE', 'bob', 'USER_HIDE', '', ''))).toBe(' zephyr acked hide');
    expect(print(header('2', 'USER_LOCATE', 'bob', 'USER_UNHIDE', '', ''))).toBe(' zephyr acked unhide');
    expect(print(header('2', 'USER_LOCATE', 'bob', 'LOCATE', '', ''))).toBe(' zephyr acked locate bob');
  });

  it('hand-built: subscription requests name the triple that follows, except in a server acknowledgement', () => {
    expect(print([...header('0', 'ZEPHYR_CTL', 'CLIENT', 'SUBSCRIBE', 'joe', ''), 'MESSAGE', 'urgent', ''])).toBe(' zephyr unsafe joe sub <MESSAGE,urgent,*>');
    expect(print([...header('0', 'ZEPHYR_CTL', 'CLIENT', 'UNSUBSCRIBE', 'joe', ''), 'A', 'B', 'C'])).toBe(' zephyr unsafe joe unsub <A,B,C>');
  });

  it('hand-built: SUBSCRIBE_NODEFS keeps the C quirk of the "un" prefix', () => {
    expect(print([...header('0', 'ZEPHYR_CTL', 'CLIENT', 'SUBSCRIBE_NODEFS', 'joe', ''), 'A', 'B', 'C'])).toBe(' zephyr unsafe joe unsub-nodefs <A,B,C>');
  });

  it('hand-built: client control opcodes have their own names, others are lower-cased', () => {
    expect(print(header('0', 'ZEPHYR_CTL', 'CLIENT', 'GIMME', '', ''))).toBe(' zephyr unsafe ret');
    expect(print(header('0', 'ZEPHYR_CTL', 'CLIENT', 'GIMMEDEFS', '', ''))).toBe(' zephyr unsafe gimme-defs');
    expect(print(header('0', 'ZEPHYR_CTL', 'CLIENT', 'CLEARSUB', '', ''))).toBe(' zephyr unsafe clear-subs');
    expect(print(header('0', 'ZEPHYR_CTL', 'CLIENT', 'FLUSH', '', ''))).toBe(' zephyr unsafe flush');
    expect(print(header('0', 'ZEPHYR_CTL', 'HM', 'BOOT', '', ''))).toBe(' zephyr unsafe boot');
  });

  it('hand-built: realm control opcodes are named', () => {
    expect(print(header('0', 'ZEPHYR_CTL', 'REALM', 'ADD_SUBSCRIBE', '', ''))).toBe(' zephyr unsafe realm add-subs');
    expect(print(header('0', 'ZEPHYR_CTL', 'REALM', 'OTHER', '', ''))).toBe(' zephyr unsafe');
  });

  it('hand-built: host manager, statistics, window gram and login classes', () => {
    expect(print(header('0', 'HM_CTL', 'SERVER', 'NOOP', '', ''))).toBe(' zephyr unsafe hm_ctl server noop');
    expect(print(header('0', 'HM_STAT', 'HMST_CLIENT', 'GIMMESTATS', '', ''))).toBe(' zephyr unsafe get-client-stats');
    expect(print(header('0', 'WG_CTL', 'CLIENT', 'SHOW', '', ''))).toBe(' zephyr unsafe wg_ctl client show');
    expect(print(header('0', 'LOGIN', 'x', 'USER_FLUSH', '', ''))).toBe(' zephyr unsafe flush_locs');
    expect(print(header('0', 'LOGIN', 'x', 'NET-VISIBLE', '', ''))).toBe(' zephyr unsafe set-exposure net-visible');
    expect(print(header('0', 'ZEPHYR_ADMIN', 'x', 'HELLO', '', ''))).toBe(' zephyr unsafe zephyr-admin hello');
  });

  it('hand-built: another protocol version is named and the rest is not read', () => {
    expect(print(header('0', 'MESSAGE', 'x', '', '', '', 'ZEPH0.3'))).toBe(' zephyr v0.3');
  });

  it('hand-built: a datagram that does not start with ZEPH prints nothing', () => {
    expect(print(['HELO', '1'])).toBe('');
  });

  it('hand-built: a notice with fewer fields than the format is invalid', () => {
    expect(print(['ZEPH0.2', '10', '0'])).toBe(' (invalid)');
  });

  it('hand-built: non-printable bytes in a string are shown with the control and meta notation', () => {
    expect(print(header('0', 'MESSAGE', 'x', '', 'a\u0001\u00e9', ''))).toBe(' zephyr unsafe a^AM-i to <MESSAGE,x,*>');
  });
});

describe('Zephyr through the UDP layer', () => {
  it('wiring: a datagram to UDP 2103 is read by the zephyr printer', () => {
    expect(render(udpFrame(notice(header('2', 'MESSAGE', 'personal', '', 'joe', 'bob'))), [])).toBe(
      'IP 10.0.0.1.2104 > 10.0.0.2.2103:  zephyr acked joe to <MESSAGE,personal,bob>',
    );
  });

  it('wiring: with -vvv the checksum token (here: none sent) comes before the notice', () => {
    expect(render(udpFrame(notice(header('2', 'MESSAGE', 'personal', '', 'joe', 'bob'))), ['-vvv']).split('\n')[1]).toContain('[no cksum]  zephyr acked');
  });
});
