/**
 * The variables and the options of a program left looping in the background stay
 * in that program.
 *
 * Measured on the parent tree: `bash -c 'while true; do sleep 1; done' &` gave
 * its SHELLOPTS back to the shell that typed it, whose `$-` went from himBHs to
 * hiBs (no job control, no history expansion), so no job was announced any more,
 * and a variable set by the child appeared in the parent. Real bash forks: the
 * child cannot write in the parent.
 *
 * DISCRIMINATION: on the parent tree the first three cases fall. The last one,
 * a child that ends, passes either way: it is the witness.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';

let host: LinuxServer;
let shell: LinuxShellSession;
const run = async (line: string): Promise<string> => (await host.executeCommandInSession(line, shell)).replace(/\n$/, '');

beforeEach(() => {
  host = new LinuxServer('linux-server', 'S', 0, 0);
  shell = host.openShellSession({ user: 'root' });
});

describe('a loop left in the background', () => {
  it('keeps its options for itself', async () => {
    const before = await run('echo $-');
    await run("bash -c 'while true; do sleep 1; done' &");
    expect(await run('echo $-')).toBe(before);
  });

  it('keeps its variables for itself', async () => {
    await run('X=parent; cd /tmp');
    await run("bash -c 'X=child; Y=child; cd /var; while true; do sleep 1; done' &");
    expect(await run('echo "$X ${Y-unset} $PWD"')).toBe('parent unset /tmp');
  });

  it('is announced when a trap ends it', async () => {
    await run("bash -c 'trap \"exit 0\" TERM; while true; do sleep 1; done' &");
    await run('kill $!');
    expect(await run('true')).toMatch(/^\[1\]\+ {2}Done +bash -c /);
  });

  it('that ends leaves the options alone', async () => {
    const before = await run('echo $-');
    await run("bash -c 'X=child; sleep 1' &");
    await run('sleep 2');
    expect(await run('echo "$- ${X-unset}"')).toBe(`${before} unset`);
  });
});
