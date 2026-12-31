/*
 * Probe — rsyslog waits for the connection it opens, as the C program does, instead of giving up when the first SYN is not answered at once.
 * Source: librelp src/tcp.c relpTcpConnect() connects without blocking, then polls for conn.timeout seconds (relpclt.c: 10 by default, 0 keeps
 * the default, a negative value is refused) before RELP_RET_TIMED_OUT (10015); rsyslog v8.2610.0 runtime/nsd_ptcp.c Connect(), used by omfwd,
 * and plugins/ommail/ommail.c serverConnect() block in connect(), so they wait for the kernel's own SYN retransmissions (tcp_syn_retries).
 * Measured before the fix (tree e420b5d4c): 8 of the 10 cases fall. The connection was closed as soon as it was not established in the same
 * instant, the action was suspended for 30 seconds, and conn.timeout was read and never used. A topology that is opened sends its
 * first SYN before the network is up: the message then arrived 30 seconds late.
 * An ARP that is never answered ends the attempt after three requests one second apart with EHOSTUNREACH: Linux v5.15 net/ipv4/arp.c
 * (MCAST_PROBES 3, RETRANS_TIME 1 s, arp_error_report()), route.c ipv4_link_failure() (ICMP host unreachable to itself) and tcp_ipv4.c
 * tcp_v4_err() in SYN-SENT. That case also counts the attempts: two for one message. The queue must not commit the batch of a message that
 * is still waiting (seen while writing the fix: four attempts, two of them in parallel).
 * Pass either way: the WITNESS (nothing is lost, both protocols file the message, which proves the lab) and the refusal answered at once
 * (non-regression: a RST must not be waited for).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let clock: VirtualTimeScheduler;
let sender: LinuxServer;
let collector: LinuxServer;

const on = async (machine: LinuxServer, command: string): Promise<string> => String(await machine.executeCommand(command));
const REFUSALS = "grep -o 'cannot connect to .*\\|could not connect to remote server.*' /var/log/syslog | sed 's/ \\[v8.*//'";
const filed = (): Promise<string> => on(collector, "grep -c 'oven: hot' /var/log/syslog");
const refusals = (): Promise<string> => on(sender, REFUSALS);

async function pass(milliseconds: number): Promise<void> {
  for (let elapsed = 0; elapsed < milliseconds; elapsed += 500) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
}

async function configure(machine: LinuxServer, lines: string): Promise<void> {
  await on(machine, `cat > /etc/rsyslog.d/90-probe.conf <<'F'\n${lines}\nF`);
  await on(machine, 'systemctl restart rsyslog');
}

async function forwardTheOven(action: string, load = ''): Promise<void> {
  await configure(sender, `${load}\nif $programname == "oven" then {\n${action}\n}`);
}

const silence = (port: number): Promise<string> => on(collector, `iptables -A INPUT -p tcp --dport ${port} -j DROP`);
const answerAgain = (port: number): Promise<string> => on(collector, `iptables -D INPUT -p tcp --dport ${port} -j DROP`);

async function logWhileTheFirstSynIsLost(port: number): Promise<void> {
  await silence(port);
  await on(sender, 'logger -t oven hot');
  await pass(500);
  expect(await refusals()).toBe('');
  await answerAgain(port);
  await pass(2500);
}

const omfwd = (extra = ''): string => `action(type="omfwd" target="10.0.0.2" port="514" protocol="tcp"${extra})`;
const omrelp = (extra = ''): string => `action(type="omrelp" target="10.0.0.2" port="2514"${extra})`;
const OWN_QUEUE = ' queue.type="LinkedList"';

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  sender = new LinuxServer('linux-server', 'SENDER');
  collector = new LinuxServer('linux-server', 'COLLECTOR');
  new Cable('c').connect(sender.getPorts()[0], collector.getPorts()[0]);
  for (const [machine, address] of [[sender, '10.0.0.1'], [collector, '10.0.0.2']] as const) {
    machine.powerOn();
    await on(machine, `ip addr add ${address}/24 dev eth0`);
    await on(machine, 'ip link set eth0 up');
    await on(machine, 'apt-get install -y rsyslog-relp');
  }
  await configure(collector, 'module(load="imtcp")\ninput(type="imtcp" port="514")\nmodule(load="imrelp")\ninput(type="imrelp" port="2514")');
  await pass(1000);
});

describe('the first SYN is lost, the one the kernel sends a second later is answered', () => {
  it('WITNESS: with nothing lost, omfwd and omrelp file the message at once', async () => {
    await forwardTheOven(`${omfwd()}\n${omrelp()}`, 'module(load="omrelp")');
    await on(sender, 'logger -t oven hot');
    await pass(500);
    expect([await filed(), await refusals()]).toEqual(['2', '']);
  });

  it('omfwd files the message', async () => {
    await forwardTheOven(omfwd());
    await logWhileTheFirstSynIsLost(514);
    expect([await filed(), await refusals()]).toEqual(['1', '']);
  });

  it('omrelp files the message', async () => {
    await forwardTheOven(omrelp(), 'module(load="omrelp")');
    await logWhileTheFirstSynIsLost(2514);
    expect([await filed(), await refusals()]).toEqual(['1', '']);
  });

  it('ommail delivers its mail', async () => {
    await on(collector, 'postconf -e inet_interfaces=all');
    await on(collector, 'systemctl restart postfix');
    await forwardTheOven('action(type="ommail" server="10.0.0.2" port="25" mailfrom="oven@sender" mailto="root@localhost")', 'module(load="ommail")');
    await logWhileTheFirstSynIsLost(25);
    expect(await on(collector, "grep -c '^X-Mailer: rsyslog-ommail' /var/mail/root")).toBe('1');
  });
});

describe('nothing ever answers', () => {
  it.each([['ten seconds by default', '', 9000], ['conn.timeout seconds when it is set', ' conn.timeout="3"', 2000]] as const)('omrelp gives up after %s', async (_name, setting, before) => {
    await silence(2514);
    await forwardTheOven(omrelp(OWN_QUEUE + setting), 'module(load="omrelp")');
    await on(sender, 'logger -t oven hot');
    await pass(before);
    expect(await refusals()).toBe('');
    await pass(2000);
    expect(await refusals()).toContain('could not connect to remote server, librelp error 10015');
  });

  it('a negative conn.timeout is refused with the action, as relpCltSetConnTimeout() refuses it', async () => {
    await silence(2514);
    await forwardTheOven(omrelp(`${OWN_QUEUE} conn.timeout="-1"`), 'module(load="omrelp")');
    await on(sender, 'logger -t oven hot');
    await pass(12_000);
    expect(await refusals()).toBe('');
    expect(await on(sender, 'rsyslogd -N1 2>&1')).toContain('error during parsing file /etc/rsyslog.d/90-probe.conf');
  });

  it('omfwd waits as long as the kernel sends the SYN again, and says how long it took', async () => {
    await silence(514);
    await forwardTheOven(omfwd(OWN_QUEUE));
    await on(sender, 'logger -t oven hot');
    await pass(60_000);
    expect(await refusals()).toBe('');
    await pass(120_000);
    const [, seconds] = /^cannot connect to 10\.0\.0\.2:514 \(took (\d+)\.\d\d seconds\): Connection timed out/.exec(await refusals()) ?? [];
    expect(Number(seconds)).toBeGreaterThan(100);
  });
});

it('a neighbour that is switched off is given up after the three ARP requests of the kernel, twice for one message as for a refusal', async () => {
  await on(sender, 'ip neigh flush all');
  await on(collector, 'sysctl -w net.ipv4.conf.eth0.arp_ignore=8');
  await forwardTheOven(omfwd(OWN_QUEUE));
  await on(sender, 'logger -t oven hot');
  await pass(2000);
  expect(await refusals()).toBe('');
  await pass(26_000);
  const attempts = (await refusals()).split('\n');
  expect(attempts).toHaveLength(2);
  for (const attempt of attempts) expect(attempt).toMatch(/^cannot connect to 10\.0\.0\.2:514 \(took 3\.\d\d seconds\): No route to host/);
});

it('a refusal is still answered at once', async () => {
  await on(collector, 'systemctl stop rsyslog');
  await forwardTheOven(omfwd());
  await on(sender, 'logger -t oven hot');
  expect(await refusals()).toContain('cannot connect to 10.0.0.2:514 (took 0.00 seconds): Connection refused');
});
