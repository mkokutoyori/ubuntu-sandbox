/**
 * Which dates a change moves, in the directory and in the inode.
 *
 * Every line was measured on a real Linux 6 file system with stat(1): a write,
 * a truncation or a name added or removed moves mtime AND ctime; a link, an
 * unlink, a rename or a chmod moves the ctime of the inode alone.
 *
 * Before, a write and a change of name moved mtime only, so `find -cnewer` and
 * an NFS client, which reads ctime, saw nothing. Discriminated against the parent
 * commit: 14 of the 18 cases fall. The 4 that pass either way are the
 * directory left alone by a write or a chmod of its file, `touch` of a file (it
 * already went through setTimes) and `chmod`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S1', 0, 0);
  await run('mkdir -p /tmp/d/k; cd /tmp; echo 1 > d/a; echo 2 > d/b; touch d/n; ln d/a d/h');
});

describe('mtime and ctime', () => {
  it.each([
    ['d', 'touch d/new', 'mtime ctime'], ['d', 'rm d/n', 'mtime ctime'], ['d', 'mkdir d/m', 'mtime ctime'], ['d', 'rmdir d/k', 'mtime ctime'],
    ['d', 'ln -s q d/l', 'mtime ctime'], ['d', 'mv d/b d/e', 'mtime ctime'], ['d', 'echo x > d/a', ''], ['d', 'chmod 600 d/a', ''],
    ['d/a', 'ln d/a d/g', 'ctime'], ['d/a', 'rm d/h', 'ctime'], ['d/a', 'echo x > d/a', 'mtime ctime'], ['d/a', 'echo x >> d/a', 'mtime ctime'],
    ['d/a', ': > d/a', 'mtime ctime'], ['d/a', 'touch d/a', 'mtime ctime'], ['d/a', 'chmod 600 d/a', 'ctime'], ['d/a', 'truncate -s 9 d/a', 'mtime ctime'],
  ])('%s after %s: %s', async (watched, action, moved) => {
    const dates = async (): Promise<string[]> => (await run(`stat -c '%Y %Z' ${watched}`)).split(' ');
    const before = await dates();
    await run('sleep 2');
    await run(action);
    const after = await dates();
    expect(['mtime', 'ctime'].filter((_, index) => before[index] !== after[index]).join(' ')).toBe(moved);
  });

  it.each([['a', 'b'], ['k', 'j']])('a rename of %s moves the ctime of what it renames', async (from, to) => {
    const before = await run(`stat -c '%Y %Z' d/${from}`);
    await run(`sleep 2; mv d/${from} d/${to}`);
    const [mtime, ctime] = (await run(`stat -c '%Y %Z' d/${to}`)).split(' ');
    expect(mtime).toBe(before.split(' ')[0]);
    expect(Number(ctime)).toBeGreaterThan(Number(before.split(' ')[1]));
  });
});
