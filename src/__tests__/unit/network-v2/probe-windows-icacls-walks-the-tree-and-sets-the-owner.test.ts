/**
 * icacls: /t and /c were read and ignored (one file processed whatever was
 * asked), /setowner, /reset, wildcards, *SID and the specific rights in
 * parentheses were refused as invalid parameters, and a second /grant without
 * :r replaced the first one.
 *
 * Authority: windows-commands/icacls (learn.microsoft.com, official_docs), whose
 * example `icacls test1 /grant User1:(d,wdac)` is a case below; the messages are
 * the Win32 ones (5, 1307, 1332) of the existing catalogue.
 *
 * Discrimination (production files checked out before the change): 8 cases of 9
 * fall; the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { WindowsServer } from '@/network/devices/WindowsServer';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function server(): Promise<{ srv: WindowsServer; cmd: (line: string) => Promise<string> }> {
  const srv = new WindowsServer('SRV');
  srv.powerOn();
  srv.setCurrentUser('Administrator');
  const cmd = async (line: string): Promise<string> => (await srv.executeCommand(line)).trimEnd();
  for (const line of ['net user marie Azerty-1234 /add', 'net user paul Azerty-1234 /add', 'mkdir C:\\Data\\Sub', 'echo a> C:\\Data\\a.txt', 'echo b> C:\\Data\\b.log', 'echo c> C:\\Data\\Sub\\c.txt']) await cmd(line);
  return { srv, cmd };
}

describe('icacls', () => {
  it('witness: one file, one grant', async () => {
    const { cmd } = await server();
    expect(await cmd('icacls C:\\Data\\a.txt /grant marie:R')).toBe('processed file: C:\\Data\\a.txt\nSuccessfully processed 1 files; Failed processing 0 files');
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('SRV\\marie:(R)');
  });

  it('/t applies to the directory and everything below it', async () => {
    const { cmd } = await server();
    expect(await cmd('icacls C:\\Data /grant marie:R /t')).toBe([
      'processed file: C:\\Data', 'processed file: C:\\Data\\a.txt', 'processed file: C:\\Data\\b.log', 'processed file: C:\\Data\\Sub',
      'processed file: C:\\Data\\Sub\\c.txt', 'Successfully processed 5 files; Failed processing 0 files',
    ].join('\n'));
    expect(await cmd('icacls C:\\Data\\Sub\\c.txt')).toContain('SRV\\marie:(R)');
    expect(await cmd('icacls C:\\Data /grant marie:R /t /q')).toBe('Successfully processed 5 files; Failed processing 0 files');
  });

  it('a wildcard names the files, and /t looks for them below', async () => {
    const { cmd } = await server();
    expect(await cmd('icacls C:\\Data\\*.txt /grant marie:R')).toContain('Successfully processed 1 files');
    const deep = await cmd('icacls C:\\Data\\*.txt /t');
    expect(deep).toMatch(/^C:\\Data\\a\.txt /m);
    expect(deep).toMatch(/^C:\\Data\\Sub\\c\.txt /m);
    expect(deep).toContain('Successfully processed 2 files; Failed processing 0 files');
  });

  it('stops at the first refusal, and goes on with /c', async () => {
    const { srv, cmd } = await server();
    await cmd('icacls C:\\Data /grant marie:F');
    for (const name of ['a.txt', 'b.log', 'Sub']) await cmd(`icacls C:\\Data\\${name} /inheritance:r /grant marie:F`);
    await cmd('icacls C:\\Data\\a.txt /remove marie');
    srv.setCurrentUser('marie');
    expect(await cmd('icacls C:\\Data /grant paul:R /t')).toBe([
      'processed file: C:\\Data', 'C:\\Data\\a.txt: Access is denied.', 'Successfully processed 1 files; Failed processing 1 files',
    ].join('\n'));
    expect(await cmd('icacls C:\\Data /grant paul:R /t /c')).toContain('Failed processing 1 files');
    expect(await cmd('icacls C:\\Data\\b.log')).toContain('SRV\\paul:(R)');
  });

  it('/setowner changes the owner; without SeRestorePrivilege the owner can only be oneself', async () => {
    const { srv, cmd } = await server();
    await cmd('icacls C:\\Data /setowner marie /t');
    expect(srv.getFileSystem().getOwner('C:\\Data\\Sub\\c.txt')).toBe('SRV\\marie');
    await cmd('icacls C:\\Data\\b.log /setowner Administrators');
    await cmd('icacls C:\\Data\\b.log /grant marie:(WO)');
    srv.setCurrentUser('marie');
    expect(await cmd('icacls C:\\Data\\b.log /setowner paul')).toContain('This security ID may not be assigned as the owner of this object.');
    expect(await cmd('icacls C:\\Data\\b.log /setowner marie')).toContain('Successfully processed 1 files');
    expect(srv.getFileSystem().getOwner('C:\\Data\\b.log')).toBe('SRV\\marie');
    expect(await cmd('icacls C:\\Windows\\win.ini /setowner marie')).toContain('C:\\Windows\\win.ini: Access is denied.');
  });

  it('/reset leaves only what is inherited', async () => {
    const { cmd } = await server();
    const before = await cmd('icacls C:\\Data\\a.txt');
    await cmd('icacls C:\\Data\\a.txt /inheritance:r /grant marie:F');
    expect(await cmd('icacls C:\\Data\\a.txt')).not.toBe(before);
    await cmd('icacls C:\\Data\\a.txt /reset');
    expect(await cmd('icacls C:\\Data\\a.txt')).toBe(before);
  });

  it('specific rights are granted, shown and decide', async () => {
    const { srv, cmd } = await server();
    await cmd('icacls C:\\Data\\b.log /inheritance:r /grant marie:(d,wdac)');
    expect(await cmd('icacls C:\\Data\\b.log')).toContain('SRV\\marie:(D,WDAC)');
    expect(await cmd('icacls C:\\Data\\b.log /grant marie:(d,zz)')).toContain('Invalid parameter');
    srv.setCurrentUser('marie');
    expect(await cmd('type C:\\Data\\b.log')).toContain('Access is denied.');
    expect(await cmd('icacls C:\\Data\\b.log /grant marie:R')).toContain('Successfully processed 1 files');
    expect(await cmd('type C:\\Data\\b.log')).toBe('b');
  });

  it('a second grant adds, /grant:r replaces', async () => {
    const { cmd } = await server();
    await cmd('icacls C:\\Data\\a.txt /grant marie:R');
    await cmd('icacls C:\\Data\\a.txt /grant marie:W');
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('SRV\\marie:(R,W)');
    await cmd('icacls C:\\Data\\a.txt /grant:r marie:R');
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('SRV\\marie:(R)');
  });

  it('an account can be named by its SID', async () => {
    const { cmd } = await server();
    await cmd('icacls C:\\Data\\a.txt /grant *S-1-1-0:R');
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('Everyone:(R)');
    expect(await cmd('icacls C:\\Data\\a.txt /grant *S-1-5-21-9-9-9-9:R')).toContain('No mapping between account names and security IDs was done.');
  });
});
