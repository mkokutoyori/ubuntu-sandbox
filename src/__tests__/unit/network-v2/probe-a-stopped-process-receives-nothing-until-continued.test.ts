/**
 * Probe — a stopped process reads nothing, its signals wait, and an orphaned FIN-WAIT-2 connection ends.
 *
 * Authority: Linux v5.15 — signal(7) semantics of the stopped state, net/ipv4/tcp_input.c (tcp_rcv_state_process, TCP_FIN_WAIT1),
 * net/ipv4/tcp.c (__tcp_close: unread data sends a reset), net/ipv4/tcp_timer.c (tcp_keepalive_timer), include/net/tcp.h
 * (tcp_fin_time), net/ipv4/sysctl_net_ipv4.c (tcp_fin_timeout); bash 5.2.21 jobs.c (kill_pid); systemd v249 process-util.c
 * (kill_and_sigcont).
 *
 * Measured on the parent commit: a stopped rsyslogd went on writing, `kill -TERM` ended a stopped process at once, and a
 * connection the collector had closed stayed in FIN-WAIT-2 for ever: 8 of the 12 cases fall. Four pass either way, because the
 * final state is the same whether the process waited or not: "reads them once continued", "ends in order when systemd stops the
 * unit", SIGKILL and `kill %1`. They keep the resumption from losing or reordering anything.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let web: LinuxServer;
let logs: LinuxServer;
let clock: VirtualTimeScheduler;

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  logs = new LinuxServer('linux-server', 'logs');
  web = new LinuxServer('linux-server', 'web');
  [logs, web].forEach((server, index) => {
    server.getPort('eth0')!.configureIP(new IPAddress(`10.0.0.${index + 1}`), new SubnetMask('255.255.255.0'));
    new Cable(`c${index}`).connect(server.getPort('eth0')!, sw.getPorts()[index]);
  });
  await logs.executeCommand('cat > /etc/rsyslog.d/10-remote.conf <<\'EOF\'\nmodule(load="imtcp")\ninput(type="imtcp" port="1514")\nif $inputname == "imtcp" then action(type="omfile" file="/var/log/remote.log")\nEOF');
  await web.executeCommand('echo \'*.* action(type="omfwd" target="10.0.0.1" port="1514" protocol="tcp" action.resumeRetryCount="-1")\' > /etc/rsyslog.d/90-forward.conf');
  for (const server of [logs, web]) await server.executeCommand('systemctl restart rsyslog');
  await web.executeCommand('logger -t app first');
  clock.advance(1000);
});

const received = (): Promise<string> => logs.executeCommand("grep -o 'app: .*' /var/log/remote.log");
const connection = async (server: LinuxServer): Promise<string> => (await server.executeCommand('ss -tn')).split('\n').find((line) => line.includes(':1514')) ?? '';

describe('a stopped rsyslogd', () => {
  it('leaves the messages in the receive buffer of its connection, acknowledged by the kernel', async () => {
    await logs.executeCommand('systemctl kill -s STOP rsyslog');
    await web.executeCommand('logger -t app second');
    clock.advance(1000);
    expect(await received()).toBe('app: first');
    expect(await connection(web)).toMatch(/^ESTAB +0 +0 /);
    expect(await connection(logs)).toMatch(/^ESTAB +[1-9]\d* +0 /);
  });

  it('reads them once continued, in order', async () => {
    await logs.executeCommand('systemctl kill -s STOP rsyslog');
    for (const text of ['second', 'third']) await web.executeCommand(`logger -t app ${text}`);
    await logs.executeCommand('systemctl kill -s CONT rsyslog');
    clock.advance(1000);
    expect((await received()).split('\n')).toEqual(['app: first', 'app: second', 'app: third']);
    expect(await connection(logs)).toMatch(/^ESTAB +0 +0 /);
  });

  it('loses them when it is killed, and the sender is told by a reset', async () => {
    await logs.executeCommand('systemctl kill -s STOP rsyslog');
    await web.executeCommand('logger -t app second');
    await logs.executeCommand('systemctl kill -s KILL rsyslog');
    clock.advance(2000);
    expect(await logs.executeCommand('systemctl is-active rsyslog')).toBe('active');
    expect(await received()).toBe('app: first');
    expect(await connection(web)).toBe('');
  });

  it('keeps the local messages waiting too', async () => {
    await logs.executeCommand('systemctl kill -s STOP rsyslog');
    await logs.executeCommand('logger -t local waiting');
    clock.advance(1000);
    expect(await logs.executeCommand("grep -c 'local: waiting' /var/log/syslog")).toBe('0');
    await logs.executeCommand('systemctl kill -s CONT rsyslog');
    expect(await logs.executeCommand("grep -c 'local: waiting' /var/log/syslog")).toBe('1');
  });

  it('ends in order when systemd stops the unit, since systemd continues it', async () => {
    await logs.executeCommand('systemctl kill -s STOP rsyslog');
    await web.executeCommand('logger -t app second');
    await logs.executeCommand('systemctl stop rsyslog');
    expect(await logs.executeCommand('systemctl is-active rsyslog')).toBe('inactive');
    expect(await received()).toBe('app: first\napp: second');
  });
});

describe('signals sent to a stopped process', () => {
  const started = async (): Promise<string> => (await web.executeCommand('sleep 500 & echo $!')).trim().split('\n').pop()!;
  const state = (pid: string): Promise<string> => web.executeCommand(`ps -o stat= -p ${pid}`).then((text) => /^([A-Z])\S*$/m.exec(text)?.[1] ?? '');

  it('SIGTERM waits for SIGCONT', async () => {
    const pid = await started();
    await web.executeCommand(`kill -STOP ${pid}`);
    await web.executeCommand(`kill -TERM ${pid}`);
    expect(await state(pid)).toBe('T');
    await web.executeCommand(`kill -CONT ${pid}`);
    expect(await state(pid)).toBe('');
  });

  it('SIGKILL does not wait', async () => {
    const pid = await started();
    await web.executeCommand(`kill -STOP ${pid}`);
    await web.executeCommand(`kill -KILL ${pid}`);
    expect(await state(pid)).toBe('');
  });

  it('kill %1 continues the job it ends', async () => {
    const pid = await started();
    await web.executeCommand(`kill -STOP ${pid}`);
    await web.executeCommand('kill %1');
    expect(await state(pid)).toBe('');
  });
});

describe('tcp_fin_timeout', () => {
  const collectorCloses = (): Promise<string> => logs.executeCommand('systemctl stop rsyslog');

  it('is 60 seconds', async () => {
    expect((await logs.executeCommand('sysctl net.ipv4.tcp_fin_timeout')).trim()).toBe('net.ipv4.tcp_fin_timeout = 60');
  });

  it('ends a connection whose peer never closes', async () => {
    await collectorCloses();
    expect(await connection(logs)).toMatch(/^FIN-WAIT-2 /);
    expect(await connection(web)).toMatch(/^CLOSE-WAIT /);
    clock.advance(59_000);
    expect(await connection(logs)).toMatch(/^FIN-WAIT-2 /);
    clock.advance(2_000);
    expect(await connection(logs)).toBe('');
    expect(await connection(web)).toMatch(/^CLOSE-WAIT /);
  });

  it('decides the delay', async () => {
    await logs.executeCommand('sysctl -w net.ipv4.tcp_fin_timeout=10');
    await collectorCloses();
    clock.advance(9_000);
    expect(await connection(logs)).toMatch(/^FIN-WAIT-2 /);
    clock.advance(2_000);
    expect(await connection(logs)).toBe('');
  });

  it('is counted by ss -o as a time-wait timer', async () => {
    await collectorCloses();
    expect(await logs.executeCommand('ss -tno')).toMatch(/FIN-WAIT-2.*:1514 .*timer:\(timewait,/);
  });
});
