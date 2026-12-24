/**
 * `wait` after a job that talks to the network, on the same line.
 *
 * Authority: bash 5.2.21 (builtins/wait.def, jobs.c wait_for_background_pids),
 * typed on a real Linux: `ping -c 2 127.0.0.1 & wait $!; echo $?`.
 *
 * Before, `wait` came back at once with 0, the output of the job was lost and
 * the file it wrote was still empty. DISCRIMINATION: 5 of the 7 cases fall
 * without the change; the job that has already failed and the job waited for on
 * the next line pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => { server = new LinuxServer('linux-server', 'S1', 0, 0); });

describe('wait and a job on the network', () => {
  it('shows what the job wrote, its end, then the next command', async () => {
    const lines = (await run('ping -c 2 127.0.0.1 & wait; echo end')).split('\n');
    expect(lines[0]).toMatch(/^\[1\] \d+$/);
    expect(lines[1]).toBe('PING 127.0.0.1 (127.0.0.1) 56(84) bytes of data.');
    expect(lines.slice(-2)).toEqual(['[1]+  Done                    ping -c 2 127.0.0.1', 'end']);
  });

  it('answers the status of the job', async () => {
    expect((await run('timeout 2 ping 127.0.0.1 & wait $!; echo rc=$?')).split('\n').pop()).toBe('rc=124');
  });

  it('answers the status of the job named by its number', async () => {
    expect((await run('timeout 2 ping 127.0.0.1 & wait %1; echo rc=$?')).split('\n').pop()).toBe('rc=124');
  });

  it('the file of the job is complete', async () => {
    expect(await run('ping -c 2 127.0.0.1 > /tmp/p & wait; grep -c "2 received" /tmp/p')).toMatch(/\n1$/);
  });

  it('holds in a script', async () => {
    await run("printf 'ping -c 2 127.0.0.1 > /tmp/p &\\nwait\\ngrep -c \"2 received\" /tmp/p\\n' > /tmp/s.sh");
    expect(await run('bash /tmp/s.sh')).toBe('1');
  });

  it('a job that failed at once keeps its status', async () => {
    expect((await run('ping -c 1 10.9.9.9 & wait $!; echo rc=$?')).split('\n').pop()).toBe('rc=2');
  });

  it('WITNESS: a job waited for on the next line', async () => {
    await run('ping -c 2 127.0.0.1 > /tmp/p &');
    await run('wait');
    expect(await run('grep -c "2 received" /tmp/p')).toBe('1');
  });
});
