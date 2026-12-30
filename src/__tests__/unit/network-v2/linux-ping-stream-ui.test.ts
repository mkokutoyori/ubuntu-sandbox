import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { IPv6Address } from '@/network/core/types';

function key(k: string, opts: { ctrlKey?: boolean } = {}): KeyEvent {
  return { key: k, ctrlKey: opts.ctrlKey ?? false, altKey: false, metaKey: false, shiftKey: false };
}
const tick = () => new Promise<void>((r) => setTimeout(r, 20));
function texts(s: LinuxTerminalSession): string[] { return s.lines.map((l) => l.text); }

async function waitFor(s: LinuxTerminalSession, pred: (lines: string[]) => boolean, ms = 3000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (pred(texts(s))) return;
    await tick();
  }
}

let pc1: LinuxPC;
let pc2: LinuxPC;
let session: LinuxTerminalSession;

beforeEach(async () => {
  EquipmentRegistry.resetInstance();
  pc1 = new LinuxPC('linux-pc', 'PC1', 0, 0);
  pc2 = new LinuxPC('linux-pc', 'PC2', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'SW', 24, 0, 0);
  pc1.powerOn(); pc2.powerOn(); sw.powerOn();
  new Cable('c1').connect(pc1.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(pc2.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  await pc1.executeCommand('sudo ifconfig eth0 192.168.1.10');
  await pc2.executeCommand('sudo ifconfig eth0 192.168.1.20');
  session = new LinuxTerminalSession('term-1', pc1);
});

describe('Linux ping — real-time streaming through the async pipeline', () => {
  it('streams replies progressively, locks the prompt, then prints statistics', async () => {
    session.setInput('ping -c 3 -i 0.05 192.168.1.20');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('icmp_seq=1')));
    expect(session.hasForegroundAsyncJob).toBe(true);
    expect(session.listAttachedStreams().length).toBe(1);

    await waitFor(session, (l) => l.some((t) => t.includes('ping statistics')));
    const lines = texts(session);
    expect(lines.some((t) => t.startsWith('PING 192.168.1.20'))).toBe(true);
    expect(lines.filter((t) => t.includes('bytes from 192.168.1.20')).length).toBe(3);
    expect(lines.some((t) => t.includes('3 packets transmitted, 3 received'))).toBe(true);
    expect(session.hasForegroundAsyncJob).toBe(false);
  });

  it('Ctrl+C interrupts an ongoing ping and prints the partial summary', async () => {
    session.setInput('ping 192.168.1.20');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('icmp_seq=1')));
    expect(session.hasForegroundAsyncJob).toBe(true);

    session.handleKey(key('c', { ctrlKey: true }));
    await tick();

    const lines = texts(session);
    expect(lines.some((t) => t === '^C')).toBe(true);
    expect(lines.some((t) => t.includes('ping statistics'))).toBe(true);
    expect(session.hasForegroundAsyncJob).toBe(false);
    expect(session.listAttachedStreams().length).toBe(0);
  });

  it('reuses real reachability — a non-existent on-link target is unreachable, not faked', async () => {
    session.setInput('ping -c 2 -W 0.2 192.168.1.99');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('Destination Host Unreachable')), 4000);
    expect(texts(session).some((t) => t.includes('From 192.168.1.10 icmp_seq=1 Destination Host Unreachable'))).toBe(true);
    expect(texts(session).some((t) => t.includes('bytes from'))).toBe(false);
  });

  it('a bare ping with no -c is continuous like real Linux, not capped at 4 replies', async () => {
    session.setInput('ping -i 0.02 192.168.1.20');
    session.handleKey(key('Enter'));

    // Real Linux ping only stops on -c/-w/Ctrl+C — wait well past where the
    // old Windows-style "4 and done" default would have already finished
    // and printed statistics, then confirm it's still running.
    await waitFor(session, (l) => l.filter((t) => t.includes('bytes from 192.168.1.20')).length >= 8);
    expect(session.hasForegroundAsyncJob).toBe(true);
    expect(texts(session).some((t) => t.includes('ping statistics'))).toBe(false);

    session.handleKey(key('c', { ctrlKey: true }));
    await tick();
    expect(session.hasForegroundAsyncJob).toBe(false);
  });

  it('-w deadline stops the ping after the given time even without -c', async () => {
    session.setInput('ping -i 0.2 -w 1 192.168.1.20');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('ping statistics')), 3000);
    expect(session.hasForegroundAsyncJob).toBe(false);
    const lines = texts(session);
    expect(lines.some((t) => t.includes('bytes from 192.168.1.20'))).toBe(true);
    // -w is a deadline, not a packet cap — it must not have run forever nor
    // stopped at exactly one packet: real ping keeps sending until the
    // deadline elapses.
    const replyCount = lines.filter((t) => t.includes('bytes from 192.168.1.20')).length;
    expect(replyCount).toBeGreaterThan(1);
  });
});

describe('Linux ping -6 — the IPv6 path streams in real time too, not just IPv4', () => {
  beforeEach(async () => {
    pc1.configureIPv6Interface('eth0', new IPv6Address('2001:db8::1'), 64);
    pc2.configureIPv6Interface('eth0', new IPv6Address('2001:db8::2'), 64);
  });

  it('streams IPv6 replies progressively, then prints statistics', async () => {
    session.setInput('ping -6 -c 3 -i 0.05 2001:db8::2');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('icmp_seq=1')));
    expect(session.hasForegroundAsyncJob).toBe(true);

    await waitFor(session, (l) => l.some((t) => t.includes('ping statistics')));
    const lines = texts(session);
    expect(lines.some((t) => t.startsWith('PING 2001:db8::2(2001:db8::2)'))).toBe(true);
    expect(lines.filter((t) => t.includes('bytes from 2001:db8::2')).length).toBe(3);
    expect(lines.some((t) => t.includes('3 packets transmitted, 3 received'))).toBe(true);
    expect(session.hasForegroundAsyncJob).toBe(false);
  });

  it('a bare ping -6 with no -c is continuous, same as IPv4', async () => {
    session.setInput('ping -6 -i 0.02 2001:db8::2');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.filter((t) => t.includes('bytes from 2001:db8::2')).length >= 8);
    expect(session.hasForegroundAsyncJob).toBe(true);
    expect(texts(session).some((t) => t.includes('ping statistics'))).toBe(false);

    session.handleKey(key('c', { ctrlKey: true }));
    await tick();
    expect(session.hasForegroundAsyncJob).toBe(false);
    expect(texts(session).some((t) => t === '^C')).toBe(true);
  });

  it('-w deadline stops an IPv6 ping too', async () => {
    session.setInput('ping -6 -i 0.2 -w 1 2001:db8::2');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('ping statistics')), 3000);
    expect(session.hasForegroundAsyncJob).toBe(false);
    const replyCount = texts(session).filter((t) => t.includes('bytes from 2001:db8::2')).length;
    expect(replyCount).toBeGreaterThan(1);
  });

  it('an unreachable IPv6 target reports real unreachability, not faked', async () => {
    session.setInput('ping -6 -c 2 2001:db8:ffff::9');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('Network is unreachable')), 4000);
    expect(texts(session).some((t) => t.includes('Network is unreachable'))).toBe(true);
  });

  it('resolves localhost from /etc/hosts in the interactive streaming path too', async () => {
    session.setInput('ping -6 -c 1 localhost');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('ping statistics')), 3000);
    const lines = texts(session);
    expect(lines.some((t) => t.startsWith('PING localhost(::1)'))).toBe(true);
    expect(lines.some((t) => t.includes('bytes from ::1'))).toBe(true);
    expect(lines.some((t) => t.includes('Name or service not known'))).toBe(false);
  });

  it('an unresolvable IPv6 hostname reports a temporary failure when no server answers', async () => {
    session.setInput('ping -6 -c 1 not-a-real-host');
    session.handleKey(key('Enter'));

    await waitFor(session, (l) => l.some((t) => t.includes('Temporary failure in name resolution')), 3000);
    expect(texts(session).some((t) => t.includes('not-a-real-host: Temporary failure in name resolution'))).toBe(true);
  });
});
