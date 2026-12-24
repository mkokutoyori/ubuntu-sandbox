/*
 * `userdel` removed a user whose programs were still running and answered 1 for a missing one; `visudo -c` did not
 * look at the mode of a file of /etc/sudoers.d, and sudo refused any mode but 0440 where it only refuses a file that
 * others may write.
 *
 * Authority: shadow 4.8.1 src/userdel.c and libmisc/user_busy.c (exit 8, `-f`), sudo 1.9.9 plugins/sudoers/visudo.c
 * and lib/util/secure_path.c.
 *
 * Measured against the commit before (e986026e2, in a worktree): 3 of the 6 cases fall. Pass either way: the idle user, mode
 * 0440 (witnesses) and the file others may write (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash eve; echo eve:Moka-12 | chpasswd');
});

describe('userdel', () => {
  it('leaves a user who still runs a program', async () => {
    await run("sudo -u eve sleep 300 &");
    const pid = (await run('pgrep -u eve sleep')).trim();
    expect(await run('userdel eve; echo $?')).toBe(`userdel: user eve is currently used by process ${pid}\n8`);
    expect(await run('userdel -f eve; id eve')).toMatch(/id: ‘eve’: no such user$/);
  });
  it('answers 6 for nobody at all', async () => {
    expect(await run('userdel zorro; echo $?')).toBe("userdel: user 'zorro' does not exist\n6");
  });
  it('witness: an idle user goes', async () => {
    expect(await run('userdel eve; echo $?')).toBe('0');
  });
});

describe('a file of /etc/sudoers.d', () => {
  const write = (mode: string): Promise<string> => run(`echo 'eve ALL=(root) NOPASSWD: /usr/bin/id' > /etc/sudoers.d/eve; chmod ${mode} /etc/sudoers.d/eve`);
  const asEve = (): Promise<string> => run("su - eve --session-command 'sudo id -un'");
  it('with mode 0644 is read by sudo and reported by visudo', async () => {
    await write('0644');
    expect(await run('visudo -c; echo $?')).toMatch(/\/etc\/sudoers\.d\/eve: bad permissions, should be mode 0440\n1$/);
    expect(await asEve()).toBe('root');
  });
  it('that others may write is refused by sudo', async () => {
    await write('0666');
    expect(await asEve()).not.toMatch(/^root$/m);
  });
  it('witness: with mode 0440 both are content', async () => {
    await write('0440');
    expect(await run('visudo -c; echo $?')).toMatch(/\/etc\/sudoers\.d\/eve: parsed OK\n0$/);
    expect(await asEve()).toBe('root');
  });
});
