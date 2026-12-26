/**
 * MEASURED: `arping -D`, `-f`, `-b`, `-q`, `-w`, `-i` and `-s` were read and ignored or refused, no
 * second probe was ever unicast, `arping -U` announced any address, the usage was one invented
 * line and `net.ipv4.ip_nonlocal_bind` did not exist.
 * AUTHORITY: iputils 20211215 arping.c (parsing, recv_pack, finish, event_loop and its return
 * codes), iputils-arping 3:20211215-1ubuntu0.1 postinst (cap_net_raw+ep), RFC 5227 section 2.1.1
 * (probe with a null source), Linux 5.15 net/ipv4/af_inet.c for ip_nonlocal_bind.
 * DISCRIMINATION: all the cases fall before, the WITNESS excepted.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

async function lan(): Promise<{ pc: LinuxPC; srv: LinuxServer; run: (line: string) => Promise<string> }> {
  const pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
  const srv = new LinuxServer('linux-server', 'srv1', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'sw', 8, 0, 0);
  [pc, srv, sw].forEach((device) => device.powerOn());
  new Cable('c1').connect(pc.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  await pc.executeCommand('sudo ip link set eth0 up; sudo ip addr add 10.0.0.1/24 dev eth0');
  await srv.executeCommand('ip link set eth0 up; ip addr add 10.0.0.2/24 dev eth0');
  return { pc, srv, run: async (line) => (await pc.executeCommand(line)).trimEnd() };
}

const TIME = String.raw`\d+\.\d{3}ms`;

describe('arping of iputils 20211215', () => {
  it('WITNESS: a neighbour answers', async () => {
    const { run } = await lan();
    expect(await run('arping -c 1 10.0.0.2')).toContain('Received 1 response(s)');
  });

  it('-D asks with a null source, and its status says whether the address is free', async () => {
    const { run } = await lan();
    expect(await run('arping -D -I eth0 -c 2 10.0.0.99; echo $?')).toBe(
      'ARPING 10.0.0.99 from 0.0.0.0 eth0\nSent 2 probes (2 broadcast(s))\nReceived 0 response(s)\n0');
    expect(await run('arping -D -I eth0 -c 2 10.0.0.2; echo $?')).toMatch(new RegExp(
      String.raw`^ARPING 10\.0\.0\.2 from 0\.0\.0\.0 eth0\nUnicast reply from 10\.0\.0\.2 \[[0-9A-F:]{17}\]  ${TIME}\nSent 1 probes \(1 broadcast\(s\)\)\nReceived 1 response\(s\)\n1$`));
    expect(await run('arping -q -D -I eth0 -w 2 10.0.0.99; echo $?')).toBe('0');
  });

  it('a probe with a null source teaches nobody the prober', async () => {
    const { run, srv } = await lan();
    await srv.executeCommand('ip neigh flush all');
    await run('arping -D -I eth0 -c 1 10.0.0.2');
    expect(await srv.executeCommand('ip neigh')).not.toContain('10.0.0.1');
  });

  it('goes unicast after the first reply, unless -b', async () => {
    const { run } = await lan();
    expect(await run('arping -c 3 10.0.0.2')).toMatch(/Sent 3 probes \(1 broadcast\(s\)\)\nReceived 3 response\(s\)$/);
    expect(await run('arping -b -c 3 10.0.0.2')).toMatch(/Sent 3 probes \(3 broadcast\(s\)\)\nReceived 3 response\(s\)$/);
    expect(await run('arping -f -c 3 10.0.0.2; echo $?')).toMatch(/Sent 1 probes \(1 broadcast\(s\)\)\nReceived 1 response\(s\)\n0$/);
  });

  it('-w bounds the wait and -i paces the probes', async () => {
    const { run } = await lan();
    expect(await run('arping -w 3 10.0.0.99 | tail -2')).toBe('Sent 3 probes (3 broadcast(s))\nReceived 0 response(s)');
    expect(await run('arping -i 2 -w 5 10.0.0.99 | tail -2')).toBe('Sent 3 probes (3 broadcast(s))\nReceived 0 response(s)');
  });

  it('-U announces only an address the socket may bind', async () => {
    const { run } = await lan();
    expect(await run('arping -U -c 2 -I eth0 10.0.0.1; echo $?')).toBe('ARPING 10.0.0.1 from 10.0.0.1 eth0\nSent 2 probes (2 broadcast(s))\nReceived 0 response(s)\n0');
    expect(await run('arping -U -c 1 -I eth0 10.0.0.254 2>&1; echo $?')).toBe('arping: bind: Cannot assign requested address\n2');
    expect(await run('sysctl net.ipv4.ip_nonlocal_bind; sudo sysctl -w net.ipv4.ip_nonlocal_bind=1; arping -U -c 1 -I eth0 10.0.0.254; echo $?')).toBe(
      'net.ipv4.ip_nonlocal_bind = 0\nnet.ipv4.ip_nonlocal_bind = 1\nARPING 10.0.0.254 from 10.0.0.254 eth0\nSent 1 probes (1 broadcast(s))\nReceived 0 response(s)\n0');
  });

  it('refuses in the words of the source', async () => {
    const { run } = await lan();
    expect(await run('arping 2>&1 | head -4; arping -V')).toBe('\nUsage:\n  arping [options] <destination>\n\narping from iputils 20211215');
    expect(await run('arping -c 0 10.0.0.2 2>&1')).toBe("arping: invalid argument: '0': out of range: 1 <= value <= 2147483647");
    expect(await run('arping -I eth9 10.0.0.2 2>&1; echo $?')).toBe('arping: Device eth9 not available.\n2');
    expect(await run('arping -c 1 -I lo 127.0.0.1; echo $?')).toBe('Interface "lo" is not ARPable\n2');
    expect(await run('arping -D -c 1 -I lo 127.0.0.1; echo $?')).toBe('Interface "lo" is not ARPable\n0');
    expect(await run('sudo ip link set eth0 down; arping -c 1 -I eth0 10.0.0.2; echo $?')).toBe('Interface "eth0" is down\n2');
    expect(await run('arping -s zz -I eth0 -c 1 10.0.0.2 2>&1; getcap /usr/bin/arping')).toContain('/usr/bin/arping cap_net_raw=ep');
  });

  it('runs on a terminal until it is interrupted', async () => {
    const { pc } = await lan();
    const session = new LinuxTerminalSession('t', pc);
    const key = (name: string, ctrlKey = false) => ({ key: name, ctrlKey, altKey: false, metaKey: false, shiftKey: false });
    session.setInput('arping 10.0.0.2');
    session.handleKey(key('Enter'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    session.handleKey(key('c', true));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const shown = session.lines.map(({ text }) => text).join('\n');
    expect(shown).toMatch(/Unicast reply from 10\.0\.0\.2/);
    expect(shown).toMatch(/Sent \d+ probes/);
  });
});
