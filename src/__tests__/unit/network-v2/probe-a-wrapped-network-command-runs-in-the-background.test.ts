/**
 * `timeout`, `nice`, `ionice`, `stdbuf`, `env`, `nohup` and `sudo` in front of a
 * program that uses the network, in the background and in the foreground.
 *
 * Authority: bash 5.2.21 jobs (the wrapper execs its program: coreutils 8.32
 * nice.c, stdbuf.c, env.c, nohup.c, timeout.c), typed on a real Linux.
 *
 * Before, the job answered `bash: tcpdump: command not found` and `Exit 127`
 * while the capture really ran; `nice ping` alone in the foreground was
 * refused too. Against the parent commit 14 of the 17 cases
 * fall; `tcpdump &`, the redirected capture and `ping` alone pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => { server = new LinuxServer('linux-server', 'S1', 0, 0); });

describe('a capture behind a wrapper', () => {
  it.each([
    'tcpdump -i lo -n -c 1', 'timeout 9 tcpdump -i lo -n -c 1', 'nice tcpdump -i lo -n -c 1', 'nice -n 5 timeout 9 tcpdump -i lo -n -c 1',
    'ionice -c 3 tcpdump -i lo -n -c 1', 'stdbuf -oL tcpdump -i lo -n -c 1', 'env A=1 tcpdump -i lo -n -c 1', 'sudo timeout 9 tcpdump -i lo -n -c 1',
  ])('%s & shows each line once and ends with Done', async (command) => {
    const out = await run(`${command} & sleep 1; ping -c 1 127.0.0.1 > /dev/null; wait`);
    expect(out).not.toContain('command not found');
    for (const line of ['listening on lo', '127.0.0.1 > 127.0.0.1: ICMP echo request', '1 packet captured']) {
      expect(out.split(line)).toHaveLength(2);
    }
    expect(out).toContain(`[1]+  Done                    ${command}`);
  });

  it('writes where the job sends it', async () => {
    await run('timeout 9 tcpdump -i lo -n -c 1 > /tmp/o 2> /tmp/e & sleep 1; ping -c 1 127.0.0.1 > /dev/null; wait');
    expect(await run('cat /tmp/o')).toMatch(/^[\d:.]+ IP 127\.0\.0\.1 > 127\.0\.0\.1: ICMP echo request, id \d+, seq 1, length 64$/);
    expect(await run('grep -c "1 packet captured" /tmp/e')).toBe('1');
  });

  it('nohup keeps its output in nohup.out', async () => {
    const shown = await run('cd /tmp; nohup tcpdump -i lo -n -c 1 & sleep 1; ping -c 1 127.0.0.1 > /dev/null; wait');
    expect(shown).toContain("nohup: ignoring input and appending output to 'nohup.out'");
    expect(shown).not.toContain('ICMP echo request');
    const kept = await run('cat /tmp/nohup.out');
    expect(kept).toContain('ICMP echo request');
    expect(kept).toContain('1 packet captured');
    expect(await run('stat -c %a /tmp/nohup.out')).toBe('600');
    await run('nohup ping -c 1 127.0.0.1 &');
    expect(await run('wait; tail -3 /tmp/nohup.out')).toContain('1 packets transmitted, 1 received');
  });
});

describe('ping behind a wrapper', () => {
  it.each(['ping', 'timeout 9 ping', 'nice ping', 'stdbuf -oL ping', 'env ping', 'nice timeout 9 ping'])('%s answers', async (command) => {
    expect(await run(`${command} -c 1 127.0.0.1`)).toContain('1 packets transmitted, 1 received');
    const [announce] = (await run(`${command} -c 1 127.0.0.1 &`)).split('\n');
    expect(announce).toMatch(/^\[1\] \d+$/);
    const later = await run('wait; jobs');
    expect(later).not.toContain('command not found');
    expect(later).not.toContain('127  ');
  });

  it('WITNESS: a program that does not exist is still not found', async () => {
    expect(await run('nice nosuch')).toContain("nice: ‘nosuch’: No such file or directory");
    expect(await run('timeout 2 nosuch')).toContain("timeout: failed to run command ‘nosuch’: No such file or directory");
  });
});
