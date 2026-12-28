/**
 * icacls /save, /restore, /substitute, /findsid, /verify and /setintegritylevel
 * all answered « Invalid parameter », no file carried an integrity level, and
 * an inherited denial won over an explicit grant.
 *
 * Authorities: official_docs windows-commands/icacls (syntax, levels, canonical
 * order); Microsoft « How to Back Up and Restore NTFS and Share Permissions »
 * (askds: relative names, SDDL lines, the failure of a restore on the wrong
 * directory); « Windows Integrity Mechanism Design » (WRITE_OWNER, level not
 * above the subject's, inheritance, no delete); « Appendix B: Icacls and File
 * Integrity Levels » (no-write-up only, the implicit level is not shown);
 * MS-DTYP 2.5.3.3 (mandatory check before the DACL); the Cygwin mailing list
 * for the line of /verify.
 *
 * The line of /findsid and its final period: the capture printed in « Windows
 * Vista Security » (flylib.com/books/en/1.46.1.54), and a script of the DosTips
 * forum (t=7305) that searches for « SID Found: » and trims that period.
 *
 * Discrimination on 4f00e0167: 13 cases of 14 fall; the witness (nothing
 * labelled) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let srv: WindowsServer;
const cmd = async (line: string): Promise<string> => (await srv.executeCommand(line)).trimEnd();
const as = async (account: string, line: string): Promise<string> => {
  srv.setCurrentUser(account);
  const answer = await cmd(line);
  srv.setCurrentUser('Administrator');
  return answer;
};
const ok = (count: number): string => `Successfully processed ${count} files; Failed processing 0 files`;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  srv = new WindowsServer('SRV');
  srv.powerOn();
  srv.setCurrentUser('Administrator');
  for (const line of [
    'net user marie Azerty-1234 /add', 'net user paul Azerty-1234 /add', 'mkdir C:\\Data\\Sub', 'echo a> C:\\Data\\a.txt', 'echo c> C:\\Data\\Sub\\c.txt',
    'icacls C:\\Data /grant marie:(OI)(CI)M', 'icacls C:\\Data\\a.txt /grant paul:R',
  ]) await cmd(line);
});

describe('/save and /restore', () => {
  it('writes a relative name and an SDDL line per file, and puts them back from the parent', async () => {
    const before = await cmd('icacls C:\\Data /t');
    expect(await cmd('icacls C:\\Data /save C:\\acl.txt /t')).toBe([
      'processed file: C:\\Data', 'processed file: C:\\Data\\a.txt', 'processed file: C:\\Data\\Sub', 'processed file: C:\\Data\\Sub\\c.txt', ok(4),
    ].join('\n'));
    const lines = (await cmd('type C:\\acl.txt')).split(/\r?\n/);
    expect(lines.filter((_, index) => index % 2 === 0)).toEqual(['Data', 'Data\\a.txt', 'Data\\Sub', 'Data\\Sub\\c.txt']);
    expect(lines[3]).toMatch(/^D:AI\(A;;FR;;;S-1-5-21-[\d-]+\)\(A;ID;0x1301bf;;;S-1-5-21-[\d-]+\)/);
    await cmd('icacls C:\\Data /reset /t');
    await cmd('icacls C:\\Data\\Sub /inheritance:r');
    expect(await cmd('icacls C:\\Data /t')).not.toBe(before);
    expect(await cmd('icacls C:\\ /restore C:\\acl.txt')).toContain(ok(4));
    expect(await cmd('icacls C:\\Data /t')).toBe(before);
  });

  it('saves the files of a wildcard under their own names, to restore on the directory itself', async () => {
    await cmd('icacls C:\\Data\\* /save C:\\acl.txt /t');
    expect((await cmd('type C:\\acl.txt')).split(/\r?\n/)[0]).toBe('a.txt');
    await cmd('icacls C:\\Data\\a.txt /remove paul');
    expect(await cmd('icacls C:\\Data /restore C:\\acl.txt /q')).toBe(ok(3));
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('SRV\\paul:(R)');
  });

  it('fails on the directory that was saved, as the documentation shows', async () => {
    await cmd('icacls C:\\Data /save C:\\acl.txt /t /c');
    expect(await cmd('icacls C:\\Data /restore C:\\acl.txt'))
      .toBe('C:\\Data\\Data: The system cannot find the file specified.\nSuccessfully processed 0 files; Failed processing 1 files');
    expect(await cmd('icacls C:\\Data /restore C:\\acl.txt /c')).toContain('Failed processing 4 files');
  });

  it('/substitute gives the rights of one account to another during the restore', async () => {
    await cmd('icacls C:\\Data /save C:\\acl.txt /t');
    await cmd('icacls C:\\ /restore C:\\acl.txt /substitute paul marie');
    const shown = await cmd('icacls C:\\Data\\a.txt');
    expect(shown).toContain('SRV\\marie:(R)');
    expect(shown).not.toContain('paul');
    expect(await cmd('icacls C:\\Data /substitute paul marie')).toContain('Invalid parameter');
  });

  it('is refused to who may not change the permissions, and a damaged file changes nothing', async () => {
    await cmd('icacls C:\\Data\\a.txt /save C:\\acl.txt');
    expect(await as('paul', 'icacls C:\\Data /restore C:\\acl.txt')).toContain('C:\\Data\\a.txt: Access is denied.');
    const before = await cmd('icacls C:\\Data\\a.txt');
    await cmd('echo a.txt> C:\\bad.txt');
    await cmd('echo D:AI(A;;FR> C:\\bad2.txt');
    await cmd('type C:\\bad2.txt >> C:\\bad.txt');
    expect(await cmd('icacls C:\\Data /restore C:\\bad.txt')).toContain('The access control list (ACL) structure is invalid.');
    expect(await cmd('icacls C:\\Data\\a.txt')).toBe(before);
  });
});

describe('/findsid and /verify', () => {
  it('names the files whose DACL mentions the account, by name or by SID', async () => {
    expect(await cmd('icacls C:\\Data /findsid paul /t')).toBe(`SID Found: C:\\Data\\a.txt.\n${ok(4)}`);
    expect(await cmd('icacls C:\\Data /findsid *S-1-5-32-544 /t')).toContain('SID Found: C:\\Data\\Sub\\c.txt.\n');
    expect(await cmd('icacls C:\\Data /findsid *S-1-5-21-1-2-3-4444 /t')).toBe(ok(4));
    expect(await cmd('icacls C:\\Data /findsid personne')).toContain('No mapping between account names and security IDs was done.');
  });

  it('reports an ACL whose grant precedes a denial, and the order then decides', async () => {
    expect(await cmd('icacls C:\\Data /verify /t')).toBe(ok(4));
    await cmd('icacls C:\\Data\\a.txt /inheritance:r /grant marie:R /deny marie:R');
    expect(await as('marie', 'type C:\\Data\\a.txt')).toBe('Access is denied.');
    await cmd('icacls C:\\Data\\a.txt /save C:\\acl.txt');
    const [name, sddl] = (await cmd('type C:\\acl.txt')).split(/\r?\n/);
    const aces = sddl.match(/\([^)]*\)/g)!;
    await cmd(`echo ${name}> C:\\acl.txt`);
    await cmd(`echo D:PAI${[...aces].reverse().join('')}>> C:\\acl.txt`);
    expect(await cmd('icacls C:\\Data /restore C:\\acl.txt')).toContain(ok(1));
    expect(await cmd('icacls C:\\Data /verify /t')).toBe(`C:\\Data\\a.txt: Ace entries not in canonical order.\n${ok(4)}`);
    expect(await as('marie', 'type C:\\Data\\a.txt')).toBe('a');
    await cmd('icacls C:\\Data\\a.txt /grant Administrators:F');
    expect(await cmd('icacls C:\\Data /verify /t')).toBe(ok(4));
  });

  it('an explicit grant precedes an inherited denial', async () => {
    await cmd('icacls C:\\Data /deny paul:(OI)(CI)R');
    expect(await as('paul', 'type C:\\Data\\a.txt')).toBe('a');
    expect(await as('paul', 'type C:\\Data\\Sub\\c.txt')).toBe('Access is denied.');
  });
});

describe('/setintegritylevel', () => {
  it('witness: marie modifies the files while nothing is labelled, and no label is shown', async () => {
    expect(await as('marie', 'echo x>> C:\\Data\\a.txt')).toBe('');
    expect(await cmd('icacls C:\\Data\\a.txt')).not.toContain('Mandatory Label');
  });

  it('a high label stops a medium subject from writing and deleting whatever the DACL grants, not from reading', async () => {
    expect(await cmd('icacls C:\\Data\\a.txt /setintegritylevel H')).toBe(`processed file: C:\\Data\\a.txt\n${ok(1)}`);
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('Mandatory Label\\High Mandatory Level:(NW)');
    expect(await as('marie', 'echo x>> C:\\Data\\a.txt')).toBe('Access is denied.');
    expect(await as('marie', 'type C:\\Data\\a.txt')).toBe('a');
    await as('marie', 'del C:\\Data\\a.txt');
    expect(await cmd('type C:\\Data\\a.txt')).toBe('a');
    expect(await cmd('echo x>> C:\\Data\\a.txt')).toBe('');
    await cmd('icacls C:\\Data\\a.txt /setintegritylevel M');
    expect(await as('marie', 'echo y>> C:\\Data\\a.txt')).toBe('');
  });

  it('inherits through (OI)(CI), the flags being kept by directories only', async () => {
    await cmd('icacls C:\\Data /setintegritylevel (CI)(OI)H');
    expect(await cmd('icacls C:\\Data')).toContain('Mandatory Label\\High Mandatory Level:(OI)(CI)(NW)');
    expect(await cmd('icacls C:\\Data\\Sub')).toContain('Mandatory Label\\High Mandatory Level:(I)(OI)(CI)(NW)');
    expect(await cmd('icacls C:\\Data\\Sub\\c.txt')).toContain('Mandatory Label\\High Mandatory Level:(I)(NW)');
    expect(await as('marie', 'echo x> C:\\Data\\Sub\\new.txt')).toBe('Access is denied.');
    await cmd('icacls C:\\Data\\a.txt /setintegritylevel (OI)(CI)M');
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('Mandatory Label\\Medium Mandatory Level:(NW)');
  });

  it('asks for the right to take ownership and refuses a level above the subject', async () => {
    expect(await as('marie', 'icacls C:\\Data\\a.txt /setintegritylevel L')).toContain('C:\\Data\\a.txt: Access is denied.');
    await cmd('icacls C:\\Data\\a.txt /grant marie:F');
    expect(await as('marie', 'icacls C:\\Data\\a.txt /setintegritylevel H')).toContain('A required privilege is not held by the client.');
    expect(await as('marie', 'icacls C:\\Data\\a.txt /setintegritylevel L')).toContain(ok(1));
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('Mandatory Label\\Low Mandatory Level:(NW)');
    expect(await cmd('icacls C:\\Data\\a.txt /setintegritylevel S')).toContain('Invalid parameter');
  });
});

describe('elsewhere', () => {
  it('labels and a kept order survive the export of the topology', async () => {
    await cmd('icacls C:\\Data\\Sub /setintegritylevel (OI)(CI)H');
    await cmd('icacls C:\\Data\\a.txt /inheritance:r');
    await cmd('echo a.txt> C:\\acl.txt');
    await cmd('echo D:PAI(A;;FA;;;BA)(D;;FW;;;BU)>> C:\\acl.txt');
    await cmd('icacls C:\\Data /restore C:\\acl.txt');
    const reads = ['icacls C:\\Data /t', 'icacls C:\\Data /verify /t'];
    const before = [await cmd(reads[0]), await cmd(reads[1])];
    expect(before[1]).toContain('not in canonical order');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[srv.getId(), srv]]), [])));
    srv = [...(await importTopology(saved)).deviceInstances.values()][0] as WindowsServer;
    expect([await cmd(reads[0]), await cmd(reads[1])]).toEqual(before);
  });

  it('a member server puts the rights of a domain account back under its name, asked to a controller by SID', async () => {
    const dc = new WindowsServer('DC1');
    dc.powerOn();
    dc.setCurrentUser('Administrator');
    new Cable('c').connect(dc.getPorts()[0], srv.getPorts()[0]);
    dc.getPorts()[0].configureIP(new IPAddress('192.168.60.10'), new SubnetMask('255.255.255.0'));
    srv.getPorts()[0].configureIP(new IPAddress('192.168.60.11'), new SubnetMask('255.255.255.0'));
    const secure = '(ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force)';
    const typed = async (machine: WindowsServer, lines: readonly string[]): Promise<void> => {
      const { subShell } = PowerShellSubShell.create(machine);
      for (const line of lines) await subShell.processLine(line);
    };
    await typed(dc, [
      'Install-WindowsFeature -Name AD-Domain-Services', `Install-ADDSForest -DomainName "lab.local" -Force -SafeModeAdministratorPassword ${secure}`,
      `New-ADUser -Name "alice" -SamAccountName "alice" -Enabled $true -AccountPassword ${secure}`,
    ]);
    await typed(srv, [
      'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10',
      'Add-Computer -DomainName lab.local -Server 192.168.60.10 -Credential "Administrator:P@ssw0rd" -Force',
    ]);
    await cmd('icacls C:\\Data\\a.txt /grant LAB\\alice:M');
    await cmd('icacls C:\\Data\\a.txt /save C:\\acl.txt');
    await cmd('icacls C:\\Data\\a.txt /reset');
    const quiet = dc.getPorts()[0].getCounters().framesIn;
    await cmd('icacls C:\\Data /restore C:\\acl.txt');
    expect(dc.getPorts()[0].getCounters().framesIn).toBeGreaterThan(quiet);
    expect(await cmd('icacls C:\\Data\\a.txt')).toContain('LAB\\alice:(M)');
  });
});
