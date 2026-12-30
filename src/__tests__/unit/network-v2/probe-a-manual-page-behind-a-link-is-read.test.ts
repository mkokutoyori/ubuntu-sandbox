/**
 * MEASURED: `man awk`, `man which`, `man ncat` and `man pager` answered "No
 * manual entry" although /usr/share/man/man1 carries their files, which were
 * empty once unpacked; `man vi` drew a page of its own instead of vim's; and a
 * page whose `.TH` names no manual had nothing in the middle of its first line.
 * AUTHORITY: the pages of the jammy packages gawk 5.1.0-1build3, debianutils
 * 5.5-1ubuntu2, ncat, netcat-openbsd and telnet; the links of
 * update-alternatives; `an-old.tmac` of groff 1.22.4 for the manual named by
 * default in each section.
 * DISCRIMINATION: 5 of the 6 cases fall before the fix. The one that passes
 * either way is the WITNESS `a page without a link is found as before`.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const server = (): LinuxServer => new LinuxServer('linux-server', 'S', 0, 0);
const firstLine = (text: string): string => text.split('\n')[0];

describe('a manual page reached through a link', () => {
  it('is the page of the program the link leads to', async () => {
    const machine = server();
    expect(firstLine(await machine.executeCommand('man awk'))).toMatch(/^GAWK\(1\) +Utility Commands +GAWK\(1\)$/);
    expect(await machine.executeCommand('man pager')).toContain('less - opposite of more');
    expect(await machine.executeCommand('man editor')).toContain('Pico');
    expect(await machine.executeCommand('man vi')).toContain('vim - Vi IMproved');
    expect(await machine.executeCommand('man which')).toContain('which - locate a command');
  });

  it('is located where the link ends', async () => {
    const machine = server();
    expect((await machine.executeCommand('man -w awk')).trim()).toBe('/usr/share/man/man1/gawk.1.gz');
    expect((await machine.executeCommand('man -w which')).trim()).toBe('/usr/share/man/man1/which.debianutils.1.gz');
  });

  it('is described under the name that was asked', async () => {
    expect((await server().executeCommand('whatis awk which')).trimEnd())
      .toBe('awk (1)              - pattern scanning and processing language\nwhich (1)            - locate a command');
  });

  it('has a file on the disk that says the same thing', async () => {
    const machine = server();
    for (const [file, text] of [['gawk', 'pattern scanning'], ['which.debianutils', 'locate a command'], ['nc_openbsd', 'arbitrary TCP and UDP connections and listens']]) {
      expect(await machine.executeCommand(`zcat /usr/share/man/man1/${file}.1.gz`)).toContain(text);
    }
  });

  it('names the manual groff names when the page names none', async () => {
    const machine = server();
    expect(firstLine(await machine.executeCommand('man less'))).toMatch(/^LESS\(1\) +General Commands Manual +LESS\(1\)$/);
    expect(firstLine(await machine.executeCommand('man 5 crontab'))).toMatch(/^CRONTAB\(5\) +File Formats Manual +CRONTAB\(5\)$/);
  });

  it('a page without a link is found as before', async () => {
    const machine = server();
    expect(await machine.executeCommand('man ls')).toContain('ls - list directory contents');
    expect((await machine.executeCommand('man -w ls')).trim()).toBe('/usr/share/man/man1/ls.1.gz');
  });
});
