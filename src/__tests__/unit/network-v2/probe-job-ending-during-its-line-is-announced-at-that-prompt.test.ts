/**
 * A background job that ends while the command line that started it is still running, measured on the DNS book (group K, f1/f2:
 * a tcpdump started with `&` and stopped by `pkill` on the same line was announced at the end of the NEXT line, as `[1]-`).
 *
 * Authority: bash 5.1 `jobs.c`. The SIGCHLD handler calls `waitchld`, which marks the job dead as soon as the child exits, and
 * `notify_and_cleanup` runs before the next prompt is printed (`reader_loop` → `parse_command`), so a job that died during the line
 * is announced right after that line's output, still as the current job `+`, and the next line does not announce it again.
 *
 * A job that ends at the very instant it starts (`echo x > f &`, `sleep 0 &`) races the prompt in bash: the shell usually prints
 * the prompt before the child is reaped, so the notice comes after the next command. The simulator decides that race the same way
 * every time, whatever the machine's clock: only a job that lasted some time, or that a signal killed, is announced at the prompt of
 * its own line.
 *
 * Measured with `git stash` of the sources: 3 of the 6 cases fall (the sleep ending before the foreground one, the same job not
 * announced twice, the tcpdump killed by pkill). Three pass either way: a job still running at the end of the line is not announced
 * (witness that the line-end check reads the clock, not the mere end of the line), a job ending at the instant it starts is announced
 * after the next command (non-regression of the race outcome that linux-job-control and scenario2 rely on), and a job ending between
 * two lines is announced after the output of the next one (non-regression of probe-background-job-notice-and-capture-file).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxCommandExecutor } from '@/network/devices/linux/LinuxCommandExecutor';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('a job that ends during its own command line', () => {
  let exec: LinuxCommandExecutor;
  beforeEach(() => { exec = new LinuxCommandExecutor(true); });

  it('is announced right after that line, as the current job', () => {
    expect(exec.execute('sleep 1 & sleep 2')).toMatch(/^\[1\] \d+\n\[1\]\+  Done {20}sleep 1$/);
  });

  it('is not announced again by the next line', () => {
    exec.execute('sleep 1 & sleep 2');
    expect(exec.execute('echo after')).toBe('after');
  });

  it('WITNESS: a job still running at the end of the line is not announced', () => {
    expect(exec.execute('sleep 5 & sleep 1')).toMatch(/^\[1\] \d+$/);
  });

  it('NON-REGRESSION: a job ending the instant it starts is announced after the next command', () => {
    expect(exec.execute('sleep 0 & echo started')).toMatch(/^\[1\] \d+\nstarted$/);
    expect(exec.execute('echo after')).toBe('after\n[1]+  Done                    sleep 0');
  });

  it('NON-REGRESSION: a job ending between two lines is announced after the next one', () => {
    exec.execute('sleep 5 &');
    exec.advanceTime(5_000);
    expect(exec.execute('echo after')).toBe('after\n[1]+  Done                    sleep 5');
  });
});

describe('a capture stopped by pkill on the line that started it', () => {
  it('is announced at the end of that line', async () => {
    const server = new LinuxServer('linux-server', 'NS', 0, 0);
    server.powerOn();
    const first = await server.executeCommand('tcpdump -ni eth0 -w /tmp/dns.pcap port 53 & sleep 1; pkill tcpdump; sleep 1');
    expect(first.split('\n').at(-1)).toBe('[1]+  Done                    tcpdump -ni eth0 -w /tmp/dns.pcap port 53');
    expect(await server.executeCommand('echo after')).toBe('after');
  });
});
