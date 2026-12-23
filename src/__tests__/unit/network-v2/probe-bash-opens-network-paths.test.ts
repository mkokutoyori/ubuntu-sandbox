/**
 * Probe: a redirection of bash to /dev/tcp/HOST/PORT or /dev/udp/HOST/PORT opens a real connection.
 * Authority: bash 5.2.21 (redir.c redir_special_open, lib/sh/netopen.c, builtins/read.def) and a recording of that
 * bash on Linux (bash-network-redirections-corpus.json: 127.0.0.1 written 10.0.0.2, "/bin/bash:" written "bash:");
 * coreutils timeout and head; tcp_rcv_state_process for data that reaches a socket its program has closed.
 * Peer of the recording and of this lab: 7001 answers in capitals, 7002 sends three lines and closes, 7003 sends
 * "partial" and keeps quiet, 7004/udp answers in capitals, 1 is closed.
 * Measured before: the paths were ordinary files ("No such file or directory"), a redirection that failed ignored a
 * 2> written before it, a trailing slash was ignored, and timeout, nice, stdbuf and env lost their standard input.
 * Discriminated with git stash on src/network and src/bash: 67 of the 79 cases fall. Pass either way: the lines whose
 * right answer is that no connection exists ("> /dev/tcp", "> /dev/tcp/HOST", "[ -e", "$(<", source, dash, a closed port
 * read through && ||) and four witnesses whose error is written where it already was (2> after the failing redirection,
 * "2>err.txt" shown by cat, "2>/nodir/a", 2>&3 and 2>&1 onto a file).
 * The recording had a name server, this lab has none: the resolver answers EAI_AGAIN and not EAI_NONAME, so the two lines
 * that name an unknown host read "Temporary failure in name resolution" (getaddrinfo, gai_strerror of glibc).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { UdpDelivery } from '@/network/devices/EndHost';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import type { TcpSegment } from '@/network/tcp/types';
import corpus from './bash-network-redirections-corpus.json';

let client: LinuxPC;
let server: LinuxServer;

beforeEach(() => {
  client = new LinuxPC('linux-pc', 'A');
  server = new LinuxServer('linux-server', 'B');
  new Cable('c').connect(client.getPorts()[0], server.getPorts()[0]);
  client.configureInterface('eth0', new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  server.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  const stack = server.getTcpStack();
  stack.listen(7001, { onAccept: (socket) => { socket.onData((data) => { socket.write(String(data).toUpperCase()); }); } });
  stack.listen(7002, { onAccept: (socket) => { socket.write('220 hello\nsecond\nlast'); socket.close(); } });
  stack.listen(7003, { onAccept: (socket) => { socket.write('partial'); } });
  server.udpBind(7004, ({ sourceIP, udp }: UdpDelivery) => {
    const text = new TextDecoder().decode(udp.payload as Uint8Array).toUpperCase();
    server.sendUdpDatagram(sourceIP as IPAddress, udp.sourcePort, 7004, new TextEncoder().encode(text), text.length);
  });
});

const quoted = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

async function bash(line: string): Promise<string> {
  const session = client.openShellSession({ user: 'user' });
  const answer = await client.executeCommandInSession(`bash -c ${quoted(line)}; echo "[$?]"`, session);
  client.closeShellSession(session);
  return answer;
}

const withoutNameServer = (output: string): string => output.replace(/(\.invalid): Name or service not known/, '$1: Temporary failure in name resolution');

describe('every recorded line answers as bash 5.2.21', () => {
  it.each(corpus.map(({ line, output, status }) => [line, `${withoutNameServer(output)}[${status}]`] as const))('%s', async (line, expected) => {
    expect(await bash(line)).toBe(expected);
  });
});

describe('the connection of the shell is a connection of the machine', () => {
  const segments = (): TcpSegment[] => {
    const seen: TcpSegment[] = [];
    const port = client.getPorts()[0];
    const send = port.sendFrame.bind(port);
    port.sendFrame = (frame: EthernetFrame) => {
      const packet = frame.payload as IPv4Packet;
      if (packet?.type === 'ipv4' && (packet.payload as TcpSegment).type === 'tcp') seen.push(packet.payload as TcpSegment);
      return send(frame);
    };
    return seen;
  };

  it('puts the handshake and the text on the wire', async () => {
    const seen = segments();
    await bash('exec 3<>/dev/tcp/10.0.0.2/7001; echo hi >&3; read l <&3');
    expect(seen.some((segment) => segment.flags.syn && segment.destinationPort === 7001)).toBe(true);
    expect(seen.some((segment) => segment.flags.fin)).toBe(true);
  });

  it('shows the socket at its descriptor, in /proc and in ss, until the shell closes it', async () => {
    const answer = await bash('exec 7<>/dev/tcp/10.0.0.2/7003; readlink /proc/$$/fd/7 | cut -d: -f1; ss -Htnp | grep -o "fd=[0-9]*"; exec 7>&-; ls /proc/$$/fd | xargs; ss -Htnp | grep -c users');
    expect(answer).toBe('socket\nfd=7\n0 1 2\n0\n[1]');
  });

  it('follows a dup, and closes only when the last descriptor goes', async () => {
    const answer = await bash('exec 4<>/dev/tcp/10.0.0.2/7003 5<&4; readlink /proc/$$/fd/4 /proc/$$/fd/5 | uniq | wc -l; exec 4>&-; ss -Htn | cut -d" " -f1; exec 5>&-; ss -Htn state established | wc -l');
    expect(answer).toBe('1\nESTAB\n0\n[0]');
  });

  it('keeps a connection between two typed lines and closes it with the terminal', async () => {
    const session = client.openShellSession({ user: 'user' });
    await client.executeCommandInSession('exec 3<>/dev/tcp/10.0.0.2/7001', session);
    await client.executeCommandInSession('echo typed >&3', session);
    expect(await client.executeCommandInSession('read -r l <&3; echo "$l"', session)).toBe('TYPED');
    client.closeShellSession(session);
    expect(await client.executeCommand('ss -Htn state established | wc -l')).toBe('0');
  });

  it('resolves the name through the resolver of the machine', async () => {
    await client.executeCommand('echo "10.0.0.2 peer.lab" | sudo tee -a /etc/hosts');
    expect(await bash('head -1 </dev/tcp/peer.lab/7002')).toBe('220 hello\n[0]');
  });

  it('Ctrl-C ends a read that waits', async () => {
    const session = client.openShellSession({ user: 'user' });
    const waiting = client.executeCommandInSession('read -r l </dev/tcp/10.0.0.2/7003', session);
    await new Promise((resolve) => setTimeout(resolve, 20));
    client.interruptForeground(session);
    await waiting;
    expect(await client.executeCommandInSession('echo $?', session)).toBe('130');
  });

  it('dash has no such path', async () => {
    const session = client.openShellSession({ user: 'user' });
    expect(await client.executeCommandInSession("sh -c ': </dev/tcp/10.0.0.2/7002'", session))
      .toBe('sh: 1: cannot open /dev/tcp/10.0.0.2/7002: No such file');
  });
});

describe('the wrappers hand their standard input to the command', () => {
  it.each([
    ['echo a | env cat', 'a'], ['echo b | nice cat', 'b'], ['echo d | stdbuf -o0 cat', 'd'], ['echo e | timeout 1 env cat', 'e'],
    ['printf "a b" | nice -n 5 tr a-z A-Z', 'A B'], ['echo f | timeout 5 wc -c', '2'], ['timeout 1 cat <<< hi', 'hi'],
    ['nice printf "%s|" "a b" c', 'a b|c|'],
  ])('%s', async (line, expected) => {
    expect((await bash(line)).replace(/\n?\[0\]$/, '')).toBe(expected);
  });
});
