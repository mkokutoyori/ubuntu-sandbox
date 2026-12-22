/**
 * Authority: Debian cron 3.0pl1-137ubuntu3 (the package the machine reports), crontab.c `replace_cmd` after the Debian patch series: the new table is written to
 * `mkstemp(CRON_TAB("tmp.XXXXXX"))` in the spool directory, chmod 0600, chowned to the user when root installs for someone else, then `rename(tn, n)` onto
 * `/var/spool/cron/crontabs/<user>`; nothing writes the user's file in place, and a failed rename prints "crontab: <file>: rename: <strerror>".
 * Measured while writing chapter 14 of the RMAN book: `(crontab -l; echo '...') | crontab -` answered 0 and left the old table, because the simulator wrote the user's spool file in
 * place as root, and `fs.protected_regular` refuses an O_CREAT open by root of a file another user owns in the sticky, group-writable spool directory. The first install of a user worked,
 * every later one was silently lost. The table also lived twice: `crontab -e` read a copy kept in memory while cron and `crontab -l` read the spool file, so a table edited in the
 * spool file (what cron runs) opened in `crontab -e` without the edit.
 * Discriminated with git stash on src/network: 4 of the 6 cases fall. Passes either way: the witness (a first install, nothing to replace) and the structural case (no tmp.* left behind).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => { EquipmentRegistry.resetInstance(); });

function lab(): { pc: LinuxPC; tick: (minute: number) => void } {
  const pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
  pc.powerOn();
  const machine = pc as unknown as { cronTick(at?: Date): void; cronTimer: symbol | null; hostTimers: { clear(id: symbol): void } };
  if (machine.cronTimer) { machine.hostTimers.clear(machine.cronTimer); machine.cronTimer = null; }
  const base = new Date(2026, 0, 1, 9, 0, 0).getTime();
  return { pc, tick: minute => machine.cronTick(new Date(base + minute * 60_000)) };
}

describe('crontab replaces a table the user already has', () => {
  it('witness: a first install is listed', async () => {
    const { pc } = lab();
    await pc.executeCommand('echo "1 1 * * * /bin/first" | crontab -');
    expect(await pc.executeCommand('crontab -l')).toBe('1 1 * * * /bin/first');
  });

  it('a user extends their own table through a pipe', async () => {
    const { pc } = lab();
    await pc.executeCommand('echo "1 1 * * * /bin/first" | crontab -');
    await pc.executeCommand('(crontab -l; echo "2 2 * * * /bin/second") | crontab -');
    expect(await pc.executeCommand('crontab -l')).toBe('1 1 * * * /bin/first\n2 2 * * * /bin/second');
  });

  it('root replaces the table of another user from a file', async () => {
    const { pc } = lab();
    await pc.executeCommand('echo "1 1 * * * /bin/first" | sudo crontab -u user -');
    await pc.executeCommand('echo "3 3 * * * /bin/third" > /tmp/table');
    await pc.executeCommand('sudo crontab -u user /tmp/table');
    expect(await pc.executeCommand('crontab -l')).toBe('3 3 * * * /bin/third');
    expect(await pc.executeCommand('sudo stat -c "%U %a" /var/spool/cron/crontabs/user')).toBe('user 600');
  });

  it('cron runs the job of the replacement table', async () => {
    const { pc, tick } = lab();
    await pc.executeCommand('echo "59 23 * * * /bin/true" | crontab -');
    await pc.executeCommand('(crontab -l; echo "* * * * * echo ran >> /home/user/ran.txt") | crontab -');
    tick(1);
    expect(await pc.executeCommand('cat /home/user/ran.txt')).toBe('ran');
  });

  it('crontab -e opens the table cron reads, not a copy of its own', async () => {
    const { pc } = lab();
    await pc.executeCommand('echo "1 1 * * * /bin/first" | sudo crontab -');
    await pc.executeCommand(`sudo sh -c 'echo "2 2 * * * /bin/second" >> /var/spool/cron/crontabs/root'`);
    expect(await pc.executeCommand('sudo crontab -l')).toBe('1 1 * * * /bin/first\n2 2 * * * /bin/second');
    const editor = pc as unknown as { crontabEditTemplate(user: string): string };
    expect(editor.crontabEditTemplate('root')).toBe('1 1 * * * /bin/first\n2 2 * * * /bin/second\n');
  });

  it('the staging file does not stay in the spool directory', async () => {
    const { pc } = lab();
    await pc.executeCommand('echo "1 1 * * * /bin/first" | crontab -');
    await pc.executeCommand('echo "2 2 * * * /bin/second" | crontab -');
    expect(await pc.executeCommand('sudo ls /var/spool/cron/crontabs')).toBe('user');
  });
});
