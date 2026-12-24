/**
 * MEASURED: `man ls`, `man chmod`, `man 5 passwd` answered "No manual entry"
 * and `whatis`, `apropos`, `mandb` were not found.
 * AUTHORITY: man-db 2.10.2 (`src/{man,whatis,mandb}.c`) for the texts and the
 * exit statuses; the NAME, SYNOPSIS and footer lines come from the pages of the
 * Ubuntu 22.04 packages.
 * DISCRIMINATION: 7 of the 8 cases fall before the fix. The one that passes
 * either way is the WITNESS `an unknown page is refused with status 16`.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const server = (): LinuxServer => new LinuxServer('linux-server', 'S', 0, 0);

describe('the manual of Ubuntu', () => {
  it('opens the page of a core utility, framed as groff frames it', async () => {
    const page = (await server().executeCommand('man ls')).split('\n');
    expect(page[0]).toBe('LS(1)                            User Commands                           LS(1)');
    expect(page).toContain('       ls - list directory contents');
    expect(page).toContain('       -a, --all');
    expect(page.some((line) => /^GNU coreutils 8\.32 .* LS\(1\)$/.test(line))).toBe(true);
  });

  it('distinguishes the sections of one name', async () => {
    const machine = server();
    expect(await machine.executeCommand('man passwd')).toContain('passwd - change user password');
    expect(await machine.executeCommand('man 5 passwd')).toContain('passwd - the password file');
    expect(await machine.executeCommand('man "passwd(5)"')).toContain('passwd - the password file');
  });

  it('whatis and man -f print one line per section', async () => {
    const machine = server();
    const expected = 'passwd (1)           - change user password\npasswd (1ssl)        - OpenSSL application commands\npasswd (5)           - the password file';
    expect((await machine.executeCommand('whatis passwd')).trimEnd()).toBe(expected);
    expect((await machine.executeCommand('man -f passwd')).trimEnd()).toBe(expected);
  });

  it('apropos searches the descriptions, by section and with every keyword', async () => {
    const machine = server();
    expect(await machine.executeCommand('apropos "copy files"')).toContain('cp (1)               - copy files and directories');
    const both = await machine.executeCommand('apropos -s 8 -a user add');
    expect(both).toContain('useradd (8)');
    expect(both).not.toContain('userdel');
  });

  it('says that nothing is appropriate, with status 16', async () => {
    expect(await server().executeCommand('whatis zorglub; echo $?')).toBe('zorglub: nothing appropriate.\n16');
  });

  it('locates a page and names the search path', async () => {
    const machine = server();
    expect((await machine.executeCommand('man -w chmod')).trim()).toBe('/usr/share/man/man1/chmod.1.gz');
    expect((await machine.executeCommand('manpath')).trim()).toBe('/usr/local/man:/usr/local/share/man:/usr/share/man');
  });

  it('mandb reports the directories it processes and is quiet on demand', async () => {
    const machine = server();
    expect(await machine.executeCommand('sudo mandb')).toContain('Processing manual pages under /usr/share/man...');
    expect(await machine.executeCommand('sudo mandb --quiet; echo $?')).toBe('0');
  });

  it('an unknown page is refused with status 16', async () => {
    expect(await server().executeCommand('man zorglub; echo $?')).toBe('No manual entry for zorglub\n16');
  });
});
