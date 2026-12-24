/*
 * Probe: `ping` of Windows reaches an IPv6 address.
 *
 * Authority: `official_docs/microsoft` (ping: `-4`, `-6`) for the options; published Windows transcripts for the reply line, which has
 * neither `bytes=` nor `TTL=` over IPv6 ("Reply from 2001:4860:4860::8888: time=9ms") and writes `time<1ms`, without `=`, below 1 ms.
 * Before the change every IPv6 address answered "Ping request could not find host". 6 of the 7 cases fall on the parent; the one that
 * passes either way is the refusal of `-4` with an IPv6 address (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { createWinPingStream, parseWinPingCommand } from '@/network/devices/windows/WinPing';
import { Cable } from '@/network/hardware/Cable';

let linux: LinuxPC;
let windows: WindowsPC;
const cmd = (line: string): Promise<string> => windows.executeCommand(line);

beforeEach(async () => {
  linux = new LinuxPC('linux-pc', 'LIN', 0, 0);
  windows = new WindowsPC('windows-pc', 'WIN', 100, 0);
  linux.powerOn();
  windows.powerOn();
  windows.setCurrentUser('Administrator');
  new Cable('c1').connect(linux.getPort('eth0')!, windows.getPort('eth0')!);
  await linux.executeCommand('sudo ip -6 addr add fd00::1/64 dev eth0');
  await cmd('netsh interface ipv6 add address "Ethernet0" fd00::7/64');
});

const REPLIES = [
  '', 'Pinging fd00::1 with 32 bytes of data:', 'Reply from fd00::1: time<1ms', 'Reply from fd00::1: time<1ms', '',
  'Ping statistics for fd00::1:', '    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),',
  'Approximate round trip times in milli-seconds:', '    Minimum = 0ms, Maximum = 0ms, Average = 0ms',
].join('\n');

describe('ping of an IPv6 address', () => {
  it.each(['ping -n 2 fd00::1', 'ping -6 -n 2 fd00::1'])('%s', async (line) => {
    expect((await cmd(line)).trimEnd()).toBe(REPLIES);
    expect(await linux.executeCommand('ip -6 neigh')).toContain('fd00::7 dev eth0');
  });

  it('streams the same text to a terminal', async () => {
    const lines: string[] = [];
    await createWinPingStream(windows, parseWinPingCommand('ping -n 2 fd00::1')!, {
      line: (text) => lines.push(text), error: (text) => lines.push(text), cancelled: () => false, delay: async () => undefined,
    }).run();
    expect(lines.join('\n').trimEnd()).toBe(REPLIES);
  });

  it('-6 asks the name for its IPv6 address', async () => {
    expect(await cmd('ping -6 -n 1 localhost')).toContain('Pinging localhost [::1] with 32 bytes of data:\nReply from ::1: time<1ms\n');
  });

  it('a prefix with no route is a send the stack refuses', async () => {
    expect(await cmd('ping -n 1 2001:db8::1')).toContain('PING: transmit failed. General failure.');
  });

  it('-4 refuses an IPv6 address', async () => {
    expect(await cmd('ping -4 -n 1 fd00::1')).toBe('Ping request could not find host fd00::1. Please check the name and try again.');
  });
});

it('over IPv4, less than a millisecond is time<1ms', async () => {
  expect(await cmd('ping -n 1 127.0.0.1')).toContain('Reply from 127.0.0.1: bytes=32 time<1ms TTL=128');
});
