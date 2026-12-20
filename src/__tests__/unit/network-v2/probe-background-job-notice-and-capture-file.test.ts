/**
 * Job notices and the capture file of a backgrounded tcpdump, measured while writing chapter 8 of the Syslog book.
 *
 * Authorities: bash 5.1 `jobs.c` (`print_pipeline` pads the status to LONGEST_SIGNAL_DESC = 24 columns, prints " &" only while the
 * job RUNS, and `notify_and_cleanup` runs before the next prompt, after the output of the command just typed; `pretty_print_job`
 * marks the job notified, so `jobs` does not print it again), bash 5.1 `print_cmd.c` (the job text is the printed command,
 * redirections included), and tcpdump 4.99.1 `tcpdump.c` (the banner goes to stderr before the loop, the packets to stdout,
 * flushed when the loop ends, then `info(1)` writes the counters to stderr).
 *
 * `wait_for_background_pids` ends with `mark_dead_jobs_as_notified (1)` and `wait_for_job` sets J_NOTIFIED: a job that `wait`
 * collected is never announced.
 *
 * What fell: the Done notice was padded to 20 columns and came BEFORE the output of the next command; a `jobs` typed once the job
 * had ended printed the notice and then the same job again with a trailing " &"; the interpreter's own `wait` emptied its table
 * without telling the job table, so every `sleep 0 & wait` of a loop was announced at the next prompt; a backgrounded tcpdump whose
 * stdout was a file never wrote its packets there; `2>&1` and `&>` lost them too, and the job text dropped the redirections.
 * Measured with `git stash` of the sources: 7 of the 11 cases fall. Four pass either way: a notice already drained by another command
 * was not listed again (non-regression of the notified mark), a `wait` typed on the line of its job already removed it (non-regression
 * of the executor's own wait), the Running line of `jobs` (already 24 columns, the witness that the padding was only wrong in the
 * notice) and `fg` of a capture left on the terminal (the witness that the capture itself, the datagram and the filter work in this
 * lab).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxCommandExecutor } from '@/network/devices/linux/LinuxCommandExecutor';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

describe('the notice of a finished job', () => {
  let exec: LinuxCommandExecutor;
  beforeEach(() => { exec = new LinuxCommandExecutor(true); });

  it('comes after the output of the next command, padded to 24 columns', () => {
    exec.execute('sleep 5 &');
    exec.advanceTime(5_000);
    expect(exec.execute('echo after')).toBe('after\n[1]+  Done                    sleep 5');
  });

  it('is printed once: jobs does not repeat a notified job', () => {
    exec.execute('sleep 5 &');
    exec.advanceTime(5_000);
    exec.execute('true');
    expect(exec.execute('jobs')).toBe('');
  });

  it('read by jobs itself has no trailing " &"', () => {
    exec.execute('sleep 5 &');
    exec.advanceTime(5_000);
    expect(exec.execute('jobs')).toBe('[1]+  Done                    sleep 5');
  });

  it('is never printed for a job that wait collected', () => {
    exec.execute('sleep 5 & wait');
    expect(exec.execute('echo after')).toBe('after');
  });

  it('is never printed for the jobs a loop waited for', () => {
    exec.execute('for i in 1 2 3; do sleep 0 & wait; done > /dev/null');
    expect(exec.execute('echo after')).toBe('after');
  });

  it('WITNESS: a running job is listed with its " &" on 24 columns', () => {
    exec.execute('sleep 60 &');
    expect(exec.execute('jobs')).toBe('[1]+  Running                 sleep 60 &');
  });
});

describe('a backgrounded tcpdump', () => {
  let sender: LinuxServer;
  let collector: LinuxServer;

  beforeEach(() => {
    const sw = new GenericSwitch('switch-generic', 'SW', 8, 0, 0);
    sender = new LinuxServer('linux-server', 'SENDER', 0, 0);
    collector = new LinuxServer('linux-server', 'COLLECTOR', 0, 0);
    [sender, collector].forEach((device, i) => { new Cable(`c${i}`).connect(device.getPorts()[0], sw.getPorts()[i]); });
    sender.getPorts()[0].configureIP(new IPAddress('192.168.100.10'), new SubnetMask('255.255.255.0'));
    collector.getPorts()[0].configureIP(new IPAddress('192.168.100.50'), new SubnetMask('255.255.255.0'));
    [sender, collector, sw].forEach((device) => device.powerOn());
  });

  async function captureOneDatagram(redirection: string): Promise<string> {
    await collector.executeCommand(`tcpdump -n -c 1 -i eth0 udp port 514 ${redirection} &`);
    await sender.executeCommand('logger -n 192.168.100.50 -P 514 hello');
    await new Promise((resolve) => setTimeout(resolve, 50));
    return collector.executeCommand('jobs');
  }

  const packetLine = /^\d{2}:\d{2}:\d{2}\.\d{6} IP 192\.168\.100\.10\.\d+ > 192\.168\.100\.50\.514: SYSLOG user\.notice, length: \d+$/;
  const banner = [
    'tcpdump: verbose output suppressed, use -v[v]... for full protocol decode',
    'listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes',
  ];
  const counters = ['1 packet captured', '1 packet received by filter', '0 packets dropped by kernel'];

  it('> file receives the packet line', async () => {
    await captureOneDatagram('> /tmp/capture.txt');
    const lines = (await collector.executeCommand('cat /tmp/capture.txt')).split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(packetLine);
  });

  it('> file 2>&1 receives the banner, the packet and the counters in the order tcpdump writes them', async () => {
    await captureOneDatagram('> /tmp/capture.txt 2>&1');
    const lines = (await collector.executeCommand('cat /tmp/capture.txt')).split('\n');
    expect(lines.slice(0, 2)).toEqual(banner);
    expect(lines[2]).toMatch(packetLine);
    expect(lines.slice(3)).toEqual(counters);
  });

  it('&> file does the same', async () => {
    await captureOneDatagram('&> /tmp/capture.txt');
    const lines = (await collector.executeCommand('cat /tmp/capture.txt')).split('\n');
    expect(lines.slice(0, 2)).toEqual(banner);
    expect(lines[2]).toMatch(packetLine);
    expect(lines.slice(3)).toEqual(counters);
  });

  it('keeps its redirections in the job text', async () => {
    expect(await captureOneDatagram('> /tmp/capture.txt 2>&1')).toBe('[1]+  Done                    tcpdump -n -c 1 -i eth0 udp port 514 > /tmp/capture.txt 2>&1');
  });

  it('WITNESS: left on the terminal, fg gives the packet line', async () => {
    await collector.executeCommand('tcpdump -n -c 1 -i eth0 udp port 514 2>/dev/null &');
    await sender.executeCommand('logger -n 192.168.100.50 -P 514 hello');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const lines = (await collector.executeCommand('fg')).split('\n');
    expect(lines.some((line) => packetLine.test(line))).toBe(true);
  });
});
