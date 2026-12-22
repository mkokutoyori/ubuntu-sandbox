/*
 * An external command started with `&` lost its output: `ls file > f & wait` left f empty, `ls /nope &` said nothing on
 * the terminal, `ls | cat &` gave cat no input and `nohup ls &` announced a nohup.out it never wrote.
 *
 * Authority: bash 5.2 of the container, `bash --norc -ic 'ls /nope & sleep 0.2; ls /etc/hostname > /tmp/oo & wait; cat /tmp/oo'`;
 * jobs.c only announces `[1] pid` in the interactive shell itself, never in a subshell. The same lines typed in an interactive
 * bash 5.2.21 on a pty give the order kept here: ls complains before it lists, `[1]+  Done` is shown as soon as the shell has
 * waited for a foreground command or for `wait` (before the next command of the line), and the jobs of a subshell are never told.
 *
 * Measured against the commit before (b865a949d, in a worktree): 11 of the 12 cases fall. Passes either way: a silent job
 * only announces itself (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/^\[(\d+)\] \d+$/gm, '[$1] pid');
const MISSING = "ls: cannot access '/nope': No such file or directory";

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
});

describe('on the terminal', () => {
  it('after the announcement', async () => {
    expect(await run('ls /etc/hostname /nope &')).toBe(`[1] pid\n${MISSING}\n/etc/hostname`);
  });
  it('for a command in the middle of the line, before the next one', async () => {
    expect(await run('ls /etc/hostname & wait; echo fin')).toBe('[1] pid\n/etc/hostname\n[1]+  Done                    ls /etc/hostname\nfin');
  });
  it('for a pipeline, whose last stage reads the ones before', async () => {
    expect(await run('ls /etc/hostname | cat &')).toBe('[1] pid\n/etc/hostname');
  });
  it('for a group and a loop', async () => {
    expect(await run('(ls /nope; echo x) &')).toBe(`[1] pid\n${MISSING}\nx`);
    expect(await run('for i in 1 2; do echo $i; done & wait')).toMatch(/^\[2\] pid\n1\n2/);
  });
  it('never tells the end of a job of a subshell, nor lists it', async () => {
    expect(await run('(sleep 0.2 & wait; echo in)')).toBe('in');
    expect(await run('(sleep 100 &); jobs')).toBe('');
    expect(await run('sleep 50 &')).toBe('[1] pid');
  });
  it('once the job has ended, when it lasts', async () => {
    expect(await run('(sleep 3; echo x) &')).toBe('[1] pid');
    expect(await run('sleep 5')).toMatch(/^x\n\[1\]\+ {2}Done/);
  });
  it('witness: a silent job only announces itself', async () => {
    expect(await run('sleep 100 &')).toBe('[1] pid');
  });
});

describe('in a file', () => {
  it.each([
    ['ls /etc/hostname > /tmp/f', '/etc/hostname', 0], ['ls /nope 2> /tmp/f', MISSING, 2],
    ['ls /etc/hostname /nope > /tmp/f 2>&1', `${MISSING}\n/etc/hostname`, 2],
  ])('%s &', async (command, content, status) => {
    expect(await run(`${command} & wait`)).toBe(`[1] pid\n[1]+  ${(status === 0 ? 'Done' : `Exit ${status}`).padEnd(24)}${command}`);
    expect(await run('cat /tmp/f')).toMatch(new RegExp(`^${content.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });
  it('nohup.out', async () => {
    await run('nohup ls /etc/hostname &');
    expect(await run('cat nohup.out')).toMatch(/^\/etc\/hostname/);
  });
});

describe('without a terminal of its own', () => {
  it('a substitution and a subshell announce nothing', async () => {
    expect(await run('x=$(ls /etc/hostname & wait); echo "=$x"')).toBe('=/etc/hostname');
    expect(await run('(ls /etc/hostname & wait)')).toBe('/etc/hostname');
  });
  it('nor does a script', async () => {
    await run("printf 'ls /etc/hostname &\\nwait\\necho fin\\n' > /tmp/s");
    expect(await run('bash /tmp/s')).toBe('/etc/hostname\nfin');
  });
});
